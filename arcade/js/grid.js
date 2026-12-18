// Grid Smash: an 8x8 block-placing puzzle. Three random shapes wait under the board; drag them on
// (or steer them with the keys). A full row or column smashes and scores. Placing all three brings
// three more. Clearing the whole board is a big bonus. No room for any shape left: game over.
// Versus: two boards side by side (one laptop, or two laptops playing together); best final score wins.
(function () {
  'use strict';

  const KG = window.KG;
  const N = 8, W = 960, H = 540;
  const ALL_CLEAR = 300;
  const COLORS = ['#ff5d6c', '#ffb03a', '#ffe14d', '#5fdc7c', '#38c7e8', '#5b7dff', '#b77bff', '#ff7ad1'];

  // Shape families, picked by weight, then one of their turns at random. '#' is a block.
  const FAMILIES = [
    { w: 0.5, turns: [['#']] },
    { w: 1, turns: [['##'], ['#', '#']] },
    { w: 1, turns: [['###'], ['#', '#', '#']] },
    { w: 1, turns: [['####'], ['#', '#', '#', '#']] },
    { w: 0.8, turns: [['#####'], ['#', '#', '#', '#', '#']] },
    { w: 1.2, turns: [['##', '##']] },
    { w: 0.6, turns: [['###', '###', '###']] },
    { w: 0.8, turns: [['##', '##', '##'], ['###', '###']] },
    { w: 1, turns: [['#.', '##'], ['.#', '##'], ['##', '#.'], ['##', '.#']] },
    { w: 0.8, turns: [['#..', '#..', '###'], ['..#', '..#', '###'], ['###', '#..', '#..'], ['###', '..#', '..#']] },
    { w: 1.2, turns: [['#.', '#.', '##'], ['.#', '.#', '##'], ['##', '#.', '#.'], ['##', '.#', '.#'],
                      ['###', '#..'], ['###', '..#'], ['#..', '###'], ['..#', '###']] },
    { w: 1, turns: [['###', '.#.'], ['.#.', '###'], ['#.', '##', '#.'], ['.#', '##', '.#']] },
    { w: 0.8, turns: [['##.', '.##'], ['.##', '##.'], ['#.', '##', '.#'], ['.#', '##', '#.']] }
  ];
  const TOTAL_W = FAMILIES.reduce(function (s, f) { return s + f.w; }, 0);

  function makePiece() {
    let r = Math.random() * TOTAL_W, fam = FAMILIES[0];
    for (let i = 0; i < FAMILIES.length; i++) { r -= FAMILIES[i].w; if (r <= 0) { fam = FAMILIES[i]; break; } }
    const rows = fam.turns[Math.floor(Math.random() * fam.turns.length)];
    const cells = [];
    rows.forEach(function (row, y) { for (let x = 0; x < row.length; x++) if (row[x] === '#') cells.push([x, y]); });
    return { cells: cells, w: rows[0].length, h: rows.length, color: COLORS[Math.floor(Math.random() * COLORS.length)] };
  }

  // ---------- One player's board: all rules, no drawing ----------

  function Board() {
    this.grid = [];
    for (let y = 0; y < N; y++) this.grid.push(new Array(N).fill(null));
    this.score = 0;
    this.lines = 0;
    this.combo = 0;      // clears in a row (a clear within 3 placements keeps it going)
    this.miss = 0;
    this.over = false;
    this.overAt = 0;
    this.events = [];    // sound names for this step
    this.fx = [];        // smashed cells, score pop-ups (for drawing)
    this.tray = [];
    this.refill();
  }

  Board.prototype.fits = function (p, x, y) {
    for (let i = 0; i < p.cells.length; i++) {
      const cx = x + p.cells[i][0], cy = y + p.cells[i][1];
      if (cx < 0 || cx >= N || cy < 0 || cy >= N || this.grid[cy][cx]) return false;
    }
    return true;
  };

  Board.prototype.fitsAnywhere = function (p) {
    for (let y = 0; y <= N - p.h; y++) for (let x = 0; x <= N - p.w; x++) if (this.fits(p, x, y)) return true;
    return false;
  };

  // Three new shapes. Tries for a set where at least one shape fits, so a fresh set is never dead on arrival
  // unless the board really is jammed.
  Board.prototype.refill = function () {
    let set;
    for (let t = 0; t < 30; t++) {
      set = [makePiece(), makePiece(), makePiece()];
      if (set.some(this.fitsAnywhere, this)) break;
    }
    this.tray = set;
    this.events.push('swap');
    this.checkOver();
  };

  Board.prototype.checkOver = function () {
    if (!this.tray.some(function (p) { return p && this.fitsAnywhere(p); }, this)) { this.over = true; this.events.push('lose'); }
  };

  // The rows and columns a shape would fill if put at x, y.
  Board.prototype.wouldClear = function (p, x, y) {
    const filled = function (cx, cy) {
      return !!this.grid[cy][cx] || p.cells.some(function (c) { return x + c[0] === cx && y + c[1] === cy; });
    }.bind(this);
    const rows = [], cols = [];
    for (let i = 0; i < N; i++) {
      let r = true, c = true;
      for (let j = 0; j < N; j++) { if (!filled(j, i)) r = false; if (!filled(i, j)) c = false; }
      if (r) rows.push(i);
      if (c) cols.push(i);
    }
    return { rows: rows, cols: cols };
  };

  // Puts tray shape i at x, y. Returns false if it doesn't fit.
  Board.prototype.place = function (i, x, y) {
    const p = this.tray[i];
    if (this.over || !p || !this.fits(p, x, y)) return false;
    const g = this.grid, fx = this.fx;
    p.cells.forEach(function (c) { g[y + c[1]][x + c[0]] = p.color; });
    let gain = p.cells.length;   // 1 point per block placed
    const full = this.wouldClear({ cells: [] }, 0, 0);
    const lines = full.rows.length + full.cols.length;
    if (lines) {
      const gone = {};
      full.rows.forEach(function (r) { for (let j = 0; j < N; j++) gone[j + ',' + r] = [j, r]; });
      full.cols.forEach(function (cl) { for (let j = 0; j < N; j++) gone[cl + ',' + j] = [cl, j]; });
      Object.keys(gone).forEach(function (k) {
        const c = gone[k];
        fx.push({ kind: 'smash', x: c[0], y: c[1], color: g[c[1]][c[0]], t: 0 });
        g[c[1]][c[0]] = null;
      });
      this.combo++;
      this.miss = 0;
      this.lines += lines;
      const pts = 10 * lines * (lines + 1) * this.combo;   // 1 line 20, 2 lines 60, 3 lines 120 … times the combo
      gain += pts;
      fx.push({ kind: 'pop', x: x + p.w / 2, y: y + p.h / 2, text: '+' + pts, t: 0, color: '#fff' });
      if (this.combo > 1) fx.push({ kind: 'pop', x: x + p.w / 2, y: y + p.h / 2 + 0.9, text: 'Combo x' + this.combo, t: 0, color: '#ffe14d' });
      this.events.push(lines > 1 ? 'open' : 'clear');
      if (g.every(function (row) { return row.every(function (v) { return !v; }); })) {
        gain += ALL_CLEAR;
        fx.push({ kind: 'big', text: 'ALL CLEAR! +' + ALL_CLEAR, t: 0 });
        this.events.push('win');
      }
    } else {
      this.events.push('drop');
      if (++this.miss >= 3) this.combo = 0;
    }
    this.score += gain;
    this.tray[i] = null;
    if (this.tray.every(function (q) { return !q; })) this.refill();
    else this.checkOver();
    if (this.over) this.overAt = 0;
    return true;
  };

  Board.prototype.tick = function (dt) {
    this.fx.forEach(function (f) { f.t += dt; });
    this.fx = this.fx.filter(function (f) { return f.t < (f.kind === 'smash' ? 0.45 : f.kind === 'big' ? 1.8 : 1.1); });
    if (this.over) this.overAt += dt;
  };

  // ---------- Drawing helpers ----------

  function shade(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    const f = function (v) { return Math.max(0, Math.min(255, Math.round(v + amt * 255))); };
    return 'rgb(' + f(n >> 16) + ',' + f((n >> 8) & 255) + ',' + f(n & 255) + ')';
  }

  function block(ctx, x, y, s, color, alpha) {
    const pad = Math.max(1, s * 0.05), b = Math.max(2, s * 0.14);
    ctx.globalAlpha = alpha == null ? 1 : alpha;
    ctx.fillStyle = shade(color, -0.22);
    ctx.fillRect(x + pad, y + pad, s - pad * 2, s - pad * 2);
    ctx.fillStyle = shade(color, 0.22);
    ctx.fillRect(x + pad, y + pad, s - pad * 2, s - pad * 2 - b);
    ctx.fillStyle = color;
    ctx.fillRect(x + pad + b, y + pad + b, s - pad * 2 - b * 2, s - pad * 2 - b * 2);
    ctx.globalAlpha = 1;
  }

  function text(ctx, str, x, y, size, color, align, weight) {
    ctx.font = (weight || 800) + ' ' + size + 'px system-ui, sans-serif';
    ctx.textAlign = align || 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color || '#fff';
    ctx.fillText(str, x, y);
  }

  // ---------- The game ----------

  function start(root, session) {
    const h = KG.h, store = KG.store, input = KG.input;
    const stage = KG.stage(root, 'Grid Smash', session.exit);
    const ctx = stage.ctx, canvas = stage.canvas;
    const net = KG.net && KG.net.role === 'host' ? KG.net : null;
    let mode = 'menu';      // menu | play | done
    let seats = [];         // [{ person, slot, board, ui }]
    let versus = false, endT = 0;

    // This laptop's mouse or finger, in canvas pixels.
    const mouse = { x: 0, y: 0, down: false, pressed: false, px: 0, py: 0, touch: false };

    function bestScore(person) {
      const s = store.data.stats[person.id];
      return (s && s.games.grid && s.games.grid.best.solo) || 0;
    }

    function layout(i, count) {
      if (count === 1) return { bx: 296, by: 22, cell: 46, trayY: 402, trayH: 128, trayX: 240, trayW: 480, tcell: 24 };
      return { bx: i ? 580 : 60, by: 62, cell: 40, trayY: 392, trayH: 138, trayX: i ? 565 : 45, trayW: 350, tcell: 21 };
    }

    function begin(isVersus, people) {
      versus = isVersus;
      seats = people.map(function (pair, i) {
        return {
          person: pair[0], slot: pair[1], board: new Board(), ui: layout(i, people.length),
          sel: 0, cx: 3, cy: 3, kbd: false, drag: null, hold: {}, wasDown: false
        };
      });
      seats.forEach(function (s) { s.board.events = []; });
      endT = 0;
      mode = 'play';
      stage.hide();
      stage.hint.textContent = (isVersus
        ? (net ? 'Each player drags shapes with their own mouse. ' : seats[0].person.name + ': mouse, or W A S D + F to place, G to switch · ' + seats[1].person.name + ': arrows + K to place, L to switch · ')
        : 'Drag a shape onto the board · or arrows/WASD move, Space places, Tab or 1 2 3 switch · ') + 'Esc: menu';
      KG.sound('go');
    }
    function again() { begin(versus, seats.map(function (s) { return [s.person, s.slot]; })); }

    function showMenu() {
      mode = 'menu';
      stage.hint.textContent = '';
      const p1 = session.p1, p2 = session.p2;
      const waiting = net && !net.connected;
      stage.show(KG.panel('Grid Smash',
        p2 && h('button', {
          class: 'btn primary', disabled: waiting,
          onclick: function () { begin(true, [[p1, 'p1'], [p2, 'p2']]); }
        }, 'Versus: ' + p1.name + ' vs ' + p2.name),
        h('button', { class: 'btn' + (p2 ? '' : ' primary'), onclick: function () { begin(false, [[p1, 'p1']]); } },
          'Solo: ' + p1.name + ' (best ' + bestScore(p1).toLocaleString() + ')'),
        p2 && !net && h('button', { class: 'btn', onclick: function () { begin(false, [[p2, 'p2']]); } },
          'Solo: ' + p2.name + ' (best ' + bestScore(p2).toLocaleString() + ')'),
        h('p', { class: 'muted' }, 'Drag the three shapes onto the 8x8 board. Fill a whole row or column to smash it. ' +
          'Use all three to get three more. Clear the whole board for +' + ALL_CLEAR + '. No room left: game over.'),
        h('p', { class: 'muted' }, waiting ? 'Waiting for ' + net.mate + ' to connect…'
          : p2 ? 'Versus: both play at once on their own board. Best score when both are out wins.'
          : 'Pick a second player on the home screen to unlock versus.')));
    }
    if (net) net.onstatus = function () { if (mode === 'menu') showMenu(); };

    function showPause() {
      stage.show(KG.panel('Paused',
        h('button', { class: 'btn primary', onclick: function () { stage.hide(); } }, 'Keep playing'),
        h('button', { class: 'btn', onclick: again }, 'Restart'),
        h('button', { class: 'btn', onclick: showMenu }, 'Change mode')));
    }

    function finish() {
      mode = 'done';
      let title, detail;
      if (versus) {
        const a = seats[0], b = seats[1];
        const winner = a.board.score === b.board.score ? null : (a.board.score > b.board.score ? a : b).person;
        const points = {};
        if (winner) points[winner.id] = 3;
        store.recordResult({
          game: 'grid', players: seats.map(function (s) { return s.person.id; }), winner: winner && winner.id, points: points,
          note: a.board.score.toLocaleString() + ' – ' + b.board.score.toLocaleString()
        });
        seats.forEach(function (s) { if (s.board.score > 0) store.setBest(s.person.id, 'grid', 'solo', s.board.score, false); });
        title = winner ? winner.name + ' wins!' : 'It’s a draw!';
        detail = a.person.name + ': ' + a.board.score.toLocaleString() + ' · ' + b.person.name + ': ' + b.board.score.toLocaleString() +
          (winner ? ' · +3 rivalry points' : '');
        KG.sound('win');
      } else {
        const seat = seats[0], score = seat.board.score;
        const record = score > 0 && store.setBest(seat.person.id, 'grid', 'solo', score, false);
        const points = {};
        points[seat.person.id] = record ? 1 : 0;
        store.recordResult({ game: 'grid', players: [seat.person.id], winner: null, points: points, note: 'Score: ' + score.toLocaleString() });
        title = record ? 'New best score!' : 'No space left!';
        detail = 'Final score: ' + score.toLocaleString() + ' · ' + seat.board.lines + ' lines smashed' + (record ? ' · +1 rivalry point' : '');
        KG.sound(record ? 'win' : 'lose');
      }
      stage.show(KG.panel(title,
        h('p', { class: 'big-medal' }, detail),
        h('button', { class: 'btn primary', onclick: again }, 'Play again'),
        h('button', { class: 'btn', onclick: showMenu }, 'Change mode')));
    }

    // ----- Where things are -----

    function slotBox(s, i) {
      const u = s.ui, w = u.trayW / 3;
      return { x: u.trayX + i * w, y: u.trayY, w: w, h: u.trayH };
    }
    function slotAt(s, x, y) {
      for (let i = 0; i < 3; i++) {
        const b = slotBox(s, i);
        if (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) return i;
      }
      return -1;
    }
    // The board cell a dragged shape's top-left would land on.
    function dragCell(s) {
      const d = s.drag, p = s.board.tray[d.i], u = s.ui;
      return { x: Math.round((d.x - u.bx) / u.cell - p.w / 2), y: Math.round((d.y - u.by) / u.cell - p.h / 2) };
    }
    function firstFree(s, from) {
      for (let k = 0; k < 3; k++) { const i = (from + k) % 3; if (s.board.tray[i]) return i; }
      return 0;
    }
    function clampCursor(s) {
      const p = s.board.tray[s.sel];
      if (!p) return;
      s.cx = Math.max(0, Math.min(N - p.w, s.cx));
      s.cy = Math.max(0, Math.min(N - p.h, s.cy));
    }
    function afterPlace(s) {
      s.sel = firstFree(s, s.sel);
      clampCursor(s);
    }

    // ----- Input for one seat -----

    // ptr: { x, y, down, pressed, touch } or null when this seat has no mouse.
    function stepSeat(s, dt, ptr) {
      const b = s.board;
      if (b.over) { s.drag = null; return; }
      if (ptr) {
        const lift = ptr.touch ? s.ui.cell * 1.6 : 0;   // a finger would hide the shape, so it floats above it
        if (ptr.pressed && !s.drag) {
          const i = slotAt(s, ptr.px, ptr.py);   // where the press began (a quick drag may already be over)
          if (i >= 0 && b.tray[i]) { s.drag = { i: i, x: ptr.x, y: ptr.y - lift }; s.sel = i; s.kbd = false; KG.sound('move'); }
        }
        if (s.drag) {
          s.drag.x = ptr.x; s.drag.y = ptr.y - lift;
          if (!ptr.down) {
            const c = dragCell(s);
            if (b.place(s.drag.i, c.x, c.y)) { s.cx = c.x; s.cy = c.y; s.drag = null; afterPlace(s); }
            else s.drag = null;
          }
        }
      }
      // Keys: move the cursor, switch shapes, place.
      const sl = s.slot;
      const solo = !versus;
      const tap = function (a) { return solo ? input.localHit(a) : input.hit(sl, a); };
      const held = function (a) { return solo ? input.localHeld(a) : input.held(sl, a); };
      let moved = false;
      [['left', -1, 0], ['right', 1, 0], ['up', 0, -1], ['down', 0, 1]].forEach(function (d) {
        const a = d[0];
        if (tap(a)) { s.hold[a] = -0.22; s.cx += d[1]; s.cy += d[2]; moved = true; }
        else if (held(a)) {
          s.hold[a] = (s.hold[a] || 0) + dt;
          if (s.hold[a] >= 0.07) { s.hold[a] = 0; s.cx += d[1]; s.cy += d[2]; moved = true; }
        } else s.hold[a] = 0;
      });
      let pick = -1;
      if (solo) ['Digit1', 'Digit2', 'Digit3'].forEach(function (k, i) { if (input.keyHit(k)) pick = i; });
      if (tap('a2') || (solo && input.keyHit('Tab'))) pick = firstFree(s, s.sel + 1);
      if (pick >= 0 && b.tray[pick]) { s.sel = pick; moved = true; KG.sound('move'); }
      if (!b.tray[s.sel]) s.sel = firstFree(s, s.sel);
      if (moved) { s.kbd = true; s.drag = null; clampCursor(s); }
      const place = tap('a1') || (solo && (input.keyHit('Space') || input.keyHit('Enter')));
      if (place) {
        if (!s.kbd) { s.kbd = true; clampCursor(s); }
        else if (b.place(s.sel, s.cx, s.cy)) afterPlace(s);
        else KG.sound('guard');
      }
    }

    function localPtr() {
      const p = { x: mouse.x, y: mouse.y, down: mouse.down, pressed: mouse.pressed, px: mouse.px, py: mouse.py, touch: mouse.touch };
      mouse.pressed = false;
      return p;
    }
    function remotePtr() {
      const r = net.remote;
      return { x: r.mouse.x, y: r.mouse.y, down: !!r.down.Mouse0, pressed: !!r.hits.Mouse0, px: r.mouse.x, py: r.mouse.y, touch: false };
    }

    function update(dt) {
      if (mode !== 'play') { mouse.pressed = false; return; }
      if (stage.open) {
        if (input.keyHit('Escape')) stage.hide();
        mouse.pressed = false;
        return;
      }
      if (input.keyHit('Escape')) { showPause(); return; }
      const mine = localPtr();
      seats.forEach(function (s, i) {
        // The mouse on this laptop steers Player 1's board; on the host, the other laptop's mouse steers Player 2's.
        const ptr = i === 0 ? mine : net ? remotePtr() : null;
        stepSeat(s, dt, ptr);
        s.board.tick(dt);
        s.board.events.forEach(function (e) { KG.sound(e); });
        s.board.events = [];
      });
      if (seats.every(function (s) { return s.board.over; })) {
        endT += dt;
        if (endT > 1.4) finish();
      }
    }

    // ----- Drawing -----

    function drawBoard(s) {
      const u = s.ui, b = s.board, c = u.cell;
      ctx.fillStyle = '#1c2147';
      ctx.beginPath();
      ctx.roundRect(u.bx - 8, u.by - 8, c * N + 16, c * N + 16, 12);
      ctx.fill();
      // Where the shape being steered would land, and the lines it would smash.
      let ghost = null, clear = null;
      if (!b.over && s.drag) {
        const cell = dragCell(s), p = b.tray[s.drag.i];
        if (b.fits(p, cell.x, cell.y)) ghost = { p: p, x: cell.x, y: cell.y, ok: true };
      } else if (!b.over && s.kbd && b.tray[s.sel]) {
        const p = b.tray[s.sel];
        ghost = { p: p, x: s.cx, y: s.cy, ok: b.fits(p, s.cx, s.cy) };
      }
      if (ghost && ghost.ok) {
        clear = b.wouldClear(ghost.p, ghost.x, ghost.y);
        if (!clear.rows.length && !clear.cols.length) clear = null;
      }
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const px = u.bx + x * c, py = u.by + y * c, v = b.grid[y][x];
        const lit = clear && (clear.rows.indexOf(y) >= 0 || clear.cols.indexOf(x) >= 0);
        if (v) block(ctx, px, py, c, lit ? ghost.p.color : v);
        else {
          ctx.fillStyle = '#272d5c';
          ctx.fillRect(px + 2, py + 2, c - 4, c - 4);
        }
      }
      if (ghost) {
        ghost.p.cells.forEach(function (q) {
          const px = u.bx + (ghost.x + q[0]) * c, py = u.by + (ghost.y + q[1]) * c;
          if (ghost.ok) block(ctx, px, py, c, ghost.p.color, clear ? 0.95 : 0.45);
          else { ctx.strokeStyle = '#ff5d6c'; ctx.lineWidth = 3; ctx.strokeRect(px + 3, py + 3, c - 6, c - 6); }
        });
      }
      // Smashed cells burst outwards and fade; pop-ups float up.
      b.fx.forEach(function (f) {
        if (f.kind === 'smash') {
          const k = f.t / 0.45, size = c * (1 - k * 0.6), cx = u.bx + (f.x + 0.5) * c, cy = u.by + (f.y + 0.5) * c;
          block(ctx, cx - size / 2, cy - size / 2, size, f.color, 1 - k);
          ctx.globalAlpha = Math.max(0, 0.7 - k * 1.5);
          ctx.fillStyle = '#fff';
          ctx.fillRect(cx - c / 2, cy - c / 2, c, c);
          ctx.globalAlpha = 1;
        }
      });
      b.fx.forEach(function (f) {
        if (f.kind === 'pop') {
          ctx.globalAlpha = Math.max(0, 1 - f.t / 1.1);
          ctx.lineWidth = 5; ctx.strokeStyle = '#0d0f1a';
          ctx.font = '900 ' + Math.round(c * 0.6) + 'px system-ui, sans-serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          const px = u.bx + f.x * c, py = u.by + f.y * c - f.t * 40;
          ctx.strokeText(f.text, px, py);
          ctx.fillStyle = f.color; ctx.fillText(f.text, px, py);
          ctx.globalAlpha = 1;
        } else if (f.kind === 'big') {
          const k = Math.min(1, f.t * 4);
          ctx.globalAlpha = Math.max(0, Math.min(1, (1.8 - f.t) * 2));
          ctx.font = '900 ' + Math.round(c * 0.8 * (0.6 + 0.4 * k)) + 'px system-ui, sans-serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.lineWidth = 7; ctx.strokeStyle = '#0d0f1a';
          ctx.strokeText(f.text, u.bx + c * 4, u.by + c * 4);
          ctx.fillStyle = '#ffe14d'; ctx.fillText(f.text, u.bx + c * 4, u.by + c * 4);
          ctx.globalAlpha = 1;
        }
      });
      if (b.over) {
        ctx.fillStyle = 'rgba(13,15,26,' + Math.min(0.75, b.overAt * 1.5) + ')';
        ctx.fillRect(u.bx - 8, u.by - 8, c * N + 16, c * N + 16);
        text(ctx, 'No space left!', u.bx + c * 4, u.by + c * 3.5, Math.round(c * 0.7), '#ff8a95');
        text(ctx, 'Final score ' + b.score.toLocaleString(), u.bx + c * 4, u.by + c * 4.5, Math.round(c * 0.5), '#fff', 'center', 700);
      }
    }

    function drawTray(s) {
      const b = s.board, u = s.ui, tc = u.tcell;
      for (let i = 0; i < 3; i++) {
        const box = slotBox(s, i), p = b.tray[i];
        if (s.kbd && s.sel === i && p && !b.over) {
          ctx.strokeStyle = '#ffe14d'; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.roundRect(box.x + 6, box.y + 4, box.w - 12, box.h - 8, 10); ctx.stroke();
        }
        if (!p || (s.drag && s.drag.i === i)) continue;
        const ok = b.fitsAnywhere(p);
        const ox = box.x + (box.w - p.w * tc) / 2, oy = box.y + (box.h - p.h * tc) / 2;
        p.cells.forEach(function (q) { block(ctx, ox + q[0] * tc, oy + q[1] * tc, tc, ok ? p.color : '#5a6078', ok ? 1 : 0.6); });
      }
      if (s.drag && !b.over) {
        const p = b.tray[s.drag.i], c = u.cell;
        const cell = dragCell(s);
        if (!b.fits(p, cell.x, cell.y)) {
          const ox = s.drag.x - p.w * c / 2, oy = s.drag.y - p.h * c / 2;
          p.cells.forEach(function (q) { block(ctx, ox + q[0] * c, oy + q[1] * c, c, p.color, 0.9); });
        }
      }
    }

    function drawSoloSide(s) {
      const b = s.board;
      text(ctx, 'SCORE', 830, 90, 20, '#9aa3c7', 'center', 700);
      text(ctx, b.score.toLocaleString(), 830, 130, 52, '#fff');
      text(ctx, 'BEST', 830, 190, 18, '#9aa3c7', 'center', 700);
      text(ctx, Math.max(bestScore(s.person), b.score).toLocaleString(), 830, 218, 28, '#ffe14d');
      text(ctx, 'LINES', 830, 272, 18, '#9aa3c7', 'center', 700);
      text(ctx, String(b.lines), 830, 300, 28, '#fff');
      if (b.combo > 1) text(ctx, 'Combo x' + b.combo, 830, 360, 30, '#ff9f43');
      text(ctx, s.person.name, 130, 60, 26, '#fff');
      ['Drag a shape', 'onto the board.', '', 'Fill a row or', 'column to smash it.', '', 'Clear everything', 'for +' + ALL_CLEAR + '!']
        .forEach(function (l, i) { text(ctx, l, 130, 110 + i * 26, 17, '#9aa3c7', 'center', 600); });
    }

    function drawVersusTop() {
      const a = seats[0].board.score, b = seats[1].board.score;
      seats.forEach(function (s, i) {
        const cx = s.ui.bx + s.ui.cell * 4;
        text(ctx, s.person.name, cx - 70, 26, 22, i ? '#38c7e8' : '#ff7ad1');
        text(ctx, s.board.score.toLocaleString(), cx + 80, 26, 30, '#fff');
        if (s.board.combo > 1 && !s.board.over) text(ctx, 'Combo x' + s.board.combo, cx + 80, 50, 15, '#ff9f43', 'center', 700);
      });
      text(ctx, 'VS', 480, 200, 40, '#ffe14d');
      if (a !== b) {
        const lead = seats[a > b ? 0 : 1];
        text(ctx, lead.person.name, 480, 250, 16, '#fff', 'center', 700);
        text(ctx, 'leads by ' + Math.abs(a - b).toLocaleString(), 480, 272, 16, '#9aa3c7', 'center', 600);
      }
    }

    function draw() {
      ctx.fillStyle = '#121633';
      ctx.fillRect(0, 0, W, H);
      if (!seats.length) {
        text(ctx, 'Grid Smash', W / 2, H / 2, 64, '#2b3270');
        return;
      }
      seats.forEach(function (s) { drawBoard(s); });
      if (seats.length === 1) drawSoloSide(seats[0]); else drawVersusTop();
      seats.forEach(function (s) { drawTray(s); });
    }

    // ----- This laptop's mouse / finger -----

    function toCanvas(e) {
      const box = canvas.getBoundingClientRect();
      mouse.x = (e.clientX - box.left) / box.width * W;
      mouse.y = (e.clientY - box.top) / box.height * H;
      mouse.touch = e.pointerType === 'touch';
    }
    const onDown = function (e) {
      if (e.button !== 0) return;
      toCanvas(e);
      mouse.down = mouse.pressed = true;
      mouse.px = mouse.x; mouse.py = mouse.y;
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* fine */ }
      e.preventDefault();
    };
    const onMove = function (e) { toCanvas(e); };
    const onUp = function (e) { if (e.target === canvas) toCanvas(e); mouse.down = false; };
    const onKey = function (e) { if (mode === 'play' && (e.code === 'Space' || e.code === 'Tab') && !stage.open) e.preventDefault(); };
    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('keydown', onKey);

    input.enable(true);
    const stopLoop = KG.loop(update, draw);
    showMenu();
    return function () {
      stopLoop();
      input.enable(false);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('keydown', onKey);
      if (net) net.onstatus = null;
    };
  }

  KG.game('grid').start = start;
  KG.grid = { Board: Board, N: N, makePiece: makePiece };
})();
