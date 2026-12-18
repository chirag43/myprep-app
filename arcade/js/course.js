// Twin Trek: a co-op obstacle course, with a level editor.
(function () {
  'use strict';

  const KG = window.KG;
  const T = 30, COLS = 32, ROWS = 18, W = COLS * T, H = ROWS * T;
  const GRAVITY = 1800, JUMP = 620, SPEED = 210, MAX_FALL = 900;
  const COYOTE = 0.08;         // grace time to jump after walking off an edge
  const JUMP_BUFFER = 0.1;     // a jump pressed just before landing still counts
  const CRUMBLE_AFTER = 0.45, CRUMBLE_BACK = 3;
  const LIFT_SPEED = 70;
  const TILES = '.#^abuvUV~kLPE|12Cmn';
  const CHANNEL_COLORS = { u: '#ffd93d', v: '#c77dff' };

  function overlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  function approach(v, target, step) {
    return v < target ? Math.min(v + step, target) : Math.max(v - step, target);
  }

  // Makes any saved map safe to load: exactly 18 rows of 32 known tiles.
  function cleanRows(rows) {
    const out = [];
    for (let y = 0; y < ROWS; y++) {
      const src = String((rows && rows[y]) || '');
      let line = '';
      for (let x = 0; x < COLS; x++) line += TILES.indexOf(src[x]) >= 0 && src[x] ? src[x] : '.';
      out.push(line);
    }
    return out;
  }

  function problems(rows) {
    const all = rows.join('');
    const missing = [];
    if (all.indexOf('1') < 0) missing.push('a Player 1 start');
    if (all.indexOf('2') < 0) missing.push('a Player 2 start');
    if (all.indexOf('E') < 0) missing.push('an exit');
    return missing.length ? 'This level still needs ' + missing.join(' and ') + '.' : '';
  }

  // ---------- The world: all game rules, no drawing ----------

  function World(rows) {
    rows = cleanRows(rows);
    this.grid = [];
    this.crates = [];
    this.lifts = [];
    this.crumble = {};                    // "x,y" -> { stood, away }
    this.open = { u: false, v: false };   // which door colours are open
    this.hasKey = false;
    this.checkpoint = null;
    this.time = 0;
    this.deaths = 0;
    this.done = false;
    this.events = [];                     // sound names raised during a step
    const starts = [{ x: 1, y: 1 }, { x: 2, y: 1 }];

    for (let y = 0; y < ROWS; y++) {
      const line = rows[y].split('');
      for (let x = 0; x < COLS; x++) {
        const c = line[x];
        if (c === '1' || c === '2') {
          starts[c === '1' ? 0 : 1] = { x: x, y: y };
          line[x] = '.';
        } else if (c === 'C') {
          this.crates.push({ x: x * T + 1, y: y * T + 2, w: 28, h: 28, vy: 0, home: { x: x * T + 1, y: y * T + 2 } });
          line[x] = '.';
        } else if (c === 'm' || c === 'n') {
          let len = 0;
          while (x + len < COLS && line[x + len] === c) { line[x + len] = '.'; len++; }
          this.lifts.push({ x: x * T, y: y * T, w: len * T, h: 10, axis: c === 'm' ? 'x' : 'y', dir: 1 });
        }
      }
      this.grid.push(line);
    }

    this.players = starts.map(function (s, i) {
      return {
        kind: i, x: s.x * T + 5, y: s.y * T + 4, w: 20, h: 26, vx: 0, vy: 0, face: 1,
        onGround: false, coyote: 0, buffer: 0, riding: null, dead: 0, inExit: false, start: s
      };
    });
  }

  World.prototype.tile = function (tx, ty) {
    return tx < 0 || tx >= COLS || ty < 0 || ty >= ROWS ? '.' : this.grid[ty][tx];
  };

  World.prototype.solid = function (tx, ty) {
    if (tx < 0 || tx >= COLS) return true;      // the screen edges are walls
    const c = this.tile(tx, ty);
    if (c === '#') return true;
    if (c === 'U') return !this.open.u;
    if (c === 'V') return !this.open.v;
    if (c === 'L') return !this.hasKey;
    if (c === '~') return !(this.crumble[tx + ',' + ty] || {}).away;
    return false;
  };

  // Calls fn(tile, tx, ty) for every tile a box touches. Stops early if fn returns true.
  World.prototype.eachTile = function (x, y, w, h, fn) {
    const x1 = Math.floor((x + w - 0.001) / T), y1 = Math.floor((y + h - 0.001) / T);
    for (let ty = Math.floor(y / T); ty <= y1; ty++) {
      for (let tx = Math.floor(x / T); tx <= x1; tx++) {
        if (fn.call(this, this.tile(tx, ty), tx, ty)) return true;
      }
    }
    return false;
  };

  World.prototype.blocked = function (x, y, w, h) {
    return this.eachTile(x, y, w, h, function (c, tx, ty) { return this.solid(tx, ty); });
  };

  World.prototype.bodies = function () {
    return this.players.filter(function (p) { return !p.dead; }).concat(this.crates);
  };

  World.prototype.pushCrate = function (crate, dx, pusher) {
    crate.x += dx;
    const stuck = this.blocked(crate.x, crate.y, crate.w, crate.h) ||
      this.crates.some(function (o) { return o !== crate && overlap(o, crate); }) ||
      this.players.some(function (p) { return p !== pusher && !p.dead && overlap(p, crate); });
    if (stuck) crate.x -= dx;
  };

  World.prototype.moveX = function (p, dx, canPush) {
    if (!dx) return;
    p.x += dx;
    if (this.blocked(p.x, p.y, p.w, p.h)) {
      p.x = dx > 0 ? Math.floor((p.x + p.w) / T) * T - p.w : (Math.floor(p.x / T) + 1) * T;
      p.vx = 0;
    }
    for (let i = 0; i < this.crates.length; i++) {
      const c = this.crates[i];
      if (!overlap(p, c)) continue;
      if (canPush) this.pushCrate(c, dx > 0 ? p.x + p.w - c.x : p.x - (c.x + c.w), p);
      if (overlap(p, c)) {
        p.x = dx > 0 ? c.x - p.w : c.x + c.w;
        p.vx = 0;
      }
    }
  };

  World.prototype.moveY = function (p, dy) {
    const wasBottom = p.y + p.h;
    p.y += dy;
    if (this.blocked(p.x, p.y, p.w, p.h)) {
      if (dy > 0) {
        p.y = Math.floor((p.y + p.h) / T) * T - p.h;
        p.onGround = true;
      } else {
        p.y = (Math.floor(p.y / T) + 1) * T;
      }
      p.vy = 0;
    }
    for (let i = 0; i < this.crates.length; i++) {
      const c = this.crates[i];
      if (!overlap(p, c)) continue;
      if (dy > 0 && wasBottom <= c.y + 1) {
        p.y = c.y - p.h;
        p.vy = 0;
        p.onGround = true;
      } else if (dy < 0) {
        p.y = c.y + c.h;
        p.vy = 0;
      }
    }
    // Lifts only catch you from above, so you can jump up through them.
    if (dy >= 0) {
      for (let i = 0; i < this.lifts.length; i++) {
        const l = this.lifts[i];
        if (p.x < l.x + l.w && p.x + p.w > l.x && wasBottom <= l.y + 4 && p.y + p.h >= l.y) {
          p.y = l.y - p.h;
          p.vy = 0;
          p.onGround = true;
          p.riding = l;
        }
      }
    }
  };

  World.prototype.kill = function (p) {
    if (p.dead) return;
    p.dead = 0.6;
    this.deaths++;
    this.events.push('die');
  };

  World.prototype.respawn = function (p) {
    const at = this.checkpoint || p.start;
    p.x = at.x * T + 5;
    p.y = at.y * T + 4;
    p.vx = p.vy = 0;
    p.riding = null;
  };

  World.prototype.stepLifts = function (dt) {
    for (let i = 0; i < this.lifts.length; i++) {
      const l = this.lifts[i];
      const d = l.dir * LIFT_SPEED * dt;
      const nx = l.x + (l.axis === 'x' ? d : 0), ny = l.y + (l.axis === 'y' ? d : 0);
      // Only the top edge is tested, so an up lift sinks level with the floor.
      const stopped = nx < 0 || nx + l.w > W || ny < 0 || ny + l.h > H ||
        this.eachTile(nx, ny, l.w, 1, function (c, tx, ty) { return c === '|' || this.solid(tx, ty); });
      if (stopped) { l.dir = -l.dir; continue; }
      for (let j = 0; j < this.players.length; j++) {
        const p = this.players[j];
        if (p.riding !== l || p.dead) continue;
        this.moveX(p, nx - l.x, false);
        p.y = ny - p.h;
      }
      l.x = nx;
      l.y = ny;
    }
  };

  World.prototype.stepCrates = function (dt) {
    for (let i = 0; i < this.crates.length; i++) {
      const c = this.crates[i];
      c.vy = Math.min(c.vy + GRAVITY * dt, MAX_FALL);
      c.y += c.vy * dt;
      if (this.blocked(c.x, c.y, c.w, c.h)) {
        c.y = Math.floor((c.y + c.h) / T) * T - c.h;
        c.vy = 0;
      }
      for (let j = 0; j < this.crates.length; j++) {
        const o = this.crates[j];
        if (o !== c && overlap(c, o) && c.y < o.y) { c.y = o.y - c.h; c.vy = 0; }
      }
      if (c.y > H + 60) { c.x = c.home.x; c.y = c.home.y; c.vy = 0; }
    }
  };

  // input = { left, right, jump (held), jumpHit (pressed this step) }
  World.prototype.stepPlayer = function (p, input, dt) {
    if (p.dead) {
      p.dead -= dt;
      if (p.dead <= 0) { p.dead = 0; this.respawn(p); }
      return;
    }
    const dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    if (dir) p.face = dir;
    p.vx = approach(p.vx, dir * SPEED, (p.onGround ? 2600 : 1700) * dt);

    p.buffer = input.jumpHit ? JUMP_BUFFER : p.buffer - dt;
    p.coyote = p.onGround ? COYOTE : p.coyote - dt;
    if (p.buffer > 0 && p.coyote > 0) {
      p.vy = -JUMP;
      p.buffer = p.coyote = 0;
      this.events.push('jump');
    }
    if (!input.jump && p.vy < -250) p.vy = -250;    // letting go early makes a shorter hop
    p.vy = Math.min(p.vy + GRAVITY * dt, MAX_FALL);

    p.onGround = false;
    p.riding = null;
    this.moveX(p, p.vx * dt, true);
    this.moveY(p, p.vy * dt);

    p.inExit = false;
    const feet = p.y + p.h;
    this.eachTile(p.x + 3, p.y + 3, p.w - 6, p.h - 3, function (c, tx, ty) {
      if (c === '^' && feet > ty * T + 14) this.kill(p);
      else if ((c === 'a' && p.kind === 1) || (c === 'b' && p.kind === 0)) { if (feet > ty * T + 10) this.kill(p); }
      else if (c === 'k' && !this.hasKey) { this.hasKey = true; this.events.push('pickup'); }
      else if (c === 'E') p.inExit = true;
      else if (c === 'P' && !(this.checkpoint && this.checkpoint.x === tx && this.checkpoint.y === ty)) {
        this.checkpoint = { x: tx, y: ty };
        this.events.push('pickup');
      }
    });
    if (p.y > H + 60) this.kill(p);
  };

  World.prototype.stepButtons = function () {
    const bodies = this.bodies();
    const pressed = { u: false, v: false }, inDoor = { u: false, v: false };
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      this.eachTile(b.x, b.y, b.w, b.h, function (c, tx, ty) {
        if ((c === 'u' || c === 'v') && b.y + b.h > ty * T + T - 8 && b.x + b.w > tx * T + 4 && b.x < tx * T + T - 4) pressed[c] = true;
        if (c === 'U') inDoor.u = true;
        if (c === 'V') inDoor.v = true;
      });
    }
    // A door waits for the doorway to be empty before it shuts.
    ['u', 'v'].forEach(function (ch) {
      const want = pressed[ch] || (this.open[ch] && inDoor[ch]);
      if (want !== this.open[ch]) { this.open[ch] = want; this.events.push('door'); }
    }, this);
  };

  World.prototype.stepCrumble = function (dt) {
    const players = this.players;
    for (let ty = 0; ty < ROWS; ty++) {
      for (let tx = 0; tx < COLS; tx++) {
        if (this.grid[ty][tx] !== '~') continue;
        const key = tx + ',' + ty;
        const s = this.crumble[key] || (this.crumble[key] = { stood: 0, away: 0 });
        if (s.away > 0) {
          s.away -= dt;
          const box = { x: tx * T, y: ty * T, w: T, h: T };
          if (s.away <= 0) s.away = this.bodies().some(function (b) { return overlap(b, box); }) ? 0.2 : 0;
          continue;
        }
        const stoodOn = players.some(function (p) {
          return !p.dead && p.onGround && Math.abs(p.y + p.h - ty * T) < 0.5 && p.x < (tx + 1) * T && p.x + p.w > tx * T;
        });
        if (stoodOn) s.stood += dt;
        if (s.stood >= CRUMBLE_AFTER) {
          s.stood = 0;
          s.away = CRUMBLE_BACK;
          this.events.push('crumble');
        }
      }
    }
  };

  World.prototype.step = function (dt, inputs) {
    if (this.done) return;
    this.events.length = 0;
    this.time += dt;
    this.stepLifts(dt);
    this.stepCrates(dt);
    this.stepPlayer(this.players[0], inputs[0], dt);
    this.stepPlayer(this.players[1], inputs[1], dt);
    this.stepButtons();
    this.stepCrumble(dt);
    if (this.players.every(function (p) { return !p.dead && p.inExit; })) this.done = true;
  };

  // ---------- Drawing ----------

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawTile(ctx, world, c, tx, ty, colors, editing) {
    const x = tx * T, y = ty * T, now = world.time;
    if (c === '#') {
      ctx.fillStyle = '#3a4266';
      ctx.fillRect(x, y, T, T);
      if (world.tile(tx, ty - 1) !== '#') { ctx.fillStyle = '#6672a8'; ctx.fillRect(x, y, T, 5); }
    } else if (c === '^') {
      ctx.fillStyle = '#dfe3f5';
      ctx.beginPath();
      for (let i = 0; i < 3; i++) {
        ctx.moveTo(x + i * 10, y + T);
        ctx.lineTo(x + i * 10 + 5, y + 12);
        ctx.lineTo(x + i * 10 + 10, y + T);
      }
      ctx.fill();
    } else if (c === 'a' || c === 'b') {
      const wave = Math.sin(now * 3 + tx) * 2;
      ctx.fillStyle = colors[c === 'a' ? 0 : 1];
      ctx.globalAlpha = 0.8;
      ctx.fillRect(x, y + 7 + wave, T, T - 7 - wave);
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#ffffff66';
      ctx.fillRect(x, y + 7 + wave, T, 3);
    } else if (c === 'u' || c === 'v') {
      ctx.fillStyle = '#555d85';
      ctx.fillRect(x + 2, y + T - 4, T - 4, 4);
      ctx.fillStyle = CHANNEL_COLORS[c];
      const tall = world.open[c] ? 3 : 8;
      ctx.fillRect(x + 6, y + T - 4 - tall, T - 12, tall);
    } else if (c === 'U' || c === 'V') {
      const ch = c.toLowerCase();
      ctx.strokeStyle = ctx.fillStyle = CHANNEL_COLORS[ch];
      if (world.open[ch]) {
        ctx.globalAlpha = 0.3;
        ctx.strokeRect(x + 4.5, y + 0.5, T - 9, T - 1);
        ctx.globalAlpha = 1;
      } else {
        ctx.fillRect(x + 4, y, T - 8, T);
        ctx.fillStyle = '#00000033';
        ctx.fillRect(x + 13, y, 4, T);
      }
    } else if (c === '~') {
      const s = world.crumble[tx + ',' + ty] || { stood: 0, away: 0 };
      if (s.away > 0) {
        ctx.strokeStyle = '#8a6f4d55';
        ctx.setLineDash([4, 4]);
        ctx.strokeRect(x + 1.5, y + 1.5, T - 3, 10);
        ctx.setLineDash([]);
      } else {
        const shake = s.stood > 0 ? Math.sin(now * 60) * 1.5 : 0;
        ctx.fillStyle = '#a8845a';
        ctx.fillRect(x + shake, y, T, 12);
        ctx.strokeStyle = '#5e4630';
        ctx.beginPath();
        ctx.moveTo(x + 8 + shake, y); ctx.lineTo(x + 12 + shake, y + 6); ctx.lineTo(x + 9 + shake, y + 12);
        ctx.moveTo(x + 21 + shake, y); ctx.lineTo(x + 18 + shake, y + 12);
        ctx.stroke();
      }
    } else if (c === 'k') {
      if (world.hasKey) return;
      const bob = Math.sin(now * 4) * 2;
      ctx.strokeStyle = '#ffd93d';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x + 10, y + 14 + bob, 5, 0, 7);
      ctx.moveTo(x + 15, y + 14 + bob); ctx.lineTo(x + 26, y + 14 + bob);
      ctx.moveTo(x + 22, y + 14 + bob); ctx.lineTo(x + 22, y + 19 + bob);
      ctx.stroke();
      ctx.lineWidth = 1;
    } else if (c === 'L') {
      if (world.hasKey) return;
      ctx.fillStyle = '#b8860b';
      ctx.fillRect(x + 2, y, T - 4, T);
      ctx.fillStyle = '#2a2000';
      ctx.beginPath();
      ctx.arc(x + 15, y + 12, 4, 0, 7);
      ctx.fill();
      ctx.fillRect(x + 13, y + 13, 4, 9);
    } else if (c === 'P') {
      const on = world.checkpoint && world.checkpoint.x === tx && world.checkpoint.y === ty;
      ctx.fillStyle = '#c8cde6';
      ctx.fillRect(x + 8, y + 2, 3, T - 2);
      ctx.fillStyle = on ? '#4cd97b' : '#7c84a8';
      ctx.beginPath();
      ctx.moveTo(x + 11, y + 3); ctx.lineTo(x + 26, y + 9); ctx.lineTo(x + 11, y + 15);
      ctx.fill();
    } else if (c === 'E') {
      ctx.fillStyle = '#4cd97b';
      ctx.globalAlpha = 0.25 + 0.1 * Math.sin(now * 3);
      ctx.fillRect(x + 2, y, T - 4, T);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#4cd97b';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 3, y + 1, T - 6, T - 1);
      ctx.lineWidth = 1;
    } else if (c === '|' && editing) {
      ctx.fillStyle = '#ffffff55';
      ctx.fillRect(x + 13, y + 2, 4, T - 4);
    }
  }

  function drawPlayer(ctx, p, color, marked, now) {
    if (p.dead) {
      ctx.strokeStyle = color;
      ctx.globalAlpha = p.dead / 0.6;
      ctx.beginPath();
      ctx.arc(p.x + p.w / 2, p.y + p.h / 2, (0.6 - p.dead) * 60 + 6, 0, 7);
      ctx.stroke();
      ctx.globalAlpha = 1;
      return;
    }
    ctx.fillStyle = color;
    roundRect(ctx, p.x, p.y, p.w, p.h, 6);
    ctx.fill();
    ctx.fillStyle = '#fff';
    const ex = p.x + p.w / 2 + p.face * 3;
    ctx.fillRect(ex - 6, p.y + 7, 5, 7);
    ctx.fillRect(ex + 2, p.y + 7, 5, 7);
    ctx.fillStyle = '#14162a';
    ctx.fillRect(ex - 5 + p.face * 1.5, p.y + 9, 3, 4);
    ctx.fillRect(ex + 3 + p.face * 1.5, p.y + 9, 3, 4);
    if (marked) {
      const bob = Math.sin(now * 6) * 2;
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.moveTo(p.x + p.w / 2 - 6, p.y - 14 + bob);
      ctx.lineTo(p.x + p.w / 2 + 6, p.y - 14 + bob);
      ctx.lineTo(p.x + p.w / 2, p.y - 6 + bob);
      ctx.fill();
    }
  }

  function drawWorld(ctx, world, colors, opts) {
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#161a30');
    sky.addColorStop(1, '#232a4a');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    for (let ty = 0; ty < ROWS; ty++) {
      for (let tx = 0; tx < COLS; tx++) {
        const c = world.grid[ty][tx];
        if (c !== '.') drawTile(ctx, world, c, tx, ty, colors, opts.editing);
      }
    }
    world.lifts.forEach(function (l) {
      ctx.fillStyle = '#aab2d6';
      roundRect(ctx, l.x, l.y, l.w, l.h, 4);
      ctx.fill();
      ctx.fillStyle = '#6672a8';
      ctx.fillRect(l.x + 6, l.y + 4, l.w - 12, 2);
    });
    world.crates.forEach(function (c) {
      ctx.fillStyle = '#b07a3c';
      ctx.fillRect(c.x, c.y, c.w, c.h);
      ctx.strokeStyle = '#6e4a20';
      ctx.lineWidth = 2;
      ctx.strokeRect(c.x + 1, c.y + 1, c.w - 2, c.h - 2);
      ctx.beginPath();
      ctx.moveTo(c.x + 2, c.y + 2); ctx.lineTo(c.x + c.w - 2, c.y + c.h - 2);
      ctx.moveTo(c.x + c.w - 2, c.y + 2); ctx.lineTo(c.x + 2, c.y + c.h - 2);
      ctx.stroke();
      ctx.lineWidth = 1;
    });
    world.players.forEach(function (p, i) {
      drawPlayer(ctx, p, colors[i], opts.marked === i, world.time);
    });

    if (opts.editing) {
      ctx.strokeStyle = '#ffffff14';
      ctx.beginPath();
      for (let x = 0; x <= COLS; x++) { ctx.moveTo(x * T + 0.5, 0); ctx.lineTo(x * T + 0.5, H); }
      for (let y = 0; y <= ROWS; y++) { ctx.moveTo(0, y * T + 0.5); ctx.lineTo(W, y * T + 0.5); }
      ctx.stroke();
    }
  }

  // ---------- The game ----------

  const PALETTE = [
    ['#', 'Wall'], ['.', 'Eraser'], ['1', 'P1 start'], ['2', 'P2 start'], ['E', 'Exit'], ['^', 'Spikes'],
    ['a', 'P1 pool'], ['b', 'P2 pool'], ['u', 'Button 1'], ['U', 'Door 1'], ['v', 'Button 2'], ['V', 'Door 2'],
    ['C', 'Crate'], ['~', 'Crumble'], ['k', 'Key'], ['L', 'Lock'], ['P', 'Flag'],
    ['m', 'Side lift'], ['n', 'Up lift'], ['|', 'Lift stop']
  ];
  const MEDALS = ['', 'Bronze', 'Silver', 'Gold'];
  const MEDAL_ICONS = ['', '🥉', '🥈', '🥇'];

  function start(root, session) {
    const h = KG.h, store = KG.store, input = KG.input;
    const levels = KG.courseLevels;
    const solo = !session.p2;
    const people = solo ? [session.p1] : [session.p1, session.p2];
    const colors = [session.p1.color, solo ? '#35c9d6' : session.p2.color];
    if (colors[0] === colors[1]) colors[1] = colors[0] === '#35c9d6' ? '#ff9f43' : '#35c9d6';

    const stage = KG.stage(root, 'Twin Trek', session.exit);
    const ctx = stage.ctx;
    let mode = 'menu';          // menu | play | editor
    let world = new World(levels[0].rows);
    let current = null;         // { index } for built-in levels, { custom } for saved ones, { test: true } from the editor
    let active = 0;             // which character a solo player controls
    let edit = null;            // { id, name, grid, tool }

    function best(profile) {
      const s = store.data.stats[profile.id];
      return (s && s.games.course && s.games.course.best) || {};
    }
    function medalFor(i) {
      return Math.max.apply(null, people.map(function (p) { return best(p)['m' + i] || 0; }));
    }
    function unlocked(i) {
      return i === 0 || medalFor(i - 1) > 0;
    }
    function rowsOf(what) {
      return what.test ? edit.grid.map(function (r) { return r.join(''); }) : what.custom ? what.custom.rows : levels[what.index].rows;
    }
    function titleOf(what) {
      return what.test ? 'Testing: ' + edit.name : what.custom ? what.custom.name : (what.index + 1) + '. ' + levels[what.index].name;
    }

    function play(what) {
      current = what;
      world = new World(rowsOf(what));
      active = 0;
      mode = 'play';
      stage.below.replaceChildren();
      stage.hide();
      stage.hint.textContent = (solo ? 'Move and jump with your keys, Action 2 swaps character. ' : '') + 'Esc: menu · R: restart';
    }

    // ----- Menus -----

    function showLevels() {
      mode = 'menu';
      stage.below.replaceChildren();
      stage.hint.textContent = '';
      const customs = store.data.levels;
      stage.show(KG.panel('Choose a level',
        h('div', { class: 'level-grid' }, levels.map(function (lv, i) {
          const open = unlocked(i);
          return h('button', {
            class: 'btn level' + (open && !medalFor(i) ? ' primary' : ''), disabled: !open,
            title: open ? '' : 'Finish level ' + i + ' to unlock',
            onclick: function () { play({ index: i }); }
          }, h('span', { class: 'level-num' }, open ? i + 1 : '🔒'), h('span', null, lv.name),
            h('span', { class: 'level-medal' }, MEDAL_ICONS[medalFor(i)]));
        })),
        h('h3', null, 'Your own levels'),
        customs.length ? h('div', { class: 'custom-list' }, customs.map(function (lv) {
          return h('div', { class: 'row' },
            h('span', { class: 'grow' }, lv.name, lv.author ? h('span', { class: 'muted' }, ' by ' + lv.author) : null),
            h('button', { class: 'btn', onclick: function () { play({ custom: lv }); } }, 'Play'),
            h('button', { class: 'btn', onclick: function () { openEditor(lv); } }, 'Edit'),
            h('button', {
              class: 'btn danger',
              onclick: function () {
                if (!confirm('Delete the level "' + lv.name + '"?')) return;
                store.deleteLevel(lv.id);
                showLevels();
              }
            }, 'Delete'));
        })) : h('p', { class: 'muted' }, 'None yet. Build one in the editor.'),
        h('div', { class: 'row' },
          h('button', { class: 'btn', onclick: function () { openEditor(null); } }, 'New level in the editor'))));
    }

    function showPause() {
      stage.show(KG.panel('Paused',
        h('p', { class: 'muted' }, titleOf(current)),
        h('button', { class: 'btn primary', onclick: function () { stage.hide(); } }, 'Keep playing'),
        h('button', { class: 'btn', onclick: function () { play(current); } }, 'Restart level'),
        current.test
          ? h('button', { class: 'btn', onclick: function () { openEditor(); } }, 'Back to the editor')
          : h('button', { class: 'btn', onclick: showLevels }, 'Choose another level')));
    }

    function finish() {
      KG.sound('win');
      const time = Math.round(world.time * 10) / 10;
      const lines = [h('p', null, 'Time ' + KG.fmtTime(time) + ' · ' + world.deaths + (world.deaths === 1 ? ' slip' : ' slips'))];
      const buttons = [];

      if (current.index != null) {
        const lv = levels[current.index], i = current.index;
        const medal = time <= lv.gold ? 3 : time <= lv.silver ? 2 : 1;
        const points = {};
        let record = false;
        people.forEach(function (p) {
          points[p.id] = Math.max(0, medal - (best(p)['m' + i] || 0));   // points only for a better medal
          store.setBest(p.id, 'course', 'm' + i, medal, false);
          if (store.setBest(p.id, 'course', 't' + i, time, true)) record = true;
        });
        store.recordResult({
          game: 'course', players: people.map(function (p) { return p.id; }), winner: null, points: points,
          note: 'Level ' + (i + 1) + ' in ' + KG.fmtTime(time) + ', ' + MEDALS[medal].toLowerCase()
        });
        lines.unshift(h('p', { class: 'big-medal' }, MEDAL_ICONS[medal] + ' ' + MEDALS[medal]));
        lines.push(h('p', { class: 'muted' }, (record ? 'New best time! ' : '') +
          'Gold: under ' + KG.fmtTime(lv.gold) + ' · Silver: under ' + KG.fmtTime(lv.silver)));
        if (i + 1 < levels.length) {
          buttons.push(h('button', { class: 'btn primary', onclick: function () { play({ index: i + 1 }); } }, 'Next level'));
        }
      }
      buttons.push(h('button', { class: 'btn', onclick: function () { play(current); } }, 'Play again'));
      buttons.push(current.test
        ? h('button', { class: 'btn primary', onclick: function () { openEditor(); } }, 'Back to the editor')
        : h('button', { class: 'btn', onclick: showLevels }, 'Choose another level'));
      stage.show(KG.panel('Level complete!', lines, buttons));
    }

    // ----- Editor -----

    function blankGrid() {
      const grid = [];
      for (let y = 0; y < ROWS; y++) grid.push(new Array(COLS).fill(y === ROWS - 1 ? '#' : '.'));
      grid[16][1] = '1'; grid[16][3] = '2'; grid[16][29] = 'E'; grid[16][30] = 'E';
      return grid;
    }

    function refreshEditorWorld() {
      world = new World(edit.grid.map(function (r) { return r.join(''); }));
    }

    function paint(e) {
      if (mode !== 'editor' || stage.open || !(e.buttons & 3)) return;
      const box = stage.canvas.getBoundingClientRect();
      const tx = Math.floor((e.clientX - box.left) / box.width * COLS);
      const ty = Math.floor((e.clientY - box.top) / box.height * ROWS);
      if (tx < 0 || tx >= COLS || ty < 0 || ty >= ROWS) return;
      const tool = e.buttons & 2 ? '.' : edit.tool;     // right mouse button erases
      if (edit.grid[ty][tx] === tool) return;
      if (tool === '1' || tool === '2') {
        edit.grid.forEach(function (row) { const at = row.indexOf(tool); if (at >= 0) row[at] = '.'; });
      }
      edit.grid[ty][tx] = tool;
      refreshEditorWorld();
    }

    // Called with a level to edit it, with null for a new one, or with
    // nothing to come back from a test run.
    function openEditor(lv) {
      if (lv !== undefined) {
        edit = lv
          ? { id: lv.id, name: lv.name, grid: cleanRows(lv.rows).map(function (r) { return r.split(''); }), tool: '#' }
          : { id: null, name: 'My level', grid: blankGrid(), tool: '#' };
      }
      mode = 'editor';
      stage.hide();
      stage.hint.textContent = 'Pick a tile below, then click or drag on the map. Right-click erases.';
      refreshEditorWorld();

      const status = h('span', { class: 'muted grow' });
      const name = h('input', {
        type: 'text', maxLength: 24, value: edit.name, class: 'level-name',
        oninput: function () { edit.name = name.value; }
      });
      const tools = h('div', { class: 'palette' });
      function paintTools() {
        tools.replaceChildren.apply(tools, PALETTE.map(function (t) {
          return h('button', {
            class: 'btn tool' + (t[0] === edit.tool ? ' primary' : ''),
            onclick: function () { edit.tool = t[0]; paintTools(); }
          }, t[1]);
        }));
      }
      paintTools();
      function rows() { return edit.grid.map(function (r) { return r.join(''); }); }

      stage.below.replaceChildren(
        tools,
        h('div', { class: 'row' },
          h('label', null, 'Name ', name),
          h('button', {
            class: 'btn primary',
            onclick: function () {
              const bad = problems(rows());
              if (bad) { status.textContent = bad; return; }
              play({ test: true });
            }
          }, 'Test it'),
          h('button', {
            class: 'btn',
            onclick: function () {
              const bad = problems(rows());
              if (bad) { status.textContent = bad; return; }
              const res = store.saveLevel({ id: edit.id, name: edit.name, author: session.p1.name, rows: rows() });
              if (res.error) { status.textContent = res.error; return; }
              edit.id = res.level.id;
              status.textContent = 'Saved.';
            }
          }, 'Save'),
          h('button', {
            class: 'btn',
            onclick: function () {
              if (!confirm('Clear the whole map?')) return;
              edit.grid = blankGrid();
              refreshEditorWorld();
            }
          }, 'Clear'),
          h('button', { class: 'btn', onclick: showLevels }, 'Done'),
          status));
    }

    stage.canvas.addEventListener('mousedown', paint);
    stage.canvas.addEventListener('mousemove', paint);
    stage.canvas.addEventListener('contextmenu', function (e) { if (mode === 'editor') e.preventDefault(); });

    // ----- Loop -----

    function read(slot) {
      return {
        left: input.held(slot, 'left'), right: input.held(slot, 'right'),
        jump: input.held(slot, 'up') || input.held(slot, 'a1'),
        jumpHit: input.hit(slot, 'up') || input.hit(slot, 'a1')
      };
    }

    function update(dt) {
      if (mode !== 'play') { world.time += dt; return; }   // keeps the menu backdrop animating
      if (stage.open) {
        if (input.keyHit('Escape') && !world.done) stage.hide();
        return;
      }
      if (input.keyHit('Escape')) { showPause(); return; }
      if (input.keyHit('KeyR')) { play(current); return; }

      const idle = { left: false, right: false, jump: false, jumpHit: false };
      let inputs;
      if (solo) {
        if (input.hit('p1', 'a2')) { active = 1 - active; KG.sound('swap'); }
        inputs = active === 0 ? [read('p1'), idle] : [idle, read('p1')];
      } else {
        inputs = [read('p1'), read('p2')];
      }
      world.step(dt, inputs);
      world.events.forEach(KG.sound);
      if (world.done) finish();
    }

    function draw() {
      drawWorld(ctx, world, colors, { editing: mode === 'editor', marked: mode === 'play' && solo ? active : -1 });
      if (mode !== 'play') return;
      ctx.font = '600 16px system-ui, sans-serif';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#eef0fa';
      ctx.textAlign = 'left';
      ctx.fillText(titleOf(current), 12, 10);
      ctx.textAlign = 'right';
      ctx.fillText(KG.fmtTime(world.time) + '   slips ' + world.deaths, W - 12, 10);
      const hint = current.index != null && levels[current.index].hint;
      if (hint && world.time < 7) {
        ctx.textAlign = 'center';
        ctx.globalAlpha = Math.min(1, 7 - world.time);
        ctx.fillStyle = '#ffd93d';
        ctx.fillText(hint, W / 2, 40);
        ctx.globalAlpha = 1;
      }
    }

    input.enable(true);
    const stopLoop = KG.loop(update, draw);
    showLevels();
    return function () {
      stopLoop();
      input.enable(false);
    };
  }

  KG.game('course').start = start;
  KG.course = { World: World, cleanRows: cleanRows, problems: problems };
})();
