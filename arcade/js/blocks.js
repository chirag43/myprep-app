// Block Clash: a falling-block puzzle. In versus, clearing lines sends junk
// rows to the other player. Solo is a marathon for a high score.
(function () {
  'use strict';

  const KG = window.KG;
  const COLS = 10, ROWS = 22, HIDDEN = 2;   // the top two rows are above the visible well
  const CELL = 24, W = 960, H = 540;
  const JUNK = '#6b7394';
  const PIECES = {
    I: { n: 4, color: '#35c9d6', cells: [[0, 1], [1, 1], [2, 1], [3, 1]] },
    O: { n: 2, color: '#ffd93d', cells: [[0, 0], [1, 0], [0, 1], [1, 1]] },
    T: { n: 3, color: '#a779ff', cells: [[1, 0], [0, 1], [1, 1], [2, 1]] },
    S: { n: 3, color: '#4cd97b', cells: [[1, 0], [2, 0], [0, 1], [1, 1]] },
    Z: { n: 3, color: '#ff5d5d', cells: [[0, 0], [1, 0], [1, 1], [2, 1]] },
    J: { n: 3, color: '#5b8cff', cells: [[0, 0], [0, 1], [1, 1], [2, 1]] },
    L: { n: 3, color: '#ff9f43', cells: [[2, 0], [0, 1], [1, 1], [2, 1]] }
  };
  const KICKS = [[0, 0], [-1, 0], [1, 0], [0, -1], [-2, 0], [2, 0]];   // nudges tried when a turn is blocked
  const LINE_SCORE = [0, 100, 300, 500, 800];
  const JUNK_SENT = [0, 0, 1, 2, 4];
  const REPEAT_DELAY = 0.17, REPEAT_EVERY = 0.05, LOCK_DELAY = 0.5, MAX_LOCK_RESETS = 12;

  // ---------- One player's well: all rules, no drawing ----------

  function Well() {
    this.grid = [];
    for (let y = 0; y < ROWS; y++) this.grid.push(new Array(COLS).fill(null));
    this.bag = [];
    this.score = 0;
    this.lines = 0;
    this.level = 1;
    this.levelByLines = true;   // versus sets the level from the clock instead
    this.pending = 0;           // junk rows waiting to land here
    this.out = 0;               // junk rows to send to the other player
    this.over = false;
    this.events = [];
    this.fallT = 0;
    this.lockT = 0;
    this.lockResets = 0;
    this.moveDir = 0;
    this.moveT = 0;
    this.next = this.pull();
    this.spawn();
  }

  // Pieces come from a shuffled bag of all seven, so droughts stay short.
  Well.prototype.pull = function () {
    if (!this.bag.length) {
      this.bag = Object.keys(PIECES);
      for (let i = this.bag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const t = this.bag[i]; this.bag[i] = this.bag[j]; this.bag[j] = t;
      }
    }
    return this.bag.pop();
  };

  Well.prototype.spawn = function () {
    const def = PIECES[this.next];
    this.cur = { type: this.next, n: def.n, cells: def.cells, x: Math.floor((COLS - def.n) / 2), y: 0 };
    this.next = this.pull();
    this.fallT = this.lockT = this.lockResets = 0;
    if (!this.fits(this.cur.cells, this.cur.x, this.cur.y)) this.over = true;
  };

  Well.prototype.fits = function (cells, x, y) {
    for (let i = 0; i < cells.length; i++) {
      const cx = x + cells[i][0], cy = y + cells[i][1];
      if (cx < 0 || cx >= COLS || cy < 0 || cy >= ROWS || this.grid[cy][cx]) return false;
    }
    return true;
  };

  Well.prototype.grounded = function () {
    return !this.fits(this.cur.cells, this.cur.x, this.cur.y + 1);
  };

  Well.prototype.nudged = function () {
    if (this.grounded() && this.lockResets < MAX_LOCK_RESETS) { this.lockT = 0; this.lockResets++; }
  };

  Well.prototype.shift = function (dx) {
    if (!this.fits(this.cur.cells, this.cur.x + dx, this.cur.y)) return false;
    this.cur.x += dx;
    this.nudged();
    this.events.push('move');
    return true;
  };

  Well.prototype.turn = function (dir) {
    const c = this.cur, n = c.n;
    if (c.type === 'O') return false;
    const turned = c.cells.map(function (p) { return dir > 0 ? [n - 1 - p[1], p[0]] : [p[1], n - 1 - p[0]]; });
    for (let i = 0; i < KICKS.length; i++) {
      if (this.fits(turned, c.x + KICKS[i][0], c.y + KICKS[i][1])) {
        c.cells = turned;
        c.x += KICKS[i][0];
        c.y += KICKS[i][1];
        this.nudged();
        this.events.push('rotate');
        return true;
      }
    }
    return false;
  };

  Well.prototype.ghostY = function () {
    let y = this.cur.y;
    while (this.fits(this.cur.cells, this.cur.x, y + 1)) y++;
    return y;
  };

  Well.prototype.addJunk = function (count) {
    const hole = Math.floor(Math.random() * COLS);
    for (let i = 0; i < count; i++) {
      this.grid.shift();
      const row = new Array(COLS).fill(JUNK);
      row[hole] = null;
      this.grid.push(row);
    }
    this.events.push('junk');
  };

  Well.prototype.lock = function () {
    const c = this.cur, color = PIECES[c.type].color;
    for (let i = 0; i < c.cells.length; i++) this.grid[c.y + c.cells[i][1]][c.x + c.cells[i][0]] = color;

    let cleared = 0;
    for (let y = ROWS - 1; y >= 0; y--) {
      if (this.grid[y].every(Boolean)) {
        this.grid.splice(y, 1);
        this.grid.unshift(new Array(COLS).fill(null));
        cleared++;
        y++;
      }
    }
    this.score += LINE_SCORE[cleared] * this.level;
    this.lines += cleared;
    if (this.levelByLines) this.level = 1 + Math.floor(this.lines / 10);

    // Lines you clear first cancel junk heading your way; the rest is sent on.
    const send = JUNK_SENT[cleared];
    const cancelled = Math.min(send, this.pending);
    this.pending -= cancelled;
    this.out += send - cancelled;
    if (!cleared && this.pending) {
      const landing = Math.min(this.pending, 6);
      this.pending -= landing;
      this.addJunk(landing);
    }
    this.events.push(cleared ? 'clear' : 'drop');
    this.spawn();
  };

  // inp = { left, right, soft (held), cw, ccw, hard (pressed this step) }
  Well.prototype.step = function (dt, inp) {
    this.events.length = 0;
    if (this.over) return;

    const dir = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
    if (dir !== this.moveDir) {
      this.moveDir = dir;
      this.moveT = REPEAT_DELAY;
      if (dir) this.shift(dir);
    } else if (dir) {
      this.moveT -= dt;
      while (this.moveT <= 0) { this.shift(dir); this.moveT += REPEAT_EVERY; }
    }
    if (inp.cw) this.turn(1);
    if (inp.ccw) this.turn(-1);

    if (inp.hard) {
      const to = this.ghostY();
      this.score += 2 * (to - this.cur.y);
      this.cur.y = to;
      this.lock();
      return;
    }

    let every = Math.max(0.05, 0.8 - (this.level - 1) * 0.07);
    if (inp.soft) every = Math.min(every, 0.04);
    this.fallT += dt;
    while (this.fallT >= every) {
      this.fallT -= every;
      if (this.grounded()) break;
      this.cur.y++;
      if (inp.soft) this.score++;
    }
    if (this.grounded()) {
      this.lockT += dt;
      if (this.lockT >= LOCK_DELAY) this.lock();
    } else {
      this.lockT = 0;
    }
  };

  // ---------- Drawing ----------

  function drawCell(ctx, x, y, color, size) {
    ctx.fillStyle = color;
    ctx.fillRect(x + 1, y + 1, size - 2, size - 2);
    ctx.fillStyle = '#ffffff40';
    ctx.fillRect(x + 1, y + 1, size - 2, 3);
    ctx.fillStyle = '#00000030';
    ctx.fillRect(x + 1, y + size - 4, size - 2, 3);
  }

  function drawWell(ctx, well, ox, oy, person, side) {
    const wide = COLS * CELL, tall = (ROWS - HIDDEN) * CELL;
    ctx.fillStyle = '#0d0f1a';
    ctx.fillRect(ox, oy, wide, tall);
    ctx.strokeStyle = '#ffffff0d';
    ctx.beginPath();
    for (let x = 1; x < COLS; x++) { ctx.moveTo(ox + x * CELL + 0.5, oy); ctx.lineTo(ox + x * CELL + 0.5, oy + tall); }
    ctx.stroke();
    ctx.strokeStyle = person.color;
    ctx.lineWidth = 3;
    ctx.strokeRect(ox - 2, oy - 2, wide + 4, tall + 4);
    ctx.lineWidth = 1;

    for (let y = HIDDEN; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        if (well.grid[y][x]) drawCell(ctx, ox + x * CELL, oy + (y - HIDDEN) * CELL, well.grid[y][x], CELL);
      }
    }
    if (!well.over) {
      const c = well.cur, color = PIECES[c.type].color, gy = well.ghostY();
      c.cells.forEach(function (p) {
        const px = ox + (c.x + p[0]) * CELL;
        if (gy + p[1] >= HIDDEN) {
          ctx.strokeStyle = color;
          ctx.globalAlpha = 0.45;
          ctx.strokeRect(px + 2.5, oy + (gy + p[1] - HIDDEN) * CELL + 2.5, CELL - 5, CELL - 5);
          ctx.globalAlpha = 1;
        }
        if (c.y + p[1] >= HIDDEN) drawCell(ctx, px, oy + (c.y + p[1] - HIDDEN) * CELL, color, CELL);
      });
    }

    // Junk on its way shows as a red bar beside the well.
    if (well.pending) {
      const bar = Math.min(well.pending, ROWS - HIDDEN) * CELL;
      ctx.fillStyle = '#ff5d5d';
      ctx.fillRect(side < 0 ? ox + wide + 5 : ox - 11, oy + tall - bar, 6, bar);
    }

    // Side panel: name, next piece and numbers.
    const px = side < 0 ? ox - 150 : ox + wide + 24;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = person.color;
    ctx.font = '700 18px system-ui, sans-serif';
    ctx.fillText(person.avatar + ' ' + person.name, px, oy, 130);
    ctx.fillStyle = '#9aa1c0';
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.fillText('NEXT', px, oy + 40);
    const next = PIECES[well.next];
    next.cells.forEach(function (p) { drawCell(ctx, px + p[0] * 18, oy + 60 + p[1] * 18, next.color, 18); });
    [['SCORE', well.score], ['LINES', well.lines], ['LEVEL', well.level]].forEach(function (row, i) {
      ctx.fillStyle = '#9aa1c0';
      ctx.font = '600 12px system-ui, sans-serif';
      ctx.fillText(row[0], px, oy + 130 + i * 56);
      ctx.fillStyle = '#eef0fa';
      ctx.font = '700 22px system-ui, sans-serif';
      ctx.fillText(row[1].toLocaleString(), px, oy + 146 + i * 56);
    });

    if (well.over) {
      ctx.fillStyle = '#0d0f1acc';
      ctx.fillRect(ox, oy, wide, tall);
    }
  }

  // ---------- The game ----------

  function start(root, session) {
    const h = KG.h, store = KG.store, input = KG.input;
    const stage = KG.stage(root, 'Block Clash', session.exit);
    const ctx = stage.ctx;
    let mode = 'menu';      // menu | count | play | done
    let seats = [];         // [{ person, slot, well }]
    let versus = false;
    let clock = 0, count = 0;

    function bestScore(person) {
      const s = store.data.stats[person.id];
      return (s && s.games.blocks && s.games.blocks.best.marathon) || 0;
    }

    function begin(isVersus, people) {
      versus = isVersus;
      seats = people.map(function (pair) {
        const well = new Well();
        well.levelByLines = !isVersus;
        return { person: pair[0], slot: pair[1], well: well };
      });
      clock = 0;
      count = 3;
      mode = 'count';
      stage.hide();
      stage.hint.textContent = 'Left/Right move · Up turns · Down drops faster · Action 1 slams · Action 2 turns back · Esc: menu';
      KG.sound('tick');
    }
    function again() {
      begin(versus, seats.map(function (s) { return [s.person, s.slot]; }));
    }

    function showMenu() {
      mode = 'menu';
      stage.hint.textContent = '';
      const p1 = session.p1, p2 = session.p2;
      stage.show(KG.panel('Block Clash',
        p2 && h('button', {
          class: 'btn primary',
          onclick: function () { begin(true, [[p1, 'p1'], [p2, 'p2']]); }
        }, 'Versus: ' + p1.name + ' vs ' + p2.name),
        h('button', {
          class: 'btn' + (p2 ? '' : ' primary'),
          onclick: function () { begin(false, [[p1, 'p1']]); }
        }, 'Solo marathon: ' + p1.name + ' (best ' + bestScore(p1).toLocaleString() + ')'),
        p2 && h('button', {
          class: 'btn',
          onclick: function () { begin(false, [[p2, 'p2']]); }
        }, 'Solo marathon: ' + p2.name + ' (best ' + bestScore(p2).toLocaleString() + ')'),
        h('p', { class: 'muted' }, p2
          ? 'In versus, clearing 2 or more lines at once sends junk rows to your rival.'
          : 'Pick a second player on the home screen to unlock versus.')));
    }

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
        const alive = seats.filter(function (s) { return !s.well.over; });
        const winner = alive.length === 1 ? alive[0].person : null;
        const points = {};
        if (winner) points[winner.id] = 3;
        store.recordResult({
          game: 'blocks', players: seats.map(function (s) { return s.person.id; }),
          winner: winner && winner.id, points: points, note: winner ? '' : 'Draw'
        });
        title = winner ? winner.name + ' wins!' : 'It’s a draw!';
        detail = winner ? '+3 rivalry points' : '';
        KG.sound('win');
      } else {
        const seat = seats[0], score = seat.well.score;
        const record = score > 0 && store.setBest(seat.person.id, 'blocks', 'marathon', score, false);
        const points = {};
        points[seat.person.id] = record ? 1 : 0;
        store.recordResult({
          game: 'blocks', players: [seat.person.id], winner: null, points: points,
          note: 'Marathon: ' + score.toLocaleString() + ' points'
        });
        title = record ? 'New best score!' : 'Game over';
        detail = score.toLocaleString() + ' points · ' + seat.well.lines + ' lines' + (record ? ' · +1 rivalry point' : '');
        KG.sound(record ? 'win' : 'lose');
      }
      stage.show(KG.panel(title,
        h('p', null, detail),
        h('button', { class: 'btn primary', onclick: again }, 'Play again'),
        h('button', { class: 'btn', onclick: showMenu }, 'Change mode')));
    }

    function update(dt) {
      if (mode === 'count') {
        const before = Math.ceil(count);
        count -= dt / 0.7;
        if (count <= 0) { mode = 'play'; KG.sound('go'); }
        else if (Math.ceil(count) !== before) KG.sound('tick');
        return;
      }
      if (mode !== 'play') return;
      if (stage.open) {
        if (input.keyHit('Escape')) stage.hide();
        return;
      }
      if (input.keyHit('Escape')) { showPause(); return; }

      clock += dt;
      seats.forEach(function (s) {
        if (versus) s.well.level = 1 + Math.floor(clock / 30);   // versus speeds up every 30 seconds
        s.well.step(dt, {
          left: input.held(s.slot, 'left'), right: input.held(s.slot, 'right'), soft: input.held(s.slot, 'down'),
          cw: input.hit(s.slot, 'up'), ccw: input.hit(s.slot, 'a2'), hard: input.hit(s.slot, 'a1')
        });
        s.well.events.forEach(KG.sound);
      });
      if (versus) {
        seats[1].well.pending += seats[0].well.out;
        seats[0].well.pending += seats[1].well.out;
        seats[0].well.out = seats[1].well.out = 0;
      }
      if (seats.some(function (s) { return s.well.over; })) finish();
    }

    function draw() {
      ctx.fillStyle = '#161a30';
      ctx.fillRect(0, 0, W, H);
      const oy = 30;
      if (seats.length === 2) {
        drawWell(ctx, seats[0].well, 190, oy, seats[0].person, -1);
        drawWell(ctx, seats[1].well, 530, oy, seats[1].person, 1);
      } else if (seats.length === 1) {
        drawWell(ctx, seats[0].well, 360, oy, seats[0].person, 1);
      }
      if (mode === 'count') {
        ctx.fillStyle = '#ffd93d';
        ctx.font = '800 120px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(Math.ceil(count), W / 2, H / 2);
      }
    }

    input.enable(true);
    const stopLoop = KG.loop(update, draw);
    showMenu();
    return function () {
      stopLoop();
      input.enable(false);
    };
  }

  KG.game('blocks').start = start;
  KG.blocks = { Well: Well, COLS: COLS, ROWS: ROWS };
})();
