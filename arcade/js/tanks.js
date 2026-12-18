// Spin Tanks: one-button tank fights. Every tank keeps spinning. Tap the button to fire a missile the way the
// tank is facing; hold it to stop spinning and drive that way.
//   Battle: 5 arenas, bots, one life. In 1 player, beat all the bots; in 2 players, be the last one left.
//   Course: 10 scrolling obstacle courses with bot tanks on the way. 1 player: one hit and you're out.
//           2 players: a hit freezes you for 2 seconds, and falling off the back of the screen loses.
(function () {
  'use strict';

  const KG = window.KG;
  const W = 960, H = 540, R = 15, WALL = 16;
  const DRIVE = 150, MISSILE = 430, MISSILE_LIFE = 2.6, TAP = 0.2, FREEZE = 2;
  const SPINS = { slow: { name: 'Slow', v: 2.0 }, normal: { name: 'Normal', v: 2.8 }, fast: { name: 'Fast', v: 3.8 } };
  const SKILLS = {
    easy: { name: 'Easy', tol: 0.3, err: 0.25, cd: 1.2, think: 0.35, lead: 0, range: 300, eager: 0.3 },
    normal: { name: 'Normal', tol: 0.2, err: 0.12, cd: 0.8, think: 0.2, lead: 0.5, range: 380, eager: 0.55 },
    hard: { name: 'Hard', tol: 0.12, err: 0.05, cd: 0.5, think: 0.1, lead: 1, range: 480, eager: 0.85 }
  };
  const HUMAN_COLORS = ['#4cc3ff', '#ffb03a'];
  const BOT_COLORS = ['#7ed957', '#b77bff', '#ff6b6b', '#e8e8e8', '#ffe14d', '#3ddbb4', '#ff7ad1'];

  // ---------- Arenas (Battle) ----------

  const BORDER = [[0, 0, W, WALL], [0, H - WALL, W, WALL], [0, 0, WALL, H], [W - WALL, 0, WALL, H]];
  const SPAWNS = [[70, 70], [890, 470], [890, 70], [70, 470], [300, 60], [660, 480], [60, 270], [900, 270]];
  const ARENAS = [
    { name: 'Open Field', floor: '#3f6b3a', grid: '#46763f', wall: '#8a6a43',
      walls: [[200, 150, 50, 50], [710, 340, 50, 50], [455, 245, 50, 50], [300, 390, 70, 30], [590, 120, 70, 30]] },
    { name: 'Stone Maze', floor: '#4a4d57', grid: '#525661', wall: '#8d93a3',
      walls: [[150, 120, 180, 20], [150, 120, 20, 110], [630, 120, 180, 20], [790, 120, 20, 110],
              [150, 400, 180, 20], [150, 310, 20, 110], [630, 400, 180, 20], [790, 310, 20, 110],
              [380, 200, 200, 20], [380, 320, 200, 20]] },
    { name: 'Desert Pillars', floor: '#b99a62', grid: '#c2a46c', wall: '#7c5f36',
      walls: (function () {
        const out = [];
        [200, 340, 620, 760].forEach(function (x) { [160, 270, 380].forEach(function (y) { out.push([x - 18, y - 18, 36, 36]); }); });
        out.push([462, 140, 36, 36], [462, 364, 36, 36]);
        return out;
      })() },
    { name: 'Snow Fortress', floor: '#d9e4ef', grid: '#cfdbe8', wall: '#6f88a6',
      walls: [[360, 180, 90, 18], [510, 180, 90, 18], [360, 342, 90, 18], [510, 342, 90, 18],
              [360, 180, 18, 60], [360, 300, 18, 60], [582, 180, 18, 60], [582, 300, 18, 60],
              [130, 130, 80, 18], [130, 130, 18, 80], [750, 130, 80, 18], [812, 130, 18, 80],
              [130, 392, 80, 18], [130, 330, 18, 80], [750, 392, 80, 18], [812, 330, 18, 80]] },
    { name: 'Lava Ring', floor: '#2b2326', grid: '#332a2d', wall: '#5c5258',
      walls: [[460, 240, 40, 60], [180, 110, 40, 40], [740, 390, 40, 40]],
      lava: [[250, 200, 120, 140], [590, 200, 120, 140], [430, 120, 100, 50], [430, 370, 100, 50]] }
  ];

  // ---------- Courses (scrolling to the right) ----------

  function rng(seed) {
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  // Each piece adds walls, moving blocks or bot tanks from x onward and returns how wide it is.
  const PIECES = {
    gate: function (x, r, c) {
      const gy = 130 + r() * 280;
      c.walls.push([x + 120, WALL, 22, gy - 65 - WALL], [x + 120, gy + 65, 22, H - WALL - gy - 65]);
      return 260;
    },
    double: function (x, r, c) {
      const top = r() < 0.5, a = top ? 110 : 430, b = top ? 430 : 110;
      c.walls.push([x + 100, WALL, 22, a - 65 - WALL], [x + 100, a + 65, 22, H - WALL - a - 65]);
      c.walls.push([x + 300, WALL, 22, b - 65 - WALL], [x + 300, b + 65, 22, H - WALL - b - 65]);
      if (r() < 0.6) c.bots.push({ x: x + 210, y: 270, kind: 'turret' });
      return 440;
    },
    pillars: function (x, r, c) {
      [70, 200, 330].forEach(function (dx, i) {
        const ys = i % 2 ? [120, 270, 420] : [190, 350];
        ys.forEach(function (y) { c.walls.push([x + dx - 20, y - 20 + (r() - 0.5) * 30, 40, 40]); });
      });
      return 420;
    },
    turret: function (x, r, c) {
      c.walls.push([x + 60, 140, 40, 40], [x + 60, 360, 40, 40]);
      c.bots.push({ x: x + 230, y: 270 + (r() - 0.5) * 220, kind: 'turret' });
      return 400;
    },
    slider: function (x, r, c) {
      c.walls.push([x + 130, WALL, 22, 195 - WALL], [x + 130, 345, 22, H - WALL - 345]);
      c.movers.push({ x: x + 130, y: 195, w: 22, h: 70, axis: 'y', range: 80, speed: 1.2 + r() * 0.8, phase: r() * 6 });
      if (r() < 0.6) c.bots.push({ x: x + 250, y: 270 + (r() - 0.5) * 240, kind: 'turret' });
      return 300;
    },
    corridor: function (x, r, c) {
      const cy = 190 + r() * 160;
      c.walls.push([x + 40, WALL, 380, cy - 80 - WALL], [x + 40, cy + 80, 380, H - WALL - cy - 80]);
      return 470;
    },
    patrol: function (x, r, c) {
      c.walls.push([x + 60, 80, 40, 40], [x + 60, 420, 40, 40]);
      c.bots.push({ x: x + 220, y: 270, kind: 'patrol', from: 90, to: 450, speed: 55 + r() * 30, phase: r() * 6 });
      return 360;
    },
    crossfire: function (x, r, c) {
      c.bots.push({ x: x + 210, y: 70, kind: 'turret' }, { x: x + 210, y: 470, kind: 'turret' });
      c.walls.push([x + 120, 230, 30, 80]);
      return 420;
    }
  };
  const COURSES = [
    { name: 'First Steps', floor: '#3f6b3a', grid: '#46763f', wall: '#8a6a43', parts: ['gate', 'pillars', 'gate', 'turret'] },
    { name: 'Zig Zag', floor: '#4a4d57', grid: '#525661', wall: '#8d93a3', parts: ['double', 'double', 'turret', 'double'] },
    { name: 'Pillar Park', floor: '#b99a62', grid: '#c2a46c', wall: '#7c5f36', parts: ['pillars', 'turret', 'pillars', 'pillars', 'patrol'] },
    { name: 'Turret Alley', floor: '#2f4257', grid: '#364a61', wall: '#8aa0b8', parts: ['turret', 'corridor', 'turret', 'crossfire'] },
    { name: 'Slider Gates', floor: '#44395a', grid: '#4b4063', wall: '#a08bc4', parts: ['slider', 'slider', 'gate', 'slider', 'turret'] },
    { name: 'The Snake', floor: '#3c5a4c', grid: '#436454', wall: '#9cc4a8', parts: ['double', 'corridor', 'double', 'corridor', 'patrol'] },
    { name: 'Crossfire', floor: '#5a3b33', grid: '#64433a', wall: '#c49a8a', parts: ['crossfire', 'pillars', 'crossfire', 'patrol', 'crossfire'] },
    { name: 'Bunker Run', floor: '#4d4a3a', grid: '#575341', wall: '#a69f7c', parts: ['corridor', 'turret', 'slider', 'patrol', 'corridor', 'turret'] },
    { name: 'Moving Maze', floor: '#d9e4ef', grid: '#cfdbe8', wall: '#6f88a6', parts: ['slider', 'double', 'slider', 'pillars', 'slider', 'patrol'] },
    { name: 'Grand Gauntlet', floor: '#2b2326', grid: '#332a2d', wall: '#7a6e76',
      parts: ['gate', 'turret', 'slider', 'crossfire', 'double', 'patrol', 'corridor', 'slider', 'crossfire'] }
  ];

  function buildCourse(i) {
    const def = COURSES[i], r = rng(1000 + i * 77), c = { walls: [], movers: [], bots: [] };
    let x = 320;
    def.parts.forEach(function (p) { x += PIECES[p](x, r, c); });
    c.finish = x + 120;
    c.length = c.finish + 260;
    c.walls.push([0, 0, c.length, WALL], [0, H - WALL, c.length, WALL], [0, 0, WALL, H], [c.length - WALL, 0, WALL, H]);
    return c;
  }

  // ---------- Geometry ----------

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function angDiff(a, b) { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; }
  function inRect(x, y, r, pad) { return x > r[0] - pad && x < r[0] + r[2] + pad && y > r[1] - pad && y < r[1] + r[3] + pad; }

  // Does the segment from (x1,y1) to (x2,y2) cross the rectangle?
  function segHits(x1, y1, x2, y2, r) {
    let t0 = 0, t1 = 1;
    const dx = x2 - x1, dy = y2 - y1;
    const p = [-dx, dx, -dy, dy], q = [x1 - r[0], r[0] + r[2] - x1, y1 - r[1], r[1] + r[3] - y1];
    for (let i = 0; i < 4; i++) {
      if (p[i] === 0) { if (q[i] < 0) return false; continue; }
      const t = q[i] / p[i];
      if (p[i] < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; }
    }
    return true;
  }

  // Pushes a round tank out of a rectangle.
  function pushOut(t, r) {
    const px = clamp(t.x, r[0], r[0] + r[2]), py = clamp(t.y, r[1], r[1] + r[3]);
    let dx = t.x - px, dy = t.y - py;
    const d2 = dx * dx + dy * dy;
    if (d2 >= R * R) return false;
    if (d2 > 0.0001) {
      const d = Math.sqrt(d2);
      t.x += dx / d * (R - d); t.y += dy / d * (R - d);
    } else {
      const left = t.x - r[0], right = r[0] + r[2] - t.x, up = t.y - r[1], down = r[1] + r[3] - t.y, m = Math.min(left, right, up, down);
      if (m === left) t.x = r[0] - R; else if (m === right) t.x = r[0] + r[2] + R; else if (m === up) t.y = r[1] - R; else t.y = r[1] + r[3] + R;
    }
    return true;
  }

  // ---------- The game ----------

  function start(root, session) {
    const h = KG.h, store = KG.store, input = KG.input;
    const stage = KG.stage(root, 'Spin Tanks', session.exit);
    const ctx = stage.ctx, canvas = stage.canvas;
    const net = KG.net && KG.net.role === 'host' ? KG.net : null;
    const me = session.p1;
    const prefs = Object.assign({ players: 1, mode: 'battle', arena: 0, course: 0, bots: 3, skill: 'normal', spin: 'normal', rounds: 3 },
      store.prefs(me.id, 'tanks') || {});
    let mode = 'lobby';            // lobby | count | play | over | done
    let world = null;              // the current round
    let count = 0, overT = 0;
    let wins = [0, 0];             // 2-player battle: rounds won
    let people = [];

    function remember() { store.setPrefs(me.id, 'tanks', prefs); }
    function twoPlayers() { return prefs.players === 2 && !!session.p2; }

    // ----- The one button -----

    const keys = {}, taps = {};
    let mouseDown = false, mouseTap = false;
    const onKeyDown = function (e) {
      if (e.repeat) return;
      if (!keys[e.code]) taps[e.code] = true;
      keys[e.code] = true;
      if (mode === 'play' && !stage.open && (e.code === 'Space' || e.code === 'Enter')) e.preventDefault();
    };
    const onKeyUp = function (e) { keys[e.code] = false; };
    const onBlur = function () { Object.keys(keys).forEach(function (k) { keys[k] = false; }); mouseDown = false; };
    const onDown = function (e) { if (e.button === 0) { mouseDown = true; mouseTap = true; e.preventDefault(); } };
    const onUp = function () { mouseDown = false; };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    canvas.addEventListener('mousedown', onDown);
    window.addEventListener('mouseup', onUp);

    // Which keys are each player's button. One player: any of them. Two on one laptop: P1 = F, Space or the
    // mouse; P2 = K or Enter. Playing together: everything here is P1, everything on the other laptop is P2.
    function button(slot) {
      const c = store.data.settings.controls, a = c.p1.a1, b = c.p2.a1;
      const local = function (codes, mouse) {
        let down = false, tap = false;
        codes.forEach(function (k) { if (keys[k]) down = true; if (taps[k]) tap = true; });
        if (mouse) { down = down || mouseDown; tap = tap || mouseTap; }
        return { down: down, tap: tap };
      };
      if (slot === 0) return local(!twoPlayers() || net ? [a, b, 'Space', 'Enter'] : [a, 'Space'], true);
      if (net) {
        const r = net.remote, codes = [a, b, 'Space', 'Enter', 'Mouse0'];
        return { down: codes.some(function (k) { return r.down[k]; }), tap: codes.some(function (k) { return r.hits[k]; }) };
      }
      return local([b, 'Enter'], false);
    }
    function clearTaps() { Object.keys(taps).forEach(function (k) { delete taps[k]; }); mouseTap = false; }

    // ----- Making a round -----

    function makeTank(x, y, color, name, human, slot) {
      return {
        x: x, y: y, a: Math.random() * Math.PI * 2, color: color, name: name, human: human, slot: slot,
        alive: true, frozen: 0, cd: 0, pressing: false, pressT: 0, driving: false, kills: 0,
        brain: { t: 0, drive: 0, heading: null, err: 0, lastX: x, lastY: y, stuck: 0 }, finished: false
      };
    }

    function newRound() {
      const two = twoPlayers();
      const w = { kind: prefs.mode, tanks: [], missiles: [], parts: [], t: 0, camX: 0, skill: SKILLS[prefs.skill], spin: SPINS[prefs.spin].v };
      people = two ? [session.p1, session.p2] : [session.p1];
      if (prefs.mode === 'battle') {
        const a = ARENAS[prefs.arena];
        w.theme = a; w.walls = BORDER.concat(a.walls); w.lava = a.lava || []; w.movers = []; w.length = W;
        const spots = SPAWNS.slice();
        people.forEach(function (p, i) { const s = spots.shift(); w.tanks.push(makeTank(s[0], s[1], HUMAN_COLORS[i], p.name, true, i)); });
        const bots = Math.max(two ? 0 : 1, Math.min(prefs.bots, 8 - people.length));
        for (let i = 0; i < bots; i++) { const s = spots.shift(); w.tanks.push(makeTank(s[0], s[1], BOT_COLORS[i % BOT_COLORS.length], 'Bot ' + (i + 1), false, -1)); }
      } else {
        const c = buildCourse(prefs.course);
        w.theme = COURSES[prefs.course]; w.walls = c.walls; w.lava = []; w.movers = c.movers; w.length = c.length; w.finish = c.finish;
        people.forEach(function (p, i) { w.tanks.push(makeTank(90, two ? (i ? 320 : 220) : 270, HUMAN_COLORS[i], p.name, true, i)); });
        c.bots.forEach(function (b, i) {
          const t = makeTank(b.x, b.y, BOT_COLORS[(i + 2) % BOT_COLORS.length], 'Bot', false, -1);
          t.course = b;
          w.tanks.push(t);
        });
      }
      w.tanks.forEach(function (t) { if (t.human) t.a = prefs.mode === 'course' ? 0 : t.a; });
      return w;
    }

    function solids(w) {
      const list = w.walls.slice();
      w.movers.forEach(function (m) {
        const off = (Math.sin(w.t * m.speed + m.phase) + 1) / 2 * m.range;
        list.push(m.axis === 'y' ? [m.x, m.y + off, m.w, m.h] : [m.x + off, m.y, m.w, m.h]);
      });
      return list;
    }

    function clearShot(w, x1, y1, x2, y2, rects) {
      return !rects.some(function (r) { return segHits(x1, y1, x2, y2, r); });
    }

    // ----- Rules -----

    function fire(w, t) {
      if (t.cd > 0) return;
      if (w.missiles.filter(function (m) { return m.owner === t; }).length >= 3) return;
      t.cd = t.human ? 0.35 : w.skill.cd;
      const ca = Math.cos(t.a), sa = Math.sin(t.a);
      w.missiles.push({ x: t.x + ca * (R + 8), y: t.y + sa * (R + 8), vx: ca * MISSILE, vy: sa * MISSILE, owner: t, t: 0 });
      KG.sound('shot');
    }

    function boom(w, x, y, color, n) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, s = 40 + Math.random() * 160;
        w.parts.push({ x: x, y: y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, t: 0, life: 0.4 + Math.random() * 0.5, color: Math.random() < 0.5 ? color : '#ffcf5a', size: 2 + Math.random() * 4 });
      }
    }

    function hitTank(w, t, by) {
      if (!t.alive || t.frozen > 0 || t.finished) return;
      if (w.kind === 'course' && t.human && twoPlayers()) {
        t.frozen = FREEZE; t.pressing = t.driving = false;
        boom(w, t.x, t.y, '#bfe9ff', 14);
        KG.sound('guard');
        return;
      }
      t.alive = false;
      if (by && by !== t) by.kills++;
      boom(w, t.x, t.y, t.color, 36);
      KG.sound('boom');
    }

    function controlHuman(w, t, dt) {
      const b = button(t.slot);
      if (b.tap && !t.pressing) { t.pressing = true; t.pressT = 0; }
      if (t.pressing) {
        if (b.down) { t.pressT += dt; if (t.pressT > TAP) t.driving = true; }
        else {
          if (!t.driving) fire(w, t);
          t.pressing = t.driving = false;
        }
      } else if (b.down) { t.pressing = true; t.pressT = 0; }
    }

    function enemiesOf(w, t) {
      return w.tanks.filter(function (o) {
        if (o === t || !o.alive || o.finished) return false;
        return w.kind === 'course' ? o.human : true;
      });
    }

    function safeAhead(w, t, dist) {
      const x = t.x + Math.cos(t.a) * dist, y = t.y + Math.sin(t.a) * dist;
      return !w.lava.some(function (r) { return inRect(x, y, r, R) || segHits(t.x, t.y, x, y, r); });
    }

    function controlBot(w, t, dt, rects) {
      const sk = w.skill, br = t.brain;
      const foes = enemiesOf(w, t);
      let target = null, best = 1e9;
      foes.forEach(function (o) { const d = Math.hypot(o.x - t.x, o.y - t.y); if (d < best) { best = d; target = o; } });
      br.t -= dt;
      if (br.t <= 0) {
        br.t = sk.think * (0.7 + Math.random() * 0.6);
        br.err = (Math.random() - 0.5) * 2 * sk.err;
        br.keen = Math.random() < sk.eager;   // weaker bots often let a chance go
        if (t.course) br.heading = null;
        else {
          // Pick where to go: dodge a missile coming this way, else close in on the target, else wander.
          let danger = null;
          w.missiles.forEach(function (m) {
            if (m.owner === t) return;
            const rx = t.x - m.x, ry = t.y - m.y, sp = MISSILE;
            const along = (rx * m.vx + ry * m.vy) / sp;
            if (along <= 0 || along > 220) return;
            const side = Math.abs(rx * m.vy - ry * m.vx) / sp;
            if (side < R + 14) danger = m;
          });
          if (danger) {
            const perp = Math.atan2(danger.vy, danger.vx) + Math.PI / 2;
            br.heading = Math.abs(angDiff(t.a, perp)) < Math.abs(angDiff(t.a, perp + Math.PI)) ? perp : perp + Math.PI;
          } else if (target) {
            const see = clearShot(w, t.x, t.y, target.x, target.y, rects);
            if (!see || best > sk.range) {
              if (!br.goal || Math.hypot(br.goal[0] - t.x, br.goal[1] - t.y) < 40 || br.stuck > 0.6 || Math.random() < 0.05) {
                br.stuck = 0;
                br.goal = see ? [target.x, target.y] : [60 + Math.random() * (W - 120), 60 + Math.random() * (H - 120)];
              }
              br.heading = Math.atan2(br.goal[1] - t.y, br.goal[0] - t.x);
            } else br.heading = null;
          }
        }
      }
      // Drive when facing the way it wants to go (it can only drive straight ahead, like everyone else).
      if (t.course) {
        if (t.course.kind === 'patrol') {
          const span = t.course.to - t.course.from;
          t.y = t.course.from + (Math.sin(w.t * t.course.speed / span * 2 + t.course.phase) + 1) / 2 * span;
        }
      } else if (t.driving) {
        br.drive -= dt;
        const moved = Math.hypot(t.x - br.lastX, t.y - br.lastY);
        if (moved < DRIVE * dt * 0.3) br.stuck += dt;
        if (br.drive <= 0 || br.stuck > 0.25 || !safeAhead(w, t, 40)) { t.driving = false; br.stuck = br.stuck > 0.25 ? 1 : 0; }
      } else if (br.heading != null && Math.abs(angDiff(t.a, br.heading)) < 0.22 && safeAhead(w, t, 60)) {
        t.driving = true; br.drive = 0.35 + Math.random() * 0.5;
      }
      br.lastX = t.x; br.lastY = t.y;
      // Fire when the spin lines up with a target it can see.
      if (!t.driving && target && t.cd <= 0 && br.keen && w.t > 1.2 && best < sk.range) {
        const lead = sk.lead * best / MISSILE;
        const tx = target.x + (target.driving ? Math.cos(target.a) * DRIVE * lead : 0);
        const ty = target.y + (target.driving ? Math.sin(target.a) * DRIVE * lead : 0);
        const want = Math.atan2(ty - t.y, tx - t.x) + br.err;
        if (Math.abs(angDiff(t.a, want)) < sk.tol * (60 / Math.max(60, best * 0.5)) + 0.04 && clearShot(w, t.x, t.y, target.x, target.y, rects)) fire(w, t);
      }
    }

    function step(w, dt) {
      w.t += dt;
      const rects = solids(w);
      w.tanks.forEach(function (t) {
        if (!t.alive || t.finished) return;
        t.cd -= dt;
        if (t.frozen > 0) { t.frozen -= dt; return; }
        if (t.human) controlHuman(w, t, dt); else controlBot(w, t, dt, rects);
        if (t.driving) {
          t.x += Math.cos(t.a) * DRIVE * dt;
          t.y += Math.sin(t.a) * DRIVE * dt;
          if (Math.random() < 0.3) w.parts.push({ x: t.x - Math.cos(t.a) * R, y: t.y - Math.sin(t.a) * R, vx: (Math.random() - 0.5) * 20, vy: (Math.random() - 0.5) * 20, t: 0, life: 0.4, color: 'rgba(255,255,255,0.35)', size: 3 });
        } else t.a += w.spin * (t.course ? 0.8 : 1) * dt;
      });
      // Tanks bump each other and the walls.
      const live = w.tanks.filter(function (t) { return t.alive && !t.finished; });
      for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
        const a = live[i], b = live[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
        if (d > 0 && d < R * 2) {
          const push = (R * 2 - d) / 2, ux = dx / d, uy = dy / d;
          const am = a.course ? 0 : b.course ? 2 : 1, bm = b.course ? 0 : a.course ? 2 : 1;
          a.x -= ux * push * am; a.y -= uy * push * am; b.x += ux * push * bm; b.y += uy * push * bm;
        }
      }
      live.forEach(function (t) {
        if (t.course) return;
        for (let k = 0; k < 2; k++) rects.forEach(function (r) { pushOut(t, r); });
        t.x = clamp(t.x, WALL + R, w.length - WALL - R); t.y = clamp(t.y, WALL + R, H - WALL - R);
        if (w.lava.some(function (r) { return inRect(t.x, t.y, r, -4); })) { hitTank(w, t, null); if (!t.alive) KG.sound('die'); }
      });
      // Missiles fly straight and blow up on the first thing they touch.
      w.missiles.forEach(function (m) {
        m.t += dt;
        for (let s = 0; s < 2 && !m.dead; s++) {
          m.x += m.vx * dt / 2; m.y += m.vy * dt / 2;
          if (rects.some(function (r) { return inRect(m.x, m.y, r, 2); })) { m.dead = true; boom(w, m.x, m.y, '#ffcf5a', 8); KG.sound('hit'); break; }
          w.tanks.forEach(function (t) {
            if (m.dead || t === m.owner || !t.alive || t.finished || t.frozen > 0) return;
            if (w.kind === 'course' && !t.human && !m.owner.human) return;   // course bots don't shoot each other
            if (Math.hypot(t.x - m.x, t.y - m.y) < R + 4) { m.dead = true; hitTank(w, t, m.owner); }
          });
        }
        if (m.t > MISSILE_LIFE) m.dead = true;
      });
      for (let i = 0; i < w.missiles.length; i++) for (let j = i + 1; j < w.missiles.length; j++) {
        const a = w.missiles[i], b = w.missiles[j];
        if (!a.dead && !b.dead && a.owner !== b.owner && Math.hypot(a.x - b.x, a.y - b.y) < 9) { a.dead = b.dead = true; boom(w, a.x, a.y, '#fff', 10); KG.sound('hit'); }
      }
      w.missiles = w.missiles.filter(function (m) { return !m.dead; });
      w.parts.forEach(function (p) { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.94; p.vy *= 0.94; });
      w.parts = w.parts.filter(function (p) { return p.t < p.life; });

      if (w.kind === 'course') {
        const humans = w.tanks.filter(function (t) { return t.human; });
        humans.forEach(function (t) { if (t.alive && !t.finished && t.x > w.finish) { t.finished = true; t.time = w.t; KG.sound('win'); } });
        // The camera follows the leader; in 2 players, falling off the back of the screen is out.
        const lead = humans.filter(function (t) { return t.alive; }).reduce(function (m, t) { return t.x > m ? t.x : m; }, 0);
        const want = clamp(lead - 400, 0, w.length - W);
        w.camX += (want - w.camX) * Math.min(1, dt * 4);
        if (twoPlayers()) humans.forEach(function (t) {
          if (t.alive && !t.finished && t.x + R < w.camX) { t.alive = false; t.offscreen = true; boom(w, w.camX + 10, t.y, t.color, 20); KG.sound('die'); }
        });
      }
    }

    // Who won this round, or null while it's still on.
    function verdict(w) {
      const humans = w.tanks.filter(function (t) { return t.human; });
      const aliveH = humans.filter(function (t) { return t.alive; });
      if (w.kind === 'battle') {
        if (humans.length === 1) {
          if (!aliveH.length) return { lost: true };
          if (!w.tanks.some(function (t) { return !t.human && t.alive; })) return { winner: humans[0] };
          return null;
        }
        if (aliveH.length === 0) return { draw: true };
        if (aliveH.length === 1) return { winner: aliveH[0] };
        return null;
      }
      const done = humans.filter(function (t) { return t.finished; });
      if (done.length) return { winner: done[0] };
      if (humans.length === 1) return aliveH.length ? null : { lost: true };
      if (aliveH.length === 1) return { winner: aliveH[0], byScreen: true };
      if (!aliveH.length) return { draw: true };
      return null;
    }

    // ----- Flow -----

    function go() {
      world = newRound();
      count = 3;
      mode = 'count';
      stage.hide();
      const two = twoPlayers();
      stage.hint.textContent = (two
        ? (net ? 'Your button: F, K, Space or click · ' + session.p2.name + ' uses F, K, Space or a click on their laptop · '
          : session.p1.name + ': F, Space or click · ' + session.p2.name + ': K or Enter · ')
        : 'Button: Space, F, K or click · ') + 'Tap = fire · Hold = drive · Esc: menu';
      KG.sound('tick');
    }
    function startMatch() { wins = [0, 0]; remember(); go(); }

    function choose(list, key, after) {
      const row = h('div', { class: 'row' });
      (function paint() {
        row.replaceChildren.apply(row, list.map(function (o) {
          return h('button', { class: 'btn' + (prefs[key] === o[0] ? ' picked' : ''), onclick: function () { prefs[key] = o[0]; remember(); paint(); if (after) after(); } }, o[1]);
        }));
      })();
      return row;
    }

    function bestTime(person, i) {
      const s = store.data.stats[person.id];
      const v = s && s.games.tanks && s.games.tanks.best['course' + i];
      return v ? KG.fmtTime(v) : null;
    }

    function lobby() {
      mode = 'lobby';
      world = null;
      stage.hint.textContent = '';
      if (!session.p2 && prefs.players === 2) prefs.players = 1;
      const where = h('div'), extra = h('div');
      function paintWhere() {
        if (prefs.mode === 'battle') {
          where.replaceChildren(h('h3', null, 'Arena'), choose(ARENAS.map(function (a, i) { return [i, a.name]; }), 'arena'));
          const slider = h('input', { type: 'range', min: '0', max: '7', value: String(prefs.bots), oninput: function () { prefs.bots = Number(slider.value); remember(); paintBots(); } });
          const label = h('strong');
          function paintBots() {
            const max = 8 - (twoPlayers() ? 2 : 1), n = Math.max(twoPlayers() ? 0 : 1, Math.min(prefs.bots, max));
            label.textContent = n + (n === 1 ? ' bot' : ' bots') + (n !== prefs.bots ? ' (most that fit)' : '');
          }
          paintBots();
          extra.replaceChildren(h('h3', null, 'Bots'), label, slider,
            h('div', null, twoPlayers() && [h('h3', null, 'Rounds'), choose([[1, 'One round'], [3, 'Best of 3'], [5, 'Best of 5']], 'rounds')]));
        } else {
          where.replaceChildren(h('h3', null, 'Course'), choose(COURSES.map(function (c, i) {
            const t = bestTime(me, i);
            return [i, (i + 1) + '. ' + c.name + (t ? ' (' + t + ')' : '')];
          }), 'course'));
          extra.replaceChildren(h('p', { class: 'muted' }, twoPlayers()
            ? 'Race to the finish. A hit from a bot (or your rival) freezes you for 2 seconds. Fall off the back of the screen and you lose.'
            : 'Get to the finish flag. Bot tanks guard the way: one hit and you are out. Shoot them first!'));
        }
      }
      paintWhere();
      const panel = KG.panel('Spin Tanks',
        h('p', { class: 'muted' }, 'Your tank never stops spinning. Tap the button to fire the way it’s facing. Hold it to drive that way.'),
        h('div', { class: 'lobby-cols' },
          h('div', null,
            h('h3', null, 'Players'), choose(session.p2 ? [[1, '1 player'], [2, '2 players']] : [[1, '1 player']], 'players', paintWhere),
            h('h3', null, 'Mode'), choose([['battle', 'Battle'], ['course', 'Obstacle course']], 'mode', paintWhere),
            where),
          h('div', null,
            extra,
            h('h3', null, 'How good the bots are'), choose(Object.keys(SKILLS).map(function (k) { return [k, SKILLS[k].name]; }), 'skill'),
            h('h3', null, 'Spin speed'), choose(Object.keys(SPINS).map(function (k) { return [k, SPINS[k].name]; }), 'spin'))),
        net ? h('p', null, net.connected ? session.p2.name + ' can play from their laptop: pick 2 players.' : 'Waiting for ' + net.mate + ' to connect…') : null,
        !session.p2 ? h('p', { class: 'muted' }, 'Pick a second player on the home screen to unlock 2 players.') : null,
        h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: startMatch }, 'Start')));
      panel.classList.add('lobby');
      stage.show(panel);
    }
    if (net) net.onstatus = function () { if (mode === 'lobby') { if (net.connected && session.p2) prefs.players = 2; lobby(); } };
    if (net && net.connected && session.p2) prefs.players = 2;

    function showPause() {
      stage.show(KG.panel('Paused',
        h('button', { class: 'btn primary', onclick: function () { stage.hide(); } }, 'Keep playing'),
        h('button', { class: 'btn', onclick: startMatch }, 'Restart'),
        h('button', { class: 'btn', onclick: lobby }, 'Back to the lobby')));
    }

    function endRound(v) {
      mode = 'done';
      const w = world, two = twoPlayers();
      const humanTanks = w.tanks.filter(function (t) { return t.human; });
      let title, lines = [], next = null;
      if (w.kind === 'battle' && two) {
        if (v.winner) wins[v.winner.slot]++;
        const need = Math.ceil(prefs.rounds / 2), champ = wins[0] >= need ? 0 : wins[1] >= need ? 1 : -1;
        lines.push(people[0].name + ' ' + wins[0] + ' – ' + wins[1] + ' ' + people[1].name);
        if (champ < 0) {
          title = v.winner ? v.winner.name + ' wins the round!' : 'Nobody made it!';
          next = h('button', { class: 'btn primary', onclick: go }, 'Next round');
        } else {
          title = people[champ].name + ' wins the match!';
          const points = {}; points[people[champ].id] = 3;
          store.recordResult({ game: 'tanks', players: people.map(function (p) { return p.id; }), winner: people[champ].id, points: points, note: 'Battle, ' + ARENAS[prefs.arena].name + ' ' + wins[0] + '–' + wins[1] });
          lines.push('+3 rivalry points');
        }
        KG.sound('win');
      } else if (w.kind === 'battle') {
        const t = humanTanks[0];
        title = v.winner ? 'You beat all the bots!' : 'Game over';
        lines.push(t.kills + (t.kills === 1 ? ' bot' : ' bots') + ' knocked out in ' + ARENAS[prefs.arena].name);
        const points = {}; points[people[0].id] = v.winner ? 1 : 0;
        store.recordResult({ game: 'tanks', players: [people[0].id], winner: v.winner ? people[0].id : null, points: points, note: 'Battle vs ' + (w.tanks.length - 1) + ' bots: ' + (v.winner ? 'won' : t.kills + ' KOs') });
        if (v.winner) lines.push('+1 rivalry point');
        KG.sound(v.winner ? 'win' : 'lose');
      } else if (two) {
        title = v.winner ? v.winner.name + ' wins!' : 'Nobody made it!';
        if (v.winner) lines.push(v.byScreen ? (humanTanks[1 - v.winner.slot].name + ' fell off the screen.') : 'First to the finish in ' + KG.fmtTime(v.winner.time) + '.');
        const points = {}; if (v.winner) points[people[v.winner.slot].id] = 3;
        store.recordResult({ game: 'tanks', players: people.map(function (p) { return p.id; }), winner: v.winner ? people[v.winner.slot].id : null, points: points, note: 'Course: ' + COURSES[prefs.course].name });
        if (v.winner) lines.push('+3 rivalry points');
        KG.sound('win');
      } else {
        const t = humanTanks[0];
        if (v.winner) {
          const record = store.setBest(people[0].id, 'tanks', 'course' + prefs.course, Math.round(t.time * 10) / 10, true);
          title = record ? 'New best time!' : 'Finished!';
          lines.push(COURSES[prefs.course].name + ' in ' + KG.fmtTime(t.time));
          const points = {}; points[people[0].id] = record ? 1 : 0;
          store.recordResult({ game: 'tanks', players: [people[0].id], winner: people[0].id, points: points, note: 'Course ' + COURSES[prefs.course].name + ' ' + KG.fmtTime(t.time) });
          if (record) lines.push('+1 rivalry point');
          if (prefs.course < COURSES.length - 1) next = h('button', { class: 'btn primary', onclick: function () { prefs.course++; remember(); go(); } }, 'Next course: ' + COURSES[prefs.course + 1].name);
          KG.sound('win');
        } else {
          title = 'Game over';
          lines.push('A bot tank got you in ' + COURSES[prefs.course].name + '.');
          KG.sound('lose');
        }
      }
      stage.show(KG.panel(title,
        h('p', { class: 'big-medal' }, lines.join(' · ')),
        next,
        h('button', { class: 'btn' + (next ? '' : ' primary'), onclick: startMatch }, next && w.kind === 'battle' ? 'Start over' : 'Play again'),
        h('button', { class: 'btn', onclick: lobby }, 'Back to the lobby')));
    }

    function update(dt) {
      if (mode === 'count') {
        const before = Math.ceil(count);
        count -= dt / 0.6;
        if (count <= 0) { mode = 'play'; KG.sound('go'); }
        else if (Math.ceil(count) !== before) KG.sound('tick');
        clearTaps();
        return;
      }
      if (mode === 'play' || mode === 'over') {
        if (stage.open) { if (input.keyHit('Escape')) stage.hide(); clearTaps(); return; }
        if (input.keyHit('Escape')) { showPause(); clearTaps(); return; }
        step(world, dt);
        if (mode === 'play') {
          const v = verdict(world);
          if (v) { mode = 'over'; overT = 0; world.verdict = v; }
        } else if ((overT += dt) > 1.3) endRound(world.verdict);
      }
      clearTaps();
    }

    // ----- Drawing -----

    function drawTank(t) {
      ctx.save();
      ctx.translate(t.x, t.y);
      // Which way it's facing: a faint line, so the spin is easy to read.
      if (t.alive && !t.finished) {
        ctx.strokeStyle = t.human ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.12)';
        ctx.setLineDash([4, 6]); ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(Math.cos(t.a) * (R + 14), Math.sin(t.a) * (R + 14)); ctx.lineTo(Math.cos(t.a) * (R + 70), Math.sin(t.a) * (R + 70)); ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.rotate(t.a);
      ctx.fillStyle = '#1b1d24';
      ctx.fillRect(-R, -R, R * 2, 7); ctx.fillRect(-R, R - 7, R * 2, 7);
      ctx.fillStyle = '#3a3d48';
      for (let i = -R + 2; i < R; i += 6) { ctx.fillRect(i, -R + 1, 3, 5); ctx.fillRect(i, R - 6, 3, 5); }
      ctx.fillStyle = t.color;
      ctx.beginPath(); ctx.roundRect(-R + 2, -R + 6, R * 2 - 4, R * 2 - 12, 4); ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(-R + 2, 2, R * 2 - 4, R - 8);
      ctx.fillStyle = '#20232c';
      ctx.fillRect(4, -3, R + 9, 6);
      ctx.fillStyle = t.color;
      ctx.beginPath(); ctx.arc(0, 0, 7, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.4)'; ctx.lineWidth = 2; ctx.stroke();
      ctx.restore();
      if (t.frozen > 0) {
        ctx.fillStyle = 'rgba(170,225,255,0.55)';
        ctx.beginPath(); ctx.arc(t.x, t.y, R + 6, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#e8f8ff'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(t.x, t.y, R + 9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (t.frozen / FREEZE)); ctx.stroke();
      }
      if (t.human) {
        ctx.font = '800 13px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.6)';
        ctx.strokeText(t.name, t.x, t.y - R - 12);
        ctx.fillStyle = t.color; ctx.fillText(t.name, t.x, t.y - R - 12);
      }
    }

    function drawWorld(w) {
      const th = w.theme;
      ctx.fillStyle = th.floor;
      ctx.fillRect(0, 0, W, H);
      ctx.save();
      ctx.translate(-Math.round(w.camX), 0);
      ctx.strokeStyle = th.grid; ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = Math.floor(w.camX / 40) * 40; x < w.camX + W + 40; x += 40) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
      for (let y = 0; y < H; y += 40) { ctx.moveTo(w.camX, y); ctx.lineTo(w.camX + W, y); }
      ctx.stroke();
      w.lava.forEach(function (r) {
        ctx.fillStyle = '#e2461f'; ctx.fillRect(r[0], r[1], r[2], r[3]);
        ctx.fillStyle = '#ff8a2a';
        for (let i = 0; i < 5; i++) {
          const bx = r[0] + ((i * 37 + w.t * 20) % r[2]), by = r[1] + ((i * 53 + Math.sin(w.t * 2 + i) * 10 + r[3]) % r[3]);
          ctx.beginPath(); ctx.arc(bx, by, 6 + Math.sin(w.t * 3 + i) * 2, 0, Math.PI * 2); ctx.fill();
        }
        ctx.strokeStyle = '#7a1d0c'; ctx.lineWidth = 3; ctx.strokeRect(r[0], r[1], r[2], r[3]);
      });
      if (w.kind === 'course') {
        for (let y = WALL; y < H - WALL; y += 20) {
          ctx.fillStyle = ((y / 20) | 0) % 2 ? '#fff' : '#111';
          ctx.fillRect(w.finish, y, 10, 20);
          ctx.fillStyle = ((y / 20) | 0) % 2 ? '#111' : '#fff';
          ctx.fillRect(w.finish + 10, y, 10, 20);
        }
      }
      solids(w).forEach(function (r) {
        if (r[0] > w.camX + W || r[0] + r[2] < w.camX) return;
        ctx.fillStyle = th.wall; ctx.fillRect(r[0], r[1], r[2], r[3]);
        ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(r[0], r[1], r[2], Math.min(4, r[3]));
        ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(r[0], r[1] + r[3] - Math.min(4, r[3]), r[2], Math.min(4, r[3]));
      });
      w.movers.forEach(function (m) {
        const off = (Math.sin(w.t * m.speed + m.phase) + 1) / 2 * m.range;
        ctx.fillStyle = '#ffd23a';
        for (let i = 0; i < m.h; i += 14) ctx.fillRect(m.x, m.y + off + i, m.w, 7);
      });
      w.tanks.forEach(function (t) { if (t.alive && !t.finished) drawTank(t); });
      w.missiles.forEach(function (m) {
        const a = Math.atan2(m.vy, m.vx);
        ctx.save(); ctx.translate(m.x, m.y); ctx.rotate(a);
        ctx.fillStyle = 'rgba(255,200,80,0.5)'; ctx.fillRect(-16, -2, 12, 4);
        ctx.fillStyle = m.owner.color; ctx.fillRect(-6, -3, 12, 6);
        ctx.fillStyle = '#fff'; ctx.fillRect(4, -2, 4, 4);
        ctx.restore();
      });
      w.parts.forEach(function (p) {
        ctx.globalAlpha = 1 - p.t / p.life;
        ctx.fillStyle = p.color; ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      });
      ctx.globalAlpha = 1;
      ctx.restore();
    }

    function label(str, x, y, size, color, align) {
      ctx.font = '800 ' + size + 'px system-ui, sans-serif'; ctx.textAlign = align || 'left'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.strokeText(str, x, y);
      ctx.fillStyle = color || '#fff'; ctx.fillText(str, x, y);
    }

    function drawHud(w) {
      if (w.kind === 'battle') {
        const bots = w.tanks.filter(function (t) { return !t.human && t.alive; }).length;
        const top = ARENAS[prefs.arena].name + (w.tanks.some(function (t) { return !t.human; }) ? ' · Bots left: ' + bots : '') +
          (twoPlayers() ? ' · ' + people[0].name + ' ' + wins[0] + ' – ' + wins[1] + ' ' + people[1].name : '');
        label(top, W / 2, 8, 13, '#fff', 'center');
      } else {
        const pad = 260, bw = W - pad * 2;
        ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(pad, 26, bw, 10);
        w.tanks.forEach(function (t) {
          if (!t.human) return;
          ctx.fillStyle = t.color;
          const px = pad + clamp(t.x / w.finish, 0, 1) * bw;
          ctx.beginPath(); ctx.arc(px, 31, 8, 0, Math.PI * 2); ctx.fill();
        });
        label('🏁', pad + bw + 8, 31, 16);
        label(COURSES[prefs.course].name, 26, 31, 16);
        label(KG.fmtTime(w.t), W - 26, 31, 18, '#fff', 'right');
      }
      if (mode === 'over' && w.verdict) {
        const v = w.verdict;
        label(v.lost ? 'Boom! You’re out' : v.winner ? (w.kind === 'course' && !twoPlayers() ? 'Finish!' : v.winner.name + '!') : 'Nobody left!', W / 2, H / 2, 46, '#ffe14d', 'center');
      }
    }

    function draw() {
      if (!world) {
        ctx.fillStyle = '#20262f'; ctx.fillRect(0, 0, W, H);
        label('Spin Tanks', W / 2, H / 2, 64, '#3b4656', 'center');
        return;
      }
      drawWorld(world);
      drawHud(world);
      if (mode === 'count') label(String(Math.ceil(count)), W / 2, H / 2, 120, '#ffe14d', 'center');
    }

    // For checking the game by hand in the browser console: KG.tanks.live.run(seconds).
    KG.tanks.live = { world: function () { return world; }, run: function (sec) { for (let i = 0; i < sec * 60; i++) { update(1 / 60); input.endStep(); } draw(); return world && world.verdict; } };
    input.enable(true);
    const stopLoop = KG.loop(update, draw);
    lobby();
    return function () {
      stopLoop();
      input.enable(false);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('mouseup', onUp);
      if (net) net.onstatus = null;
    };
  }

  KG.game('tanks').start = start;
  KG.tanks = { ARENAS: ARENAS, COURSES: COURSES, buildCourse: buildCourse, segHits: segHits };
})();
