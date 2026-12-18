// Storm Drop: a top-down battle royale for one player against computer bots.
// Three modes:
//   Last one standing: jump out of the flying bus, loot chests and outlast
//     everyone while the storm closes in.
//   Respawn rumble: everyone comes back after being eliminated; most
//     eliminations when the clock runs out wins.
//   Capture the flag: Blue team (you and bots) against Red team (bots). Grab
//     the other team's flag and carry it to your base; most captures wins.
(function () {
  'use strict';

  const KG = window.KG;
  const W = 960, H = 540, MAP = 3600, R = 16, SPEED = 190, CELL = 160;
  const MELEE = { name: 'Pickaxe', dmg: 20, rate: 0.45, reach: 50 };
  const BUS_SPEED = 320, GLIDE = 4.5, GLIDE_SPEED = 380;
  const RUMBLE = { time: 240, respawn: 3, protect: 2.5, refill: 40, arena: 1500 };
  // base is how far each flag sits from the middle; a dropped flag goes home after returnAfter seconds.
  const CTF = { time: 180, base: 1100, returnAfter: 20 };
  const TEAMS = {
    blue: { name: 'Blue', color: '#4da3ff', bots: ['#5b8cff', '#4fc3f7', '#7986cb', '#64b5f6', '#3f7fd9'] },
    red: { name: 'Red', color: '#ff5d5d', bots: ['#ff6b6b', '#ef5350', '#ff8a65', '#e57373', '#d84343'] }
  };

  const RARITY = [
    { name: 'Common', color: '#b9bfd6', mult: 1, weight: 40 },
    { name: 'Uncommon', color: '#4cd97b', mult: 1.08, weight: 30 },
    { name: 'Rare', color: '#4da3ff', mult: 1.16, weight: 18 },
    { name: 'Epic', color: '#b26bff', mult: 1.25, weight: 9 },
    { name: 'Legendary', color: '#ffb020', mult: 1.35, weight: 3 }
  ];
  // rate is seconds between shots; range is how far a bullet flies; keep is
  // the distance bots like to fight from.
  const GUNS = {
    pistol: { name: 'Pistol', dmg: 17, rate: 0.28, mag: 12, reload: 1.1, spread: 0.07, speed: 950, range: 560, keep: 280 },
    smg: { name: 'SMG', dmg: 10, rate: 0.09, mag: 30, reload: 1.6, spread: 0.16, speed: 950, range: 460, keep: 220 },
    shotgun: { name: 'Shotgun', dmg: 10, rate: 0.9, mag: 5, reload: 2, spread: 0.32, speed: 900, range: 300, pellets: 7, keep: 120 },
    rifle: { name: 'Rifle', dmg: 19, rate: 0.16, mag: 25, reload: 1.8, spread: 0.06, speed: 1100, range: 720, keep: 340 },
    sniper: { name: 'Sniper', dmg: 80, rate: 1.5, mag: 1, reload: 2.2, spread: 0.01, speed: 1600, range: 1100, keep: 500 }
  };
  const ITEMS = {
    bomb: { name: 'Bomb', max: 6 },
    bandage: { name: 'Bandage', max: 5, use: 2, heal: 20, cap: 75 },
    medkit: { name: 'Med kit', max: 2, use: 4, heal: 100, cap: 100 },
    shield: { name: 'Shield potion', max: 3, use: 3, shield: 50 }
  };
  const BOMB = { reach: 340, flight: 0.55, fuse: 1, radius: 110 };
  // Each phase: calm time, shrinking time, the radius it shrinks to, damage per second outside.
  const STORM_START = 2600;
  const STORM = [
    { wait: 50, shrink: 30, r: 1600, dps: 2 },
    { wait: 35, shrink: 25, r: 1000, dps: 3 },
    { wait: 30, shrink: 20, r: 580, dps: 5 },
    { wait: 25, shrink: 18, r: 300, dps: 8 },
    { wait: 15, shrink: 15, r: 120, dps: 12 },
    { wait: 10, shrink: 15, r: 0, dps: 20 }
  ];
  const LEVELS = {
    easy: { aim: 0.32, react: 0.55, trigger: 0.55, sight: 420 },
    medium: { aim: 0.18, react: 0.35, trigger: 0.8, sight: 520 },
    hard: { aim: 0.09, react: 0.22, trigger: 0.95, sight: 600 }
  };
  const BOT_NAMES = ['Ace', 'Bolt', 'Cosmo', 'Dash', 'Echo', 'Fizz', 'Gadget', 'Havoc', 'Iggy', 'Jinx', 'Kip', 'Loki',
    'Mango', 'Nova', 'Ollie', 'Pixel', 'Quill', 'Rex', 'Sprout', 'Turbo', 'Uno', 'Vex', 'Waffles', 'Zippy'];
  const BOT_COLORS = ['#e57373', '#f0a35e', '#e6d36a', '#81c784', '#4fc3c7', '#7986cb', '#ba68c8', '#f06292', '#a1887f', '#90a4ae'];

  function rand(a, b) { return a + Math.random() * (b - a); }
  function pick(list) { return list[Math.floor(Math.random() * list.length)]; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
  function onGround(c) { return c.alive && c.state === 'ground'; }

  function rollRarity(bonus) {
    let roll = Math.random() * 100, i = 0;
    while (i < RARITY.length - 1 && roll >= RARITY[i].weight) { roll -= RARITY[i].weight; i++; }
    return Math.min(RARITY.length - 1, i + (bonus && Math.random() < 0.5 ? 1 : 0));
  }
  function randomGun(bonus) {
    const gun = pick(['pistol', 'pistol', 'smg', 'smg', 'shotgun', 'shotgun', 'rifle', 'rifle', 'sniper']);
    const rarity = gun === 'sniper' ? Math.max(2, rollRarity(bonus)) : rollRarity(bonus);
    return { kind: 'gun', gun: gun, rarity: rarity, mag: GUNS[gun].mag };
  }
  function randomItem() {
    const r = Math.random();
    if (r < 0.3) return { kind: 'item', item: 'bomb', count: 2 };
    if (r < 0.65) return { kind: 'item', item: 'bandage', count: 3 };
    if (r < 0.9) return { kind: 'item', item: 'shield', count: 1 };
    return { kind: 'item', item: 'medkit', count: 1 };
  }
  function starterPistol() {
    return { kind: 'gun', gun: 'pistol', rarity: 0, mag: GUNS.pistol.mag };
  }
  function itemName(it) {
    return it.kind === 'gun' ? RARITY[it.rarity].name + ' ' + GUNS[it.gun].name
      : ITEMS[it.item].name + (it.count > 1 ? ' ×' + it.count : '');
  }
  function gunPower(it) {
    const g = GUNS[it.gun];
    return g.dmg * (g.pellets || 1) / g.rate * RARITY[it.rarity].mult;
  }

  // ---------- The island: obstacles, buildings, chests, loot ----------

  function Island() {
    this.obstacles = [];   // { kind: 'tree' | 'rock', x, y, r } or { kind: 'wall', x, y, w, h }
    this.floors = [];
    this.chests = [];
    this.loot = [];
    this.grid = {};
    this.stamp = 0;

    for (let tries = 0; this.floors.length < 14 && tries < 800; tries++) {
      const w = Math.round(rand(220, 320)), h = Math.round(rand(170, 250));
      const box = { x: Math.round(rand(100, MAP - 100 - w)), y: Math.round(rand(100, MAP - 100 - h)), w: w, h: h };
      if (this.floors.some(function (f) {
        return box.x < f.x + f.w + 160 && box.x + box.w + 160 > f.x && box.y < f.y + f.h + 160 && box.y + box.h + 160 > f.y;
      })) continue;
      this.floors.push(box);
      this.addBuilding(box);
      this.chests.push({ x: box.x + w / 2, y: box.y + h / 2, open: false });
      if (Math.random() < 0.5) this.chests.push({ x: box.x + 50, y: box.y + 50, open: false });
    }
    this.scatter('tree', 240, 20, 32);
    this.scatter('rock', 70, 15, 25);
    for (let i = 0; i < 26; i++) {
      const at = this.freeSpot(40);
      this.chests.push({ x: at.x, y: at.y, open: false });
    }
    for (let i = 0; i < 60; i++) {
      const at = this.freeSpot(24);
      this.loot.push({ x: at.x, y: at.y, item: Math.random() < 0.6 ? randomGun(false) : randomItem() });
    }
    // A grid of spots a player fits on, for the bots' route finding.
    this.walk = new Uint8Array(NAV * NAV);
    for (let y = 0; y < NAV; y++) for (let x = 0; x < NAV; x++) this.walk[y * NAV + x] = this.near((x + 0.5) * NAV_CELL, (y + 0.5) * NAV_CELL, R + 1) ? 0 : 1;
  }

  // Route from a to b around trees, rocks and walls (A*), as a list of points.
  const NAV_CELL = 24, NAV = MAP / NAV_CELL;
  const navCost = new Float32Array(NAV * NAV), navFrom = new Int32Array(NAV * NAV), navSeen = new Uint32Array(NAV * NAV), navShut = new Uint32Array(NAV * NAV);
  let navRun = 0;

  Island.prototype.cellNear = function (x, y) {
    const cx = clamp(Math.floor(x / NAV_CELL), 0, NAV - 1), cy = clamp(Math.floor(y / NAV_CELL), 0, NAV - 1);
    for (let d = 0; d < 8; d++) {
      for (let yy = cy - d; yy <= cy + d; yy++) for (let xx = cx - d; xx <= cx + d; xx++) {
        if (xx >= 0 && yy >= 0 && xx < NAV && yy < NAV && this.walk[yy * NAV + xx]) return yy * NAV + xx;
      }
    }
    return -1;
  };

  Island.prototype.route = function (a, b) {
    const s = this.cellNear(a.x, a.y), goal = this.cellNear(b.x, b.y);
    if (s < 0 || goal < 0) return null;
    const gx = goal % NAV, gy = Math.floor(goal / NAV), walk = this.walk;
    const free = function (x, y) { return x >= 0 && y >= 0 && x < NAV && y < NAV && walk[y * NAV + x] === 1; };
    navRun++;
    const heap = [], keys = [];
    function push(i, k) {
      let p = heap.length;
      heap.push(i); keys.push(k);
      while (p) { const up = (p - 1) >> 1; if (keys[up] <= k) break; heap[p] = heap[up]; keys[p] = keys[up]; p = up; }
      heap[p] = i; keys[p] = k;
    }
    function pop() {
      const top = heap[0], i = heap.pop(), k = keys.pop(), n = heap.length;
      if (n) {
        let p = 0;
        for (;;) {
          let c = p * 2 + 1;
          if (c >= n) break;
          if (c + 1 < n && keys[c + 1] < keys[c]) c++;
          if (keys[c] >= k) break;
          heap[p] = heap[c]; keys[p] = keys[c]; p = c;
        }
        heap[p] = i; keys[p] = k;
      }
      return top;
    }
    navCost[s] = 0; navSeen[s] = navRun; navFrom[s] = -1;
    push(s, 0);
    while (heap.length) {
      const i = pop();
      if (i === goal) {
        const path = [{ x: b.x, y: b.y }];
        for (let j = navFrom[goal]; j >= 0 && j !== s; j = navFrom[j]) path.push({ x: (j % NAV + 0.5) * NAV_CELL, y: (Math.floor(j / NAV) + 0.5) * NAV_CELL });
        return path.reverse();
      }
      if (navShut[i] === navRun) continue;
      navShut[i] = navRun;
      const x = i % NAV, y = (i - x) / NAV;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if ((!dx && !dy) || !free(x + dx, y + dy) || (dx && dy && (!free(x + dx, y) || !free(x, y + dy)))) continue;
          const j = (y + dy) * NAV + x + dx, g = navCost[i] + (dx && dy ? 1.414 : 1);
          if (navSeen[j] === navRun && navCost[j] <= g) continue;
          navSeen[j] = navRun; navCost[j] = g; navFrom[j] = i;
          const ax = Math.abs(x + dx - gx), ay = Math.abs(y + dy - gy);
          push(j, g + (Math.max(ax, ay) + 0.414 * Math.min(ax, ay)) * 1.15);
        }
      }
    }
    return null;
  };

  // True when a player could walk straight from a to b.
  Island.prototype.walkLine = function (a, b) {
    const d = Math.hypot(b.x - a.x, b.y - a.y), steps = Math.ceil(d / 12);
    for (let i = 1; i <= steps; i++) if (this.near(a.x + (b.x - a.x) * i / steps, a.y + (b.y - a.y) * i / steps, R)) return false;
    return true;
  };

  Island.prototype.add = function (o) {
    this.obstacles.push(o);
    const box = o.kind === 'wall' ? o : { x: o.x - o.r, y: o.y - o.r, w: o.r * 2, h: o.r * 2 };
    for (let cy = Math.floor(box.y / CELL); cy <= Math.floor((box.y + box.h) / CELL); cy++) {
      for (let cx = Math.floor(box.x / CELL); cx <= Math.floor((box.x + box.w) / CELL); cx++) {
        const key = cx + ',' + cy;
        (this.grid[key] || (this.grid[key] = [])).push(o);
      }
    }
  };

  // Four walls, with a doorway in two of them.
  Island.prototype.addBuilding = function (b) {
    const T = 14, GAP = 64, doors = ['top', 'bottom', 'left', 'right'].sort(function () { return Math.random() - 0.5; }).slice(0, 2);
    const self = this;
    function side(name, x, y, len, across) {
      if (doors.indexOf(name) < 0) {
        self.add(across ? { kind: 'wall', x: x, y: y, w: len, h: T } : { kind: 'wall', x: x, y: y, w: T, h: len });
        return;
      }
      const part = (len - GAP) / 2;
      if (across) {
        self.add({ kind: 'wall', x: x, y: y, w: part, h: T });
        self.add({ kind: 'wall', x: x + part + GAP, y: y, w: part, h: T });
      } else {
        self.add({ kind: 'wall', x: x, y: y, w: T, h: part });
        self.add({ kind: 'wall', x: x, y: y + part + GAP, w: T, h: part });
      }
    }
    side('top', b.x, b.y, b.w, true);
    side('bottom', b.x, b.y + b.h - T, b.w, true);
    side('left', b.x, b.y, b.h, false);
    side('right', b.x + b.w - T, b.y, b.h, false);
  };

  Island.prototype.scatter = function (kind, count, rMin, rMax) {
    for (let i = 0, tries = 0; i < count && tries < count * 30; tries++) {
      const r = rand(rMin, rMax), x = rand(40, MAP - 40), y = rand(40, MAP - 40);
      const nearHouse = this.floors.some(function (f) { return x > f.x - r - 50 && x < f.x + f.w + r + 50 && y > f.y - r - 50 && y < f.y + f.h + r + 50; });
      if (nearHouse || this.near(x, y, r + 30)) continue;
      this.add({ kind: kind, x: x, y: y, r: r });
      i++;
    }
  };

  // Obstacles whose cells touch a box, each listed once.
  Island.prototype.around = function (x0, y0, x1, y1) {
    const out = [], stamp = ++this.stamp;
    for (let cy = Math.floor(y0 / CELL); cy <= Math.floor(y1 / CELL); cy++) {
      for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) {
        const list = this.grid[cx + ',' + cy];
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          if (list[i].stamp !== stamp) { list[i].stamp = stamp; out.push(list[i]); }
        }
      }
    }
    return out;
  };

  // True when something solid is within `gap` of the point.
  Island.prototype.near = function (x, y, gap) {
    return this.around(x - gap, y - gap, x + gap, y + gap).some(function (o) {
      if (o.kind === 'wall') {
        const nx = clamp(x, o.x, o.x + o.w), ny = clamp(y, o.y, o.y + o.h);
        return Math.hypot(x - nx, y - ny) < gap;
      }
      return Math.hypot(x - o.x, y - o.y) < o.r + gap;
    });
  };

  Island.prototype.solidAt = function (x, y) {
    if (x < 0 || y < 0 || x > MAP || y > MAP) return true;
    const list = this.grid[Math.floor(x / CELL) + ',' + Math.floor(y / CELL)];
    if (!list) return false;
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      if (o.kind === 'wall' ? x >= o.x && x <= o.x + o.w && y >= o.y && y <= o.y + o.h : Math.hypot(x - o.x, y - o.y) < o.r) return true;
    }
    return false;
  };

  Island.prototype.clearLine = function (x0, y0, x1, y1) {
    const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 10);
    for (let i = 1; i < steps; i++) {
      if (this.solidAt(x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps)) return false;
    }
    return true;
  };

  // A random open spot, optionally inside a circle.
  Island.prototype.freeSpot = function (gap, cx, cy, r) {
    for (let i = 0; i < 400; i++) {
      let x, y;
      if (r) {
        const a = rand(0, Math.PI * 2), d = Math.sqrt(Math.random()) * r;
        x = clamp(cx + Math.cos(a) * d, 60, MAP - 60);
        y = clamp(cy + Math.sin(a) * d, 60, MAP - 60);
      } else {
        x = rand(60, MAP - 60);
        y = rand(60, MAP - 60);
      }
      if (!this.near(x, y, gap)) return { x: x, y: y };
    }
    return { x: MAP / 2, y: MAP / 2 };
  };

  // The open spot closest to a point, for landing on a tree or roof.
  Island.prototype.nearestFree = function (x, y, gap) {
    const g = gap || R + 2;
    if (!this.near(x, y, g)) return { x: x, y: y };
    for (let r = 20; r < 600; r += 20) {
      for (let a = 0; a < 12; a++) {
        const px = clamp(x + Math.cos(a * Math.PI / 6) * r, 40, MAP - 40), py = clamp(y + Math.sin(a * Math.PI / 6) * r, 40, MAP - 40);
        if (!this.near(px, py, g + 2)) return { x: px, y: py };
      }
    }
    return this.freeSpot(30);
  };

  Island.prototype.pushOut = function (c) {
    for (let pass = 0; pass < 2; pass++) {
      const list = this.around(c.x - R, c.y - R, c.x + R, c.y + R);
      for (let i = 0; i < list.length; i++) {
        const o = list[i];
        if (o.kind === 'wall') {
          const nx = clamp(c.x, o.x, o.x + o.w), ny = clamp(c.y, o.y, o.y + o.h);
          const dx = c.x - nx, dy = c.y - ny, d = Math.hypot(dx, dy);
          if (d >= R) continue;
          if (d < 0.01) {
            // Centre is inside the wall: leave by the nearest edge.
            const out = [c.x - o.x, o.x + o.w - c.x, c.y - o.y, o.y + o.h - c.y];
            const m = Math.min.apply(null, out);
            if (m === out[0]) c.x = o.x - R; else if (m === out[1]) c.x = o.x + o.w + R;
            else if (m === out[2]) c.y = o.y - R; else c.y = o.y + o.h + R;
          } else {
            c.x += dx / d * (R - d);
            c.y += dy / d * (R - d);
          }
        } else {
          const dx = c.x - o.x, dy = c.y - o.y, d = Math.hypot(dx, dy) || 0.01, need = o.r + R;
          if (d < need) { c.x += dx / d * (need - d); c.y += dy / d * (need - d); }
        }
      }
    }
    c.x = clamp(c.x, R, MAP - R);
    c.y = clamp(c.y, R, MAP - R);
  };

  // ---------- The match: all rules, no drawing ----------

  function makeChar(id, name, color, human) {
    return {
      id: id, name: name, color: color, human: human, x: MAP / 2, y: MAP / 2, hp: 100, shield: 0, alive: true,
      state: 'ground',   // bus | glide | ground | out
      alt: 0, glideT: 0, respawnT: 0, protectT: 0, deaths: 0, beatenBy: '', team: null, captures: 0,
      inv: [null, null, null, null, null], slot: 0, aim: 0, face: { x: 1, y: 0 }, cool: 0, reloadT: 0, useT: 0,
      kills: 0, place: 0, swingT: 0, hurtT: 0,
      brain: human ? null : { t: 0, mx: 0, my: 0, px: 0, py: 0, moved: 0, stuckT: 0, unstick: 0, strafe: 1, jumpAt: rand(0.08, 0.9) }
    };
  }

  function blankInput() {
    return {
      mx: 0, my: 0, aimX: null, aimY: null, fire: false, fireHit: false, interact: false, slot: -1, cycle: 0, reload: false, jump: false,
      dropSlot: -1,     // inventory slot to throw on the ground
      swap: null        // [from, to] to move an item between slots
    };
  }

  // opts = { mode: 'solo' | 'rumble' | 'ctf', bots, level, name, color, mate }
  // mate = { name, color }: a second person playing from another laptop (js/net.js). In capture the flag
  // they are on your team; otherwise everyone is on their own.
  function Match(opts) {
    this.mode = opts.mode === 'rumble' || opts.mode === 'ctf' ? opts.mode : 'solo';
    this.island = new Island();
    this.cfg = LEVELS[opts.level] || LEVELS.medium;
    this.time = 0;
    this.bullets = [];
    this.bombs = [];
    this.blasts = [];
    this.floats = [];
    this.feed = [];
    this.puffs = [];
    this.events = [];
    this.over = false;
    this.winner = null;
    this.bus = null;

    this.human = makeChar('you', opts.name, opts.color, true);
    this.chars = [this.human];
    this.mate = opts.mate ? makeChar('mate', opts.mate.name, opts.mate.color, true) : null;
    if (this.mate) this.chars.push(this.mate);
    const people = this.chars.length;
    const names = BOT_NAMES.slice().sort(function () { return Math.random() - 0.5; });
    const blueBots = Math.floor((opts.bots + people) / 2) - people;   // you (and your mate) plus these make the Blue team
    for (let i = 0; i < opts.bots; i++) {
      const bot = makeChar('bot' + i, 'Bot ' + names[i % names.length], BOT_COLORS[i % BOT_COLORS.length], false);
      if (this.mode === 'ctf') {
        bot.team = i < blueBots ? 'blue' : 'red';
        const n = i < blueBots ? i + people : i - blueBots;   // position in its team; the people are Blue's first
        bot.color = TEAMS[bot.team].bots[n % 5];
        bot.brain.role = n % 5 < 3 ? 'attack' : 'defend';
      }
      this.chars.push(bot);
    }

    if (this.mode === 'ctf') {
      this.human.team = 'blue';
      if (this.mate) this.mate.team = 'blue';
      this.storm = { mode: 'still', x: MAP / 2, y: MAP / 2, r: RUMBLE.arena, dps: 6, next: null, t: 0 };
      this.clock = CTF.time;
      this.score = { blue: 0, red: 0 };
      this.flags = {};
      const self = this;
      ['blue', 'red'].forEach(function (team) {
        const base = self.island.nearestFree(MAP / 2 + (team === 'blue' ? -CTF.base : CTF.base), MAP / 2, 60);
        self.flags[team] = { team: team, base: base, x: base.x, y: base.y, carrier: null, home: true, dropT: 0 };
      });
      this.chars.forEach(function (c) { self.respawn(c); });
    } else if (this.mode === 'rumble') {
      // A fixed circle keeps the fight in the middle of the island.
      this.storm = { mode: 'still', x: MAP / 2, y: MAP / 2, r: RUMBLE.arena, dps: 6, next: null, t: 0 };
      this.clock = RUMBLE.time;
      const self = this;
      this.chars.forEach(function (c) { self.respawn(c); });
    } else {
      this.storm = { i: 0, mode: 'wait', t: STORM[0].wait, x: MAP / 2, y: MAP / 2, r: STORM_START, dps: 1, from: null, next: null };
      this.storm.next = this.nextCircle(MAP / 2, MAP / 2, STORM_START, STORM[0].r);
      this.bus = this.makeBus();
      const bus = this.bus;
      this.chars.forEach(function (c) { c.state = 'bus'; c.x = bus.x; c.y = bus.y; });
    }
  }

  // The bus flies straight across the island, passing near the middle.
  Match.prototype.makeBus = function () {
    const a = rand(0, Math.PI * 2), r = MAP * 0.62;
    const sx = MAP / 2 + Math.cos(a) * r, sy = MAP / 2 + Math.sin(a) * r;
    const ex = MAP / 2 - Math.cos(a) * r + rand(-400, 400), ey = MAP / 2 - Math.sin(a) * r + rand(-400, 400);
    return { sx: sx, sy: sy, ex: ex, ey: ey, x: sx, y: sy, k: 0, dur: Math.hypot(ex - sx, ey - sy) / BUS_SPEED, angle: Math.atan2(ey - sy, ex - sx), gone: false };
  };

  Match.prototype.nextCircle = function (x, y, r, nr) {
    const a = rand(0, Math.PI * 2), d = rand(0, Math.max(0, r - nr) * 0.8);
    return { x: clamp(x + Math.cos(a) * d, nr, MAP - nr), y: clamp(y + Math.sin(a) * d, nr, MAP - nr), r: nr };
  };

  Match.prototype.say = function (text) {
    this.feed.unshift({ text: text, t: 6 });
    this.feed.length = Math.min(this.feed.length, 5);
  };

  Match.prototype.emit = function (name, x, y) {
    this.events.push({ name: name, x: x, y: y });
  };

  Match.prototype.aliveCount = function () {
    return this.chars.filter(function (c) { return c.alive; }).length;
  };

  // Everyone sorted by eliminations, then fewest times eliminated.
  Match.prototype.standings = function () {
    return this.chars.slice().sort(function (a, b) { return b.kills - a.kills || a.deaths - b.deaths || (a.human ? -1 : b.human ? 1 : 0); });
  };

  Match.prototype.rankOf = function (c) {
    return 1 + this.chars.filter(function (o) { return o.kills > c.kills; }).length;
  };

  // ----- Bus and gliding -----

  Match.prototype.stepBus = function (dt, humanJump, mateJump) {
    const bus = this.bus;
    if (!bus || bus.gone) return;
    bus.k = Math.min(1, bus.k + dt / bus.dur);
    bus.x = bus.sx + (bus.ex - bus.sx) * bus.k;
    bus.y = bus.sy + (bus.ey - bus.sy) * bus.k;
    const over = bus.x > 80 && bus.y > 80 && bus.x < MAP - 80 && bus.y < MAP - 80;
    for (let i = 0; i < this.chars.length; i++) {
      const c = this.chars[i];
      if (c.state !== 'bus') continue;
      c.x = bus.x;
      c.y = bus.y;
      const wants = c.human ? (c === this.mate ? mateJump : humanJump) && over : bus.k >= c.brain.jumpAt && over;
      if (wants || bus.k >= 1) this.jump(c);
    }
    if (bus.k >= 1) bus.gone = true;
  };

  Match.prototype.jump = function (c) {
    c.state = 'glide';
    c.glideT = GLIDE;
    c.alt = 1;
    c.x = clamp(c.x, 60, MAP - 60);
    c.y = clamp(c.y, 60, MAP - 60);
    if (c.human) { this.emit('swap', c.x, c.y); return; }
    // Bots aim for a nearby chest that few other bots are heading to.
    const self = this;
    const options = this.island.chests.filter(function (ch) { return dist(ch, c) < GLIDE * GLIDE_SPEED * 0.9; })
      .sort(function (a, b) { return (dist(a, c) + (a.claims || 0) * 400) - (dist(b, c) + (b.claims || 0) * 400); });
    const target = options[Math.floor(Math.random() * Math.min(3, options.length))];
    if (target) { target.claims = (target.claims || 0) + 1; c.brain.landAt = { x: target.x + rand(-40, 40), y: target.y + rand(-40, 40) }; }
    else c.brain.landAt = self.island.freeSpot(30, c.x, c.y, 600);
  };

  Match.prototype.stepGlide = function (c, inp, dt) {
    let mx = 0, my = 0;
    if (c.human) { mx = inp.mx; my = inp.my; }
    else {
      const d = dist(c.brain.landAt, c);
      if (d > 15) { mx = (c.brain.landAt.x - c.x) / d; my = (c.brain.landAt.y - c.y) / d; }
    }
    const len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; }
    if (len > 0.1) c.face = { x: mx, y: my };
    c.x = clamp(c.x + mx * GLIDE_SPEED * dt, 40, MAP - 40);
    c.y = clamp(c.y + my * GLIDE_SPEED * dt, 40, MAP - 40);
    c.glideT -= dt;
    c.alt = Math.max(0, c.glideT / GLIDE);
    if (c.glideT > 0) return;
    const spot = this.island.nearestFree(c.x, c.y);
    c.x = spot.x;
    c.y = spot.y;
    c.state = 'ground';
    c.alt = 0;
    this.island.pushOut(c);
    this.emit('drop', c.x, c.y);
  };

  // ----- Respawn rumble -----

  Match.prototype.respawn = function (c) {
    const self = this;
    let spot = null;
    if (this.mode === 'ctf') {
      const base = this.flags[c.team].base;   // you come back near your own flag
      spot = this.island.freeSpot(30, base.x, base.y, 220);
    }
    for (let i = 0; i < 40 && !spot; i++) {
      const s = this.island.freeSpot(30, MAP / 2, MAP / 2, RUMBLE.arena - 150);
      const crowded = this.chars.some(function (o) { return o !== c && onGround(o) && dist(o, s) < 350; });
      if (!crowded || i === 39) spot = s;
    }
    c.x = spot.x;
    c.y = spot.y;
    c.hp = 100;
    c.shield = 0;
    c.inv = [starterPistol(), null, null, null, null];
    c.slot = 0;
    c.cool = c.reloadT = c.useT = 0;
    c.alive = true;
    c.state = 'ground';
    c.protectT = RUMBLE.protect;
    if (c.brain) { c.brain.target = null; c.brain.wander = null; }
    self.island.pushOut(c);
  };

  // ----- Capture the flag -----

  Match.prototype.resetFlag = function (f) {
    f.carrier = null;
    f.home = true;
    f.x = f.base.x;
    f.y = f.base.y;
  };

  Match.prototype.stepFlags = function (dt) {
    const self = this;
    ['blue', 'red'].forEach(function (team) {
      const f = self.flags[team], name = TEAMS[team].name;
      if (f.carrier) {
        const c = f.carrier;
        f.x = c.x;
        f.y = c.y;
        if (dist(c, self.flags[c.team].base) < 50) {
          self.score[c.team]++;
          c.captures++;
          self.say(c.name + ' captured the ' + name + ' flag!');
          self.emit('capture', c.x, c.y);
          self.resetFlag(f);
        }
        return;
      }
      if (!f.home && (f.dropT -= dt) <= 0) {
        self.resetFlag(f);
        self.say('The ' + name + ' flag went back to its base');
        return;
      }
      for (let i = 0; i < self.chars.length; i++) {
        const c = self.chars[i];
        if (!onGround(c) || dist(c, f) > 30) continue;
        if (c.team !== team) {
          f.carrier = c;
          f.home = false;
          self.say(c.name + ' took the ' + name + ' flag!');
          self.emit('pickup', c.x, c.y);
          break;
        }
        if (!f.home) {
          // Touching your own dropped flag sends it home.
          self.resetFlag(f);
          self.say(c.name + ' returned the ' + name + ' flag');
          self.emit('heal', c.x, c.y);
          break;
        }
      }
    });
  };

  // ----- Storm -----

  Match.prototype.stepStorm = function (dt) {
    const s = this.storm;
    if (s.mode === 'done' || s.mode === 'still') return;
    s.t -= dt;
    if (s.mode === 'wait') {
      if (s.t <= 0) { s.mode = 'shrink'; s.t = STORM[s.i].shrink; s.from = { x: s.x, y: s.y, r: s.r }; }
      return;
    }
    const k = 1 - Math.max(0, s.t) / STORM[s.i].shrink;
    s.x = s.from.x + (s.next.x - s.from.x) * k;
    s.y = s.from.y + (s.next.y - s.from.y) * k;
    s.r = s.from.r + (s.next.r - s.from.r) * k;
    s.dps = STORM[s.i].dps;
    if (s.t <= 0) {
      s.i++;
      if (s.i >= STORM.length) { s.mode = 'done'; return; }
      s.mode = 'wait';
      s.t = STORM[s.i].wait;
      s.next = this.nextCircle(s.x, s.y, s.r, STORM[s.i].r);
    }
  };

  // ----- Inventory, chests, damage -----

  Match.prototype.addItem = function (c, it) {
    if (it.kind === 'item') {
      for (let i = 0; i < c.inv.length && it.count; i++) {
        const s = c.inv[i];
        if (s && s.kind === 'item' && s.item === it.item && s.count < ITEMS[it.item].max) {
          const take = Math.min(it.count, ITEMS[it.item].max - s.count);
          s.count += take;
          it.count -= take;
        }
      }
      if (!it.count) return true;
    }
    const free = c.inv.indexOf(null);
    if (free < 0) return false;
    c.inv[free] = it;
    return true;
  };

  Match.prototype.drop = function (it, x, y) {
    const a = rand(0, Math.PI * 2), d = rand(8, 30);
    this.island.loot.push({ x: clamp(x + Math.cos(a) * d, 20, MAP - 20), y: clamp(y + Math.sin(a) * d, 20, MAP - 20), item: it });
    if (this.island.loot.length > 220) this.island.loot.shift();   // keeps a long rumble tidy
  };

  // Puts an inventory item on the ground in front of its owner. The owner
  // won't pick it straight back up until they step away from it.
  Match.prototype.dropSlot = function (c, i) {
    const it = c.inv[i];
    if (!it) return;
    c.inv[i] = null;
    if (i === c.slot) c.reloadT = c.useT = 0;
    const x = clamp(c.x + Math.cos(c.aim) * 34, 20, MAP - 20), y = clamp(c.y + Math.sin(c.aim) * 34, 20, MAP - 20);
    this.island.loot.push({ x: x, y: y, item: it, block: c });
    this.emit('drop', c.x, c.y);
  };

  Match.prototype.swapSlots = function (c, from, to) {
    const it = c.inv[from];
    c.inv[from] = c.inv[to];
    c.inv[to] = it;
    if (c.slot === from) c.slot = to;
    else if (c.slot === to) c.slot = from;
    c.reloadT = c.useT = 0;
  };

  Match.prototype.openChest = function (c, chest) {
    chest.open = true;
    chest.openedAt = this.time;
    this.drop(randomGun(true), chest.x, chest.y);
    this.drop(randomItem(), chest.x, chest.y);
    if (Math.random() < 0.35) this.drop(randomItem(), chest.x, chest.y);
    this.emit('open', chest.x, chest.y);
  };

  Match.prototype.interact = function (c) {
    const island = this.island;
    const chest = island.chests.filter(function (ch) { return !ch.open && dist(ch, c) < 52; })[0];
    if (chest) { this.openChest(c, chest); return; }
    let best = null, bestD = 46;
    island.loot.forEach(function (l) { const d = dist(l, c); if (d < bestD) { best = l; bestD = d; } });
    if (!best) return;
    if (!this.addItem(c, best.item)) {
      // Full: swap with the item in hand.
      const held = c.inv[c.slot];
      c.inv[c.slot] = best.item;
      best.item = held;
      c.reloadT = c.useT = 0;
      if (!held) island.loot.splice(island.loot.indexOf(best), 1);
    } else {
      island.loot.splice(island.loot.indexOf(best), 1);
    }
    this.emit('pickup', c.x, c.y);
  };

  Match.prototype.damage = function (target, amount, by, how, throughShield) {
    if (!onGround(target) || target.protectT > 0) return;
    if (by && by !== target && by.team && by.team === target.team) return;   // no hurting teammates
    let left = amount;
    if (!throughShield && target.shield > 0) {
      const soak = Math.min(target.shield, left);
      target.shield -= soak;
      left -= soak;
    }
    target.hp -= left;
    target.hurtT = 1.5;
    target.useT = 0;
    if (by && by.human) this.floats.push({ x: target.x + rand(-8, 8), y: target.y - 24, text: String(Math.round(amount)), t: 0.8, shield: !throughShield && left < amount });
    if (target.human) this.emit('ouch', target.x, target.y);
    if (target.hp > 0) return;

    target.hp = 0;
    target.alive = false;
    target.state = 'out';
    target.deaths++;
    target.beatenBy = by && by !== target ? by.name : how;
    const self = this;
    target.inv.forEach(function (it) { if (it && !(it.gun === 'pistol' && it.rarity === 0 && self.mode !== 'solo')) self.drop(it, target.x, target.y); });
    if (this.flags) {
      ['blue', 'red'].forEach(function (team) {
        const f = self.flags[team];
        if (f.carrier !== target) return;
        f.carrier = null;
        f.dropT = CTF.returnAfter;
        self.say(target.name + ' dropped the ' + TEAMS[team].name + ' flag');
      });
    }
    target.inv = [null, null, null, null, null];
    if (by && by !== target) {
      by.kills++;
      this.say(by.name + ' eliminated ' + target.name + ' (' + how + ')');
    } else {
      this.say(target.name + ' was caught by ' + how);
    }
    this.puffs.push({ x: target.x, y: target.y, t: 0.6, color: target.color });
    this.emit('elim', target.x, target.y);

    if (this.mode !== 'solo') { target.respawnT = RUMBLE.respawn; return; }
    target.place = this.aliveCount() + 1;
    const alive = this.chars.filter(function (c) { return c.alive; });
    if (alive.length === 1) { this.winner = alive[0]; alive[0].place = 1; this.over = true; }
    // Over when nobody playing is left (with a mate, the first one out watches the other).
    if (target.human && !this.chars.some(function (c) { return c.human && c.alive; })) this.over = true;
  };

  Match.prototype.shoot = function (c, it) {
    const g = GUNS[it.gun], mult = RARITY[it.rarity].mult;
    for (let p = 0; p < (g.pellets || 1); p++) {
      const a = c.aim + rand(-0.5, 0.5) * g.spread;
      this.bullets.push({
        x: c.x + Math.cos(c.aim) * 24, y: c.y + Math.sin(c.aim) * 24, vx: Math.cos(a) * g.speed, vy: Math.sin(a) * g.speed,
        life: g.range / g.speed, dmg: g.dmg * mult, owner: c, how: g.name, color: RARITY[it.rarity].color
      });
    }
    it.mag--;
    c.cool = g.rate;
    if (!it.mag) c.reloadT = g.reload;
    this.emit('shot', c.x, c.y);
  };

  Match.prototype.swing = function (c) {
    c.cool = MELEE.rate;
    c.swingT = 0.2;
    const self = this;
    this.chars.forEach(function (o) {
      if (o === c || !onGround(o) || dist(o, c) > MELEE.reach + R) return;
      let diff = Math.atan2(o.y - c.y, o.x - c.x) - c.aim;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      if (Math.abs(diff) < 1) self.damage(o, MELEE.dmg, c, MELEE.name);
    });
    this.emit('swing', c.x, c.y);
  };

  Match.prototype.throwBomb = function (c, it, tx, ty) {
    const d = Math.min(BOMB.reach, Math.hypot(tx - c.x, ty - c.y));
    this.bombs.push({ x: c.x, y: c.y, sx: c.x, sy: c.y, tx: c.x + Math.cos(c.aim) * d, ty: c.y + Math.sin(c.aim) * d, t: 0, owner: c, landed: false });
    it.count--;
    if (!it.count) c.inv[c.slot] = null;
    c.cool = 0.8;
    this.emit('swing', c.x, c.y);
  };

  Match.prototype.useItem = function (c, it) {
    const spec = ITEMS[it.item];
    if (spec.shield ? c.shield >= 100 : c.hp >= spec.cap) return;
    c.useT = spec.use;
    c.useFor = it;
  };

  Match.prototype.finishUse = function (c) {
    const it = c.useFor, spec = ITEMS[it.item];
    c.useFor = null;
    if (c.inv[c.slot] !== it) return;
    if (spec.shield) c.shield = Math.min(100, c.shield + spec.shield);
    else c.hp = Math.max(c.hp, Math.min(spec.cap, c.hp + spec.heal));
    it.count--;
    if (!it.count) c.inv[c.slot] = null;
    this.emit('heal', c.x, c.y);
  };

  Match.prototype.act = function (c, inp, dt) {
    const island = this.island;

    if (inp.swap) this.swapSlots(c, inp.swap[0], inp.swap[1]);
    if (inp.dropSlot >= 0) this.dropSlot(c, inp.dropSlot);
    if (inp.slot >= 0 && inp.slot !== c.slot) { c.slot = inp.slot; c.reloadT = c.useT = 0; }
    if (inp.cycle) { c.slot = (c.slot + inp.cycle + 5) % 5; c.reloadT = c.useT = 0; }

    let mx = inp.mx, my = inp.my;
    const len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; }
    if (len > 0.1) c.face = { x: mx, y: my };
    const speed = SPEED * (c.useT > 0 ? 0.5 : 1);
    c.x += mx * speed * dt;
    c.y += my * speed * dt;
    island.pushOut(c);
    if (inp.aimX != null) c.aim = Math.atan2(inp.aimY - c.y, inp.aimX - c.x);

    c.cool -= dt;
    c.swingT -= dt;
    c.hurtT -= dt;
    c.protectT -= dt;
    const it = c.inv[c.slot];
    if (c.reloadT > 0) {
      c.reloadT -= dt;
      if (c.reloadT <= 0 && it && it.kind === 'gun') it.mag = GUNS[it.gun].mag;
    }
    if (c.useT > 0) {
      c.useT -= dt;
      if (c.useT <= 0) this.finishUse(c);
    }

    if (inp.reload && it && it.kind === 'gun' && it.mag < GUNS[it.gun].mag && c.reloadT <= 0) c.reloadT = GUNS[it.gun].reload;
    if (c.cool <= 0 && c.reloadT <= 0 && c.useT <= 0) {
      const attacking = inp.fire || inp.fireHit;
      if (attacking && (!it || it.kind === 'gun' || it.item === 'bomb')) c.protectT = 0;   // attacking ends spawn protection
      if (!it) { if (inp.fire) this.swing(c); }
      else if (it.kind === 'gun') { if (inp.fire && it.mag > 0) this.shoot(c, it); }
      else if (it.item === 'bomb') { if (inp.fireHit) this.throwBomb(c, it, inp.aimX == null ? c.x + c.face.x * 200 : inp.aimX, inp.aimY == null ? c.y + c.face.y * 200 : inp.aimY); }
      else if (inp.fireHit) this.useItem(c, it);
    }
    if (inp.interact) this.interact(c);

    // Walking over loot picks it up when there is room.
    const loot = island.loot;
    for (let i = loot.length - 1; i >= 0; i--) {
      if (loot[i].block === c) {
        if (dist(loot[i], c) > R + 40) loot[i].block = null;
        continue;
      }
      if (dist(loot[i], c) < R + 12 && this.addItem(c, loot[i].item)) {
        loot.splice(i, 1);
        this.emit('pickup', c.x, c.y);
      }
    }
  };

  // Characters on the ground push each other apart instead of overlapping.
  Match.prototype.separate = function () {
    const list = this.chars.filter(onGround);
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        let dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
        if (d >= R * 2) continue;
        if (d < 0.01) { dx = 1; dy = 0; d = 1; }
        const push = (R * 2 - d) / 2;
        a.x -= dx / d * push; a.y -= dy / d * push;
        b.x += dx / d * push; b.y += dy / d * push;
        this.island.pushOut(a);
        this.island.pushOut(b);
      }
    }
  };

  Match.prototype.stepBullets = function (dt) {
    const island = this.island;
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      const parts = Math.ceil(Math.hypot(b.vx, b.vy) * dt / 9);
      let gone = false;
      for (let p = 0; p < parts && !gone; p++) {
        b.x += b.vx * dt / parts;
        b.y += b.vy * dt / parts;
        if (island.solidAt(b.x, b.y)) { gone = true; break; }
        for (let j = 0; j < this.chars.length; j++) {
          const c = this.chars[j];
          const teammate = b.owner.team && c.team === b.owner.team;   // bullets pass through teammates
          if (onGround(c) && c !== b.owner && !teammate && Math.hypot(c.x - b.x, c.y - b.y) < R + 3) {
            this.damage(c, b.dmg, b.owner, b.how);
            this.emit('hit', c.x, c.y);
            gone = true;
            break;
          }
        }
      }
      b.life -= dt;
      if (gone || b.life <= 0) this.bullets.splice(i, 1);
    }
  };

  Match.prototype.stepBombs = function (dt) {
    for (let i = this.bombs.length - 1; i >= 0; i--) {
      const b = this.bombs[i];
      b.t += dt;
      if (!b.landed) {
        const k = Math.min(1, b.t / BOMB.flight);
        const nx = b.sx + (b.tx - b.sx) * k, ny = b.sy + (b.ty - b.sy) * k;
        if (this.island.solidAt(nx, ny)) b.landed = true;   // stops against walls and trees
        else { b.x = nx; b.y = ny; if (k >= 1) b.landed = true; }
      }
      if (b.t < BOMB.flight + BOMB.fuse) continue;
      this.bombs.splice(i, 1);
      this.blasts.push({ x: b.x, y: b.y, t: 0.4 });
      this.emit('boom', b.x, b.y);
      const self = this;
      this.chars.forEach(function (c) {
        const d = dist(c, b);
        if (!onGround(c) || c === b.owner || d > BOMB.radius || !self.island.clearLine(b.x, b.y, c.x, c.y)) return;
        self.damage(c, 15 + 60 * (1 - d / BOMB.radius), b.owner, 'Bomb');
      });
    }
  };

  Match.prototype.step = function (dt, humanInput, mateInput) {
    mateInput = mateInput || blankInput();
    if (this.over) return;
    this.events.length = 0;
    this.budget = 3;   // routes bots may work out this step
    this.time += dt;
    this.stepStorm(dt);
    this.stepBus(dt, humanInput.jump, mateInput.jump);

    for (let i = 0; i < this.chars.length; i++) {
      const c = this.chars[i];
      if (!c.alive) {
        if (this.mode !== 'solo' && (c.respawnT -= dt) <= 0) this.respawn(c);
        continue;
      }
      const inp = c === this.mate ? mateInput : humanInput;
      if (c.state === 'glide') this.stepGlide(c, inp, dt);
      else if (c.state === 'ground') this.act(c, c.human ? inp : botInput(this, c, dt), dt);
    }
    this.separate();
    this.stepBullets(dt);
    this.stepBombs(dt);

    const s = this.storm, self = this;
    this.chars.forEach(function (c) {
      if (onGround(c) && Math.hypot(c.x - s.x, c.y - s.y) > s.r) self.damage(c, s.dps * dt, null, 'the storm', true);
    });
    if (this.mode !== 'solo') {
      this.island.chests.forEach(function (ch) { if (ch.open && self.time - ch.openedAt > RUMBLE.refill) ch.open = false; });
      if (this.mode === 'ctf') this.stepFlags(dt);
      this.clock -= dt;
      if (this.clock <= 0) {
        this.clock = 0;
        this.over = true;
        if (this.mode === 'ctf') {
          const sc = this.score;
          this.winnerTeam = sc.blue > sc.red ? 'blue' : sc.red > sc.blue ? 'red' : null;
        } else {
          const top = this.standings();
          this.winner = top[0].kills > top[1].kills ? top[0] : null;   // a tie for most has no winner
        }
      }
    }
    this.blasts = this.blasts.filter(function (b) { return (b.t -= dt) > 0; });
    this.puffs = this.puffs.filter(function (p) { return (p.t -= dt) > 0; });
    this.floats = this.floats.filter(function (f) { f.y -= 30 * dt; return (f.t -= dt) > 0; });
    this.feed = this.feed.filter(function (f) { return (f.t -= dt) > 0; });
  };

  // ---------- Bots ----------

  // Where a bot should be heading in capture the flag.
  function ctfGoal(m, c) {
    const b = c.brain, mine = m.flags[c.team], theirs = m.flags[c.team === 'blue' ? 'red' : 'blue'];
    if (theirs.carrier === c) return mine.base;                                  // bring it home
    if (!mine.home && (b.role === 'defend' || dist(c, mine) < 700)) return mine;  // our flag is out: chase it
    if (b.role === 'attack') return theirs;                                       // their flag, or escort whoever has it
    if (!b.patrol || dist(b.patrol, c) < 30) {
      const a = rand(0, Math.PI * 2), d = rand(60, 260);
      b.patrol = { x: mine.base.x + Math.cos(a) * d, y: mine.base.y + Math.sin(a) * d };
    }
    return b.patrol;
  }

  function botThink(m, c) {
    const b = c.brain, cfg = m.cfg, island = m.island, s = m.storm;
    b.target = null;
    b.shoot = false;

    let enemy = null, enemyD = cfg.sight;
    m.chars.forEach(function (o) {
      if (o === c || !onGround(o) || o.protectT > 0 || (c.team && o.team === c.team)) return;
      const d = dist(o, c);
      if (d < enemyD && island.clearLine(c.x, c.y, o.x, o.y)) { enemy = o; enemyD = d; }
    });
    const slotOf = function (test) { return c.inv.findIndex(function (it) { return it && test(it); }); };
    let gun = -1;
    c.inv.forEach(function (it, i) { if (it && it.kind === 'gun' && (gun < 0 || gunPower(it) > gunPower(c.inv[gun]))) gun = i; });

    // Head for the safe circle when the storm is near.
    const safe = s.next || s;
    const toSafe = Math.hypot(c.x - safe.x, c.y - safe.y);
    const fleeing = Math.hypot(c.x - s.x, c.y - s.y) > s.r - 80 || (s.mode === 'shrink' && toSafe > safe.r - 40);
    let goal = fleeing ? { x: safe.x, y: safe.y } : null;
    b.mx = b.my = 0;
    const objective = m.mode === 'ctf' ? ctfGoal(m, c) : null;
    const carrying = !!objective && m.flags[c.team === 'blue' ? 'red' : 'blue'].carrier === c;
    if (carrying && !goal) goal = objective;   // a flag carrier keeps running, shooting on the way

    const calm = !enemy || enemyD > 450;
    if (calm && !fleeing && !carrying) {
      const heal = c.hp < 60 ? slotOf(function (it) { return it.item === 'medkit' || (it.item === 'bandage' && c.hp < 75); }) : -1;
      const shield = c.shield < 50 ? slotOf(function (it) { return it.item === 'shield'; }) : -1;
      const use = heal >= 0 ? heal : shield;
      if (c.useT > 0) return;
      if (use >= 0) { b.slot = use; b.fireHit = true; return; }
    }

    if (enemy && (gun >= 0 || enemyD < 140)) {
      b.target = enemy;
      const bomb = slotOf(function (it) { return it.item === 'bomb'; });
      if (bomb >= 0 && enemyD > 140 && enemyD < BOMB.reach && Math.random() < 0.15) {
        b.slot = bomb;
        b.fireHit = true;
      } else {
        b.slot = gun >= 0 ? gun : c.inv.indexOf(null) >= 0 ? c.inv.indexOf(null) : c.slot;
        const spec = gun >= 0 ? GUNS[c.inv[gun].gun] : { range: MELEE.reach + 30, keep: 0 };
        b.shoot = enemyD < spec.range * 0.95 && Math.random() < cfg.trigger;
        if (!goal && objective && b.role === 'attack') {
          goal = objective;   // attackers shoot on the move instead of stopping to duel
        } else if (!goal) {
          const gap = Math.max(enemyD, 1), ux = (enemy.x - c.x) / gap || 1, uy = (enemy.y - c.y) / gap;
          if (Math.random() < 0.2) b.strafe = -b.strafe;
          if (enemyD > spec.keep + 40) { b.mx = ux; b.my = uy; }
          else if (enemyD < spec.keep - 60) { b.mx = -ux; b.my = -uy; }
          else { b.mx = -uy * b.strafe; b.my = ux * b.strafe; }
        }
      }
      b.err = rand(-1, 1) * cfg.aim;
    } else if (!goal) {
      // Loot: chests first, then useful things on the ground. In capture the
      // flag only loot that is close by, so the team keeps moving.
      let best = null, bestD = m.mode === 'ctf' ? (gun < 0 ? 450 : 220) : gun < 0 ? 1200 : 700;
      island.chests.forEach(function (ch) { const d = dist(ch, c); if (!ch.open && d < bestD) { best = ch; bestD = d; } });
      if (c.inv.indexOf(null) >= 0) {
        island.loot.forEach(function (l) {
          const d = dist(l, c) + (l.item.kind === 'gun' && gun < 0 ? -200 : 0);
          if (d < bestD) { best = l; bestD = d; }
        });
      }
      if (best && Math.hypot(best.x - safe.x, best.y - safe.y) > safe.r) best = null;   // not worth a trip into the storm
      if (best) {
        goal = best;
        if (best.open === false && dist(best, c) < 46) b.interact = true;
      } else if (objective) {
        goal = objective;
      } else {
        if (!b.wander || dist(b.wander, c) < 40) {
          const a = rand(0, Math.PI * 2), d = rand(0, safe.r * 0.7);
          b.wander = { x: clamp(safe.x + Math.cos(a) * d, 40, MAP - 40), y: clamp(safe.y + Math.sin(a) * d, 40, MAP - 40) };
        }
        goal = b.wander;
      }
      if (gun >= 0) b.slot = gun;
    }
    b.goal = goal;   // botInput finds the way there
  }

  // Turns a wanted direction aside when a wall or tree is in the way, trying
  // the same side as last time first so bots slide along walls.
  function steer(island, c, mx, my, b) {
    const base = Math.atan2(my, mx), side = b.side || 1;
    const turns = [0, 1, -1, 2, -2, 3, -3, 4, -4];
    for (let i = 0; i < turns.length; i++) {
      const a = base + turns[i] * side * 0.45, ax = Math.cos(a), ay = Math.sin(a);
      if (island.near(c.x + ax * 18, c.y + ay * 18, R - 3) || island.near(c.x + ax * 36, c.y + ay * 36, R - 3)) continue;
      if (turns[i]) b.side = turns[i] > 0 ? side : -side;
      return { x: ax, y: ay };
    }
    return { x: mx, y: my };
  }

  function botInput(m, c, dt) {
    const b = c.brain, inp = blankInput();
    b.t -= dt;
    if (b.t <= 0) {
      b.t = m.cfg.react * rand(0.7, 1.3);
      botThink(m, c);
    }
    inp.mx = b.mx;
    inp.my = b.my;
    if (b.goal) {
      // Follow a route, working out a new one when the goal moves or the old one gets stale.
      const g = b.goal, island = m.island;
      const moved = !b.end || Math.hypot(b.end.x - g.x, b.end.y - g.y) > 60;
      if ((!b.path || (moved && m.time - b.pathAt > 0.4) || m.time - b.pathAt > 4) && m.budget > 0 && !(m.time - b.pathAt < 0.25)) {
        m.budget--;
        b.path = island.route(c, g);
        b.pathAt = m.time;
        b.end = { x: g.x, y: g.y };
      }
      if (b.path) {
        while (b.path.length > 1 && Math.hypot(b.path[0].x - c.x, b.path[0].y - c.y) < 12) b.path.shift();
        for (let k = Math.min(5, b.path.length - 1); k > 0; k--) if (island.walkLine(c, b.path[k])) { b.path.splice(0, k); break; }
        const p = b.path[0];
        const d = p ? Math.hypot(p.x - c.x, p.y - c.y) : 0;
        inp.mx = d > 4 ? (p.x - c.x) / d : 0;
        inp.my = d > 4 ? (p.y - c.y) / d : 0;
      } else {
        const d = Math.hypot(g.x - c.x, g.y - c.y);
        inp.mx = d > 4 ? (g.x - c.x) / d : 0;
        inp.my = d > 4 ? (g.y - c.y) / d : 0;
      }
      b.mx = inp.mx;
      b.my = inp.my;
    }
    if (b.slot != null) inp.slot = b.slot;
    if (b.target && onGround(b.target)) {
      const a = Math.atan2(b.target.y - c.y, b.target.x - c.x) + b.err;
      const d = dist(b.target, c);
      inp.aimX = c.x + Math.cos(a) * d;
      inp.aimY = c.y + Math.sin(a) * d;
      inp.fire = b.shoot;
    } else if (b.mx || b.my) {
      inp.aimX = c.x + b.mx * 100;
      inp.aimY = c.y + b.my * 100;
    }
    inp.fireHit = !!b.fireHit;
    inp.interact = !!b.interact;
    b.fireHit = b.interact = false;

    // Walking into a wall for a while: try a random direction for a moment.
    b.moved += Math.hypot(c.x - b.px, c.y - b.py);
    b.px = c.x;
    b.py = c.y;
    b.stuckT += dt;
    if (b.stuckT > 0.8) {
      if ((b.mx || b.my) && b.moved < 15) { b.unstick = 0.5; b.ua = rand(0, Math.PI * 2); b.path = null; }
      b.stuckT = b.moved = 0;
    }
    if (b.unstick > 0) {
      b.unstick -= dt;
      inp.mx = Math.cos(b.ua);
      inp.my = Math.sin(b.ua);
    } else if (inp.mx || inp.my) {
      const way = steer(m.island, c, inp.mx, inp.my, b);
      inp.mx = way.x;
      inp.my = way.y;
    }
    return inp;
  }

  // ---------- Drawing: weapons and items ----------

  // Gun pictures as rectangles: [x, y, w, h, part]. The gun points right with
  // its grip at the origin. Parts: b metal body, a rarity colour, w wood, l lens.
  const GUN_SHAPES = {
    pistol: [[0, -6, 22, 7, 'b'], [2, -6, 16, 2, 'a'], [1, 1, 7, 10, 'b'], [2, 4, 5, 5, 'a'], [9, 1, 5, 2, 'b']],
    smg: [[-10, -4, 9, 5, 'b'], [-2, -6, 24, 9, 'b'], [2, -6, 16, 3, 'a'], [22, -4, 10, 4, 'b'], [11, 3, 5, 12, 'b'], [1, 3, 5, 8, 'b']],
    shotgun: [[-17, -4, 15, 8, 'w'], [-2, -6, 14, 9, 'b'], [12, -6, 34, 4, 'b'], [16, -2, 16, 5, 'a'], [0, 3, 5, 7, 'b']],
    rifle: [[-15, -5, 13, 9, 'b'], [-2, -6, 22, 10, 'b'], [20, -5, 14, 7, 'a'], [34, -3, 12, 3, 'b'], [9, 4, 6, 11, 'b'], [1, 4, 5, 8, 'b'], [6, -10, 6, 4, 'b']],
    sniper: [[-19, -5, 17, 10, 'a'], [-2, -5, 24, 8, 'b'], [22, -3, 36, 3, 'b'], [2, -12, 20, 6, 'b'], [20, -11, 2, 4, 'l'], [1, 3, 5, 8, 'b']]
  };
  const GUN_MIDDLE = {};
  Object.keys(GUN_SHAPES).forEach(function (g) {
    const xs = GUN_SHAPES[g].map(function (p) { return p[0]; }), ends = GUN_SHAPES[g].map(function (p) { return p[0] + p[2]; });
    GUN_MIDDLE[g] = (Math.min.apply(null, xs) + Math.max.apply(null, ends)) / 2;
  });

  // Draws a gun at (x, y) turned to `angle`. centred: the middle of the gun
  // sits on the point instead of the grip.
  function drawGun(ctx, gun, rarity, x, y, angle, scale, centred) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(scale, Math.cos(angle) < 0 ? -scale : scale);   // keeps the grip pointing down
    if (centred) ctx.translate(-GUN_MIDDLE[gun], 0);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = '#0d0f1a';
    GUN_SHAPES[gun].forEach(function (p) {
      ctx.fillStyle = p[4] === 'a' ? RARITY[rarity].color : p[4] === 'w' ? '#8d5a32' : p[4] === 'l' ? '#7fd4ff' : '#2b2f3a';
      ctx.fillRect(p[0], p[1], p[2], p[3]);
      ctx.strokeRect(p[0], p[1], p[2], p[3]);
    });
    ctx.restore();
  }

  function roundBox(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawItem(ctx, item, x, y, scale, now) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = '#0d0f1a';
    if (item === 'bomb') {
      ctx.strokeStyle = '#8d6e4f';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(4, -6); ctx.quadraticCurveTo(8, -12, 10, -12); ctx.stroke();
      ctx.fillStyle = '#22253a';
      ctx.beginPath(); ctx.arc(0, 1, 9, 0, 7); ctx.fill();
      ctx.fillStyle = '#5a6080';
      ctx.beginPath(); ctx.arc(-3, -2, 3, 0, 7); ctx.fill();
      ctx.fillStyle = Math.sin((now || 0) * 14) > 0 ? '#ffd93d' : '#ff7043';
      ctx.beginPath(); ctx.arc(10, -12, 3, 0, 7); ctx.fill();
    } else if (item === 'bandage') {
      ctx.rotate(-0.5);
      roundBox(ctx, -12, -6, 24, 12, 4);
      ctx.fillStyle = '#f3dcb4';
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#e2a97a';
      ctx.fillRect(-4, -5, 8, 10);
      ctx.strokeStyle = '#c9a06f';
      ctx.beginPath(); ctx.moveTo(-8, -5); ctx.lineTo(-8, 5); ctx.moveTo(8, -5); ctx.lineTo(8, 5); ctx.stroke();
    } else if (item === 'medkit') {
      ctx.fillStyle = '#c8cde6';
      ctx.fillRect(-4, -12, 8, 4);
      roundBox(ctx, -12, -9, 24, 18, 3);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#e53935';
      ctx.fillRect(-2.5, -6, 5, 12);
      ctx.fillRect(-6, -2.5, 12, 5);
    } else if (item === 'shield') {
      ctx.fillStyle = '#a1887f';
      ctx.fillRect(-3.5, -15, 7, 4);
      ctx.fillStyle = '#d6ecff';
      ctx.fillRect(-3, -11, 6, 6);
      ctx.beginPath(); ctx.arc(0, 3, 9, 0, 7);
      ctx.fill();
      ctx.stroke();
      ctx.save();
      ctx.clip();
      ctx.fillStyle = '#3d8bff';
      ctx.fillRect(-10, 0, 20, 14);
      ctx.restore();
      ctx.fillStyle = '#ffffffcc';
      ctx.beginPath(); ctx.arc(-3, -1, 2.2, 0, 7); ctx.fill();
    }
    ctx.restore();
  }

  // ---------- Drawing: the world ----------

  function drawMapPicture(island, size) {
    const pic = document.createElement('canvas');
    pic.width = pic.height = size;
    const g = pic.getContext('2d'), k = size / MAP;
    g.fillStyle = '#3f7d3a';
    g.fillRect(0, 0, size, size);
    g.fillStyle = '#c9b38f';
    island.floors.forEach(function (f) { g.fillRect(f.x * k, f.y * k, f.w * k, f.h * k); });
    island.obstacles.forEach(function (o) {
      if (o.kind === 'wall') return;
      g.fillStyle = o.kind === 'tree' ? '#245b25' : '#8a8f9e';
      g.beginPath();
      g.arc(o.x * k, o.y * k, Math.max(1, o.r * k), 0, 7);
      g.fill();
    });
    return pic;
  }

  function drawChar(ctx, c, now) {
    const it = c.inv[c.slot];
    ctx.save();
    if (c.protectT > 0 && Math.sin(now * 20) > 0) ctx.globalAlpha = 0.45;
    ctx.fillStyle = '#00000030';
    ctx.beginPath(); ctx.ellipse(c.x + 3, c.y + 5, R, R * 0.8, 0, 0, 7); ctx.fill();

    // What's in hand
    const ax = Math.cos(c.aim), ay = Math.sin(c.aim);
    if (it && it.kind === 'gun') {
      drawGun(ctx, it.gun, it.rarity, c.x + ax * 10 - ay * 6, c.y + ay * 10 + ax * 6, c.aim, 0.85, false);
    } else if (it) {
      drawItem(ctx, it.item, c.x + ax * 20 - ay * 8, c.y + ay * 20 + ax * 8, 0.75, now);
    } else {
      const swing = c.swingT > 0 ? Math.sin(c.swingT / 0.2 * Math.PI) * 1.2 : 0;
      const a = c.aim - 0.6 + swing;
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#8d6e4f';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(c.x + Math.cos(a) * 30, c.y + Math.sin(a) * 30); ctx.stroke();
      ctx.strokeStyle = '#c8cde6';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(c.x + Math.cos(a) * 30, c.y + Math.sin(a) * 30, 7, a + 1.1, a + 2.1);
      ctx.stroke();
    }
    ctx.lineWidth = 1;

    ctx.fillStyle = c.color;
    ctx.strokeStyle = c.team ? TEAMS[c.team].color : c.human ? '#ffffff' : '#14162a';
    ctx.lineWidth = c.team ? 4 : c.human ? 3 : 2;
    ctx.beginPath(); ctx.arc(c.x, c.y, R, 0, 7); ctx.fill(); ctx.stroke();
    ctx.lineWidth = 1;
    if (c.human) {
      ctx.font = '16px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(c.avatar || '', c.x, c.y + 1);
    } else {
      ctx.fillStyle = '#fff';
      [-0.5, 0.5].forEach(function (off) {
        ctx.beginPath(); ctx.arc(c.x + Math.cos(c.aim + off) * 8, c.y + Math.sin(c.aim + off) * 8, 3.5, 0, 7); ctx.fill();
      });
    }
    if (c.useT > 0) {
      ctx.strokeStyle = '#4cd97b';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(c.x, c.y, R + 6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - c.useT / ITEMS[c.useFor.item].use)); ctx.stroke();
      ctx.lineWidth = 1;
    }
    if (!c.human && c.hurtT > 0) {
      ctx.fillStyle = '#0d0f1a';
      ctx.fillRect(c.x - 20, c.y - R - 12, 40, 5);
      ctx.fillStyle = '#4cd97b';
      ctx.fillRect(c.x - 20, c.y - R - 12, 40 * c.hp / 100, 5);
      if (c.shield > 0) { ctx.fillStyle = '#4da3ff'; ctx.fillRect(c.x - 20, c.y - R - 17, 40 * c.shield / 100, 4); }
    }
    ctx.restore();
  }

  // Gliding: a shadow on the ground and the player up in the air under a glider.
  function drawGlider(ctx, c, now) {
    const lift = c.alt * 60, size = 1 + c.alt * 0.6;
    ctx.fillStyle = '#00000040';
    ctx.beginPath(); ctx.ellipse(c.x, c.y, R * 0.9, R * 0.7, 0, 0, 7); ctx.fill();
    const y = c.y - lift;
    ctx.fillStyle = c.color;
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.moveTo(c.x - 34 * size, y - 16 * size);
    ctx.quadraticCurveTo(c.x, y - 40 * size, c.x + 34 * size, y - 16 * size);
    ctx.lineTo(c.x, y - 22 * size);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = '#eef0fa';
    ctx.beginPath();
    ctx.moveTo(c.x - 30 * size, y - 17 * size); ctx.lineTo(c.x, y);
    ctx.moveTo(c.x + 30 * size, y - 17 * size); ctx.lineTo(c.x, y);
    ctx.stroke();
    ctx.fillStyle = c.color;
    ctx.strokeStyle = c.human ? '#ffffff' : '#14162a';
    ctx.lineWidth = c.human ? 3 : 2;
    ctx.beginPath(); ctx.arc(c.x, y, R * size, 0, 7); ctx.fill(); ctx.stroke();
    ctx.lineWidth = 1;
    if (c.human) {
      ctx.font = Math.round(16 * size) + 'px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(c.avatar || '', c.x, y + 1);
    }
  }

  function drawBus(ctx, bus, now) {
    ctx.save();
    ctx.translate(bus.x, bus.y);
    ctx.fillStyle = '#00000030';
    ctx.beginPath(); ctx.ellipse(30, 60, 70, 26, bus.angle, 0, 7); ctx.fill();
    ctx.rotate(bus.angle);
    // Balloon above the bus
    ctx.fillStyle = '#5b8cff';
    ctx.beginPath(); ctx.ellipse(0, 0, 80, 42, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffd93d';
    ctx.fillRect(-80, -6, 160, 12);
    ctx.strokeStyle = '#14162a';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(0, 0, 80, 42, 0, 0, 7); ctx.stroke();
    // Bus body
    roundBox(ctx, -46, -18, 92, 36, 8);
    ctx.fillStyle = '#4da3ff';
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#d6ecff';
    for (let i = 0; i < 4; i++) ctx.fillRect(-36 + i * 20, -12, 14, 10);
    ctx.fillStyle = '#ffd93d';
    ctx.fillRect(38, -12, 6, 24);
    // Propeller
    ctx.strokeStyle = '#eef0fa';
    const spin = now * 30;
    ctx.beginPath();
    ctx.moveTo(-50, 0); ctx.lineTo(-50 + Math.cos(spin) * 2, Math.sin(spin) * 22);
    ctx.moveTo(-50, 0); ctx.lineTo(-50 - Math.cos(spin) * 2, -Math.sin(spin) * 22);
    ctx.stroke();
    ctx.restore();
    ctx.lineWidth = 1;
  }

  function drawFlag(ctx, x, y, color, now) {
    const wave = Math.sin(now * 6) * 3;
    ctx.strokeStyle = '#eef0fa';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - 42); ctx.stroke();
    ctx.lineWidth = 1.5;
    ctx.fillStyle = color;
    ctx.strokeStyle = '#14162a';
    ctx.beginPath();
    ctx.moveTo(x, y - 42);
    ctx.quadraticCurveTo(x + 14, y - 40 + wave, x + 28, y - 34);
    ctx.quadraticCurveTo(x + 14, y - 28 - wave, x, y - 24);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.lineWidth = 1;
  }

  // The halfway line, team bases and flags.
  function drawFlagsGround(ctx, m, now) {
    ctx.strokeStyle = '#ffffff55';
    ctx.lineWidth = 6;
    ctx.setLineDash([30, 20]);
    ctx.beginPath(); ctx.moveTo(MAP / 2, MAP / 2 - RUMBLE.arena); ctx.lineTo(MAP / 2, MAP / 2 + RUMBLE.arena); ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineWidth = 1;
    ['blue', 'red'].forEach(function (team) {
      const f = m.flags[team], base = f.base, color = TEAMS[team].color;
      ctx.fillStyle = color + '33';
      ctx.beginPath(); ctx.arc(base.x, base.y, 50, 0, 7); ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 6]);
      ctx.beginPath(); ctx.arc(base.x, base.y, 50, 0, 7); ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineWidth = 1;
      ctx.fillStyle = color + '88';
      ctx.font = '900 22px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(TEAMS[team].name.toUpperCase() + ' BASE', base.x, base.y + 56);
    });
  }

  function drawFlagsUp(ctx, m, now) {
    ['blue', 'red'].forEach(function (team) {
      const f = m.flags[team];
      if (f.carrier) drawFlag(ctx, f.carrier.x + 4, f.carrier.y - 8, TEAMS[team].color, now);
      else drawFlag(ctx, f.x, f.y + 8, TEAMS[team].color, now);
    });
  }

  function drawLoot(ctx, l, now) {
    const it = l.item, color = it.kind === 'gun' ? RARITY[it.rarity].color : '#eef0fa';
    const bob = Math.sin(now * 3 + l.x) * 2;
    ctx.fillStyle = color + '30';
    ctx.beginPath(); ctx.arc(l.x, l.y, 18, 0, 7); ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.lineWidth = 1;
    if (it.kind === 'gun') drawGun(ctx, it.gun, it.rarity, l.x, l.y + bob, 0, it.gun === 'sniper' ? 0.5 : 0.62, true);
    else drawItem(ctx, it.item, l.x, l.y + bob, 0.9, now);
  }

  function drawChest(ctx, ch, now) {
    if (!ch.open) {
      ctx.fillStyle = '#ffd93d' + Math.round(40 + 30 * Math.sin(now * 4)).toString(16);
      ctx.beginPath(); ctx.arc(ch.x, ch.y, 26, 0, 7); ctx.fill();
    }
    ctx.fillStyle = ch.open ? '#6e5a3a' : '#c78a2c';
    ctx.fillRect(ch.x - 16, ch.y - 11, 32, 22);
    ctx.fillStyle = ch.open ? '#4a3c27' : '#ffd93d';
    ctx.fillRect(ch.x - 16, ch.y - 3, 32, 4);
    ctx.fillRect(ch.x - 3, ch.y - 6, 6, 8);
  }

  function drawWorld(ctx, m, camX, camY, now) {
    const island = m.island;
    ctx.fillStyle = '#2f6aa3';   // sea beyond the island's edge
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.translate(-camX, -camY);
    ctx.fillStyle = '#3f7d3a';
    ctx.fillRect(0, 0, MAP, MAP);

    ctx.fillStyle = '#3a7535';
    for (let gy = Math.max(0, Math.floor(camY / 80)); gy <= Math.min(MAP / 80 - 1, Math.floor((camY + H) / 80)); gy++) {
      for (let gx = Math.max(0, Math.floor(camX / 80)); gx <= Math.min(MAP / 80 - 1, Math.floor((camX + W) / 80)); gx++) {
        if (((gx * 73856093) ^ (gy * 19349663)) % 3 === 0) ctx.fillRect(gx * 80, gy * 80, 80, 80);
      }
    }
    ctx.strokeStyle = '#e8d9a8';
    ctx.lineWidth = 10;
    ctx.strokeRect(-5, -5, MAP + 10, MAP + 10);   // beach
    ctx.lineWidth = 1;

    const view = function (x, y, pad) { return x > camX - pad && x < camX + W + pad && y > camY - pad && y < camY + H + pad; };
    island.floors.forEach(function (f) {
      if (!view(f.x + f.w / 2, f.y + f.h / 2, 340)) return;
      ctx.fillStyle = '#c9b38f';
      ctx.fillRect(f.x, f.y, f.w, f.h);
      ctx.strokeStyle = '#b39c77';
      for (let y = f.y + 24; y < f.y + f.h; y += 24) { ctx.beginPath(); ctx.moveTo(f.x, y + 0.5); ctx.lineTo(f.x + f.w, y + 0.5); ctx.stroke(); }
    });
    if (m.flags) drawFlagsGround(ctx, m, now);
    island.loot.forEach(function (l) { if (view(l.x, l.y, 30)) drawLoot(ctx, l, now); });
    island.chests.forEach(function (ch) { if (view(ch.x, ch.y, 30)) drawChest(ctx, ch, now); });
    m.chars.forEach(function (c) { if (onGround(c) && view(c.x, c.y, 60)) drawChar(ctx, c, now); });

    m.bullets.forEach(function (b) {
      ctx.strokeStyle = b.color;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - b.vx * 0.015, b.y - b.vy * 0.015); ctx.stroke();
    });
    ctx.lineWidth = 1;
    m.bombs.forEach(function (b) {
      const k = Math.min(1, b.t / BOMB.flight), lift = b.landed ? 0 : Math.sin(k * Math.PI) * 40;
      ctx.fillStyle = '#00000040';
      ctx.beginPath(); ctx.arc(b.x, b.y, 7, 0, 7); ctx.fill();
      drawItem(ctx, 'bomb', b.x, b.y - lift, 0.9, b.t);
      if (b.landed && b.owner.human) {
        ctx.strokeStyle = '#ff5d5d66';
        ctx.beginPath(); ctx.arc(b.x, b.y, BOMB.radius, 0, 7); ctx.stroke();
      }
    });

    island.obstacles.forEach(function (o) {
      if (o.kind === 'wall') {
        if (!view(o.x + o.w / 2, o.y + o.h / 2, Math.max(o.w, o.h))) return;
        ctx.fillStyle = '#8b6b4a';
        ctx.fillRect(o.x, o.y, o.w, o.h);
        ctx.strokeStyle = '#5a4330';
        ctx.strokeRect(o.x + 0.5, o.y + 0.5, o.w - 1, o.h - 1);
        return;
      }
      if (!view(o.x, o.y, o.r + 10)) return;
      if (o.kind === 'tree') {
        ctx.fillStyle = '#00000033';
        ctx.beginPath(); ctx.arc(o.x + 5, o.y + 6, o.r, 0, 7); ctx.fill();
        ctx.fillStyle = '#2a6a2b';
        ctx.beginPath(); ctx.arc(o.x, o.y, o.r, 0, 7); ctx.fill();
        ctx.fillStyle = '#358a35';
        ctx.beginPath(); ctx.arc(o.x - o.r * 0.25, o.y - o.r * 0.25, o.r * 0.6, 0, 7); ctx.fill();
      } else {
        ctx.fillStyle = '#7c8192';
        ctx.beginPath(); ctx.arc(o.x, o.y, o.r, 0, 7); ctx.fill();
        ctx.fillStyle = '#a3a8b8';
        ctx.beginPath(); ctx.arc(o.x - o.r * 0.3, o.y - o.r * 0.3, o.r * 0.4, 0, 7); ctx.fill();
      }
    });

    if (m.flags) drawFlagsUp(ctx, m, now);
    m.chars.forEach(function (c) { if (c.alive && c.state === 'glide' && view(c.x, c.y, 120)) drawGlider(ctx, c, now); });
    if (m.bus && !m.bus.gone && view(m.bus.x, m.bus.y, 150)) drawBus(ctx, m.bus, now);

    m.puffs.forEach(function (p) {
      const k = 1 - p.t / 0.6;
      ctx.globalAlpha = 1 - k;
      for (let i = 0; i < 7; i++) {
        ctx.fillStyle = i % 2 ? '#ffffff' : p.color;
        ctx.beginPath(); ctx.arc(p.x + Math.cos(i * 0.9) * k * 34, p.y + Math.sin(i * 0.9) * k * 34, 9 * (1 - k * 0.5), 0, 7); ctx.fill();
      }
      ctx.globalAlpha = 1;
    });
    m.blasts.forEach(function (b) {
      const k = 1 - b.t / 0.4;
      ctx.fillStyle = 'rgba(255,' + Math.round(200 - 120 * k) + ',60,' + (0.7 * (1 - k)) + ')';
      ctx.beginPath(); ctx.arc(b.x, b.y, BOMB.radius * (0.4 + 0.6 * k), 0, 7); ctx.fill();
    });
    m.floats.forEach(function (f) {
      ctx.globalAlpha = Math.min(1, f.t * 2);
      ctx.fillStyle = f.shield ? '#9ad0ff' : '#ffffff';
      ctx.font = '800 15px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(f.text, f.x, f.y);
      ctx.globalAlpha = 1;
    });
    ctx.restore();

    // The storm: everything outside the circle is tinted purple.
    const s = m.storm;
    ctx.fillStyle = 'rgba(120, 50, 200, 0.33)';
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.arc(s.x - camX, s.y - camY, Math.max(0, s.r), 0, Math.PI * 2);
    ctx.fill('evenodd');
    ctx.strokeStyle = '#c99bff';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(s.x - camX, s.y - camY, Math.max(0, s.r), 0, 7); ctx.stroke();
    if (s.mode === 'wait' && s.next) {
      ctx.strokeStyle = '#ffffff88';
      ctx.setLineDash([10, 8]);
      ctx.beginPath(); ctx.arc(s.next.x - camX, s.next.y - camY, s.next.r, 0, 7); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.lineWidth = 1;
  }

  // ---------- Drawing: the heads-up display ----------

  function bar(ctx, x, y, w, h, value, color, label) {
    ctx.fillStyle = '#0d0f1acc';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w * Math.max(0, value) / 100, h);
    ctx.fillStyle = '#fff';
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label + ' ' + Math.ceil(value), x + 6, y + h / 2 + 1);
  }

  function shadowText(ctx, text, x, y, color, font) {
    ctx.font = font;
    ctx.fillStyle = '#0d0f1acc';
    ctx.fillText(text, x + 2, y + 2);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  // Where the five inventory slots sit on screen.
  const SLOT = 58, SLOT_GAP = 6, SLOTS_X = W / 2 - (SLOT * 5 + SLOT_GAP * 4) / 2, SLOTS_Y = H - SLOT - 14;

  function slotAt(x, y) {
    if (y < SLOTS_Y || y > SLOTS_Y + SLOT) return -1;
    const i = Math.floor((x - SLOTS_X) / (SLOT + SLOT_GAP));
    return i >= 0 && i < 5 && x - SLOTS_X - i * (SLOT + SLOT_GAP) <= SLOT ? i : -1;
  }

  function overSlotBar(x, y) {
    return x > SLOTS_X - 12 && x < SLOTS_X + SLOT * 5 + SLOT_GAP * 4 + 12 && y > SLOTS_Y - 12;
  }

  // drag = { from, x, y } while an item is being dragged out of a slot.
  function drawInventory(ctx, me, now, drag) {
    const size = SLOT, x0 = SLOTS_X, y0 = SLOTS_Y;
    me.inv.forEach(function (it, i) {
      const x = x0 + i * (size + SLOT_GAP);
      ctx.fillStyle = '#0d0f1acc';
      ctx.fillRect(x, y0, size, size);
      if (it && it.kind === 'gun') {
        ctx.fillStyle = RARITY[it.rarity].color + '26';
        ctx.fillRect(x, y0, size, size);
      }
      const target = drag && slotAt(drag.x, drag.y) === i && i !== drag.from;
      ctx.strokeStyle = target ? '#ffd93d' : i === me.slot ? '#ffffff' : it && it.kind === 'gun' ? RARITY[it.rarity].color : '#4a5170';
      ctx.lineWidth = i === me.slot || target ? 3 : 2;
      ctx.strokeRect(x + 1, y0 + 1, size - 2, size - 2);
      ctx.lineWidth = 1;
      if (drag && drag.from === i) {
        ctx.fillStyle = '#9aa1c0';
        ctx.font = '700 10px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText('…', x + size / 2, y0 + 22);
        return;
      }
      ctx.fillStyle = '#9aa1c0';
      ctx.font = '700 10px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(i + 1, x + 5, y0 + 4);
      ctx.textAlign = 'center';
      if (!it) {
        if (i === me.slot) ctx.fillText('PICKAXE', x + size / 2, y0 + 25);
        return;
      }
      ctx.fillStyle = '#eef0fa';
      ctx.font = '700 11px system-ui, sans-serif';
      if (it.kind === 'gun') {
        drawGun(ctx, it.gun, it.rarity, x + size / 2, y0 + 24, 0, it.gun === 'sniper' ? 0.62 : it.gun === 'pistol' ? 1.1 : 0.8, true);
        ctx.fillStyle = '#eef0fa';
        ctx.font = '700 11px system-ui, sans-serif';
        ctx.fillText(it.mag + ' / ' + GUNS[it.gun].mag, x + size / 2, y0 + 42);
      } else {
        drawItem(ctx, it.item, x + size / 2, y0 + 25, 1.2, now);
        ctx.fillStyle = '#eef0fa';
        ctx.font = '700 11px system-ui, sans-serif';
        ctx.fillText('×' + it.count, x + size / 2 + 18, y0 + 42);
      }
    });
    return y0;
  }

  function drawMiniMap(ctx, m, mapPic) {
    const me = m.human, s = m.storm, ms = 150, mx = W - ms - 14, my = H - ms - 14, k = ms / MAP;
    ctx.drawImage(mapPic, mx, my, ms, ms);
    ctx.save();
    ctx.beginPath(); ctx.rect(mx, my, ms, ms); ctx.clip();
    ctx.fillStyle = 'rgba(120, 50, 200, 0.45)';
    ctx.beginPath(); ctx.rect(mx, my, ms, ms); ctx.arc(mx + s.x * k, my + s.y * k, Math.max(0, s.r * k), 0, 7); ctx.fill('evenodd');
    if (s.next && s.mode !== 'done') {
      ctx.strokeStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(mx + s.next.x * k, my + s.next.y * k, s.next.r * k, 0, 7); ctx.stroke();
    }
    const bus = m.bus;
    if (bus && !bus.gone) {
      ctx.strokeStyle = '#ffd93d';
      ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.moveTo(mx + bus.sx * k, my + bus.sy * k); ctx.lineTo(mx + bus.ex * k, my + bus.ey * k); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#4da3ff';
      ctx.beginPath(); ctx.arc(mx + bus.x * k, my + bus.y * k, 4, 0, 7); ctx.fill();
    }
    if (m.flags) {
      m.chars.forEach(function (c) {
        if (c.team !== me.team || c === me || !onGround(c)) return;
        ctx.fillStyle = TEAMS[c.team].color;
        ctx.beginPath(); ctx.arc(mx + c.x * k, my + c.y * k, 2.2, 0, 7); ctx.fill();
      });
      ['blue', 'red'].forEach(function (team) {
        const f = m.flags[team];
        ctx.strokeStyle = TEAMS[team].color;
        ctx.beginPath(); ctx.arc(mx + f.base.x * k, my + f.base.y * k, 6, 0, 7); ctx.stroke();
        ctx.fillStyle = TEAMS[team].color;
        ctx.fillRect(mx + f.x * k - 1, my + f.y * k - 9, 2, 9);
        ctx.fillRect(mx + f.x * k + 1, my + f.y * k - 9, 6, 4);
      });
    }
    ctx.fillStyle = '#ffd93d';
    ctx.strokeStyle = '#14162a';
    ctx.beginPath(); ctx.arc(mx + me.x * k, my + me.y * k, 4, 0, 7); ctx.fill(); ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = '#eef0fa';
    ctx.strokeRect(mx + 0.5, my + 0.5, ms, ms);
  }

  function drawLeaderboard(ctx, m) {
    const top = m.standings(), me = m.human, x = W - 214, w = 200;
    const rows = top.slice(0, 5);
    const mine = rows.indexOf(me) < 0;
    const h = 30 + rows.length * 22 + (mine ? 24 : 0);
    ctx.fillStyle = '#0d0f1acc';
    ctx.fillRect(x, 12, w, h);
    ctx.strokeStyle = '#ffd93d';
    ctx.strokeRect(x + 0.5, 12.5, w, h);
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffd93d';
    ctx.font = '800 13px system-ui, sans-serif';
    ctx.fillText('MOST ELIMINATIONS', x + 10, 20);
    function row(c, rank, y) {
      ctx.fillStyle = c === me ? '#ffd93d' : '#eef0fa';
      ctx.font = (c === me ? '800' : '600') + ' 13px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(rank + '.', x + 10, y);
      ctx.fillStyle = c.color;
      ctx.beginPath(); ctx.arc(x + 36, y + 7, 5, 0, 7); ctx.fill();
      ctx.fillStyle = c === me ? '#ffd93d' : '#eef0fa';
      ctx.fillText(c === me ? c.name + ' (you)' : c.name, x + 46, y, 110);
      ctx.textAlign = 'right';
      ctx.fillText(c.kills, x + w - 10, y);
    }
    rows.forEach(function (c, i) { row(c, m.rankOf(c), 42 + i * 22); });
    if (mine) row(me, m.rankOf(me), 46 + rows.length * 22);
  }

  // Arrows at the screen edge pointing to things that are off screen.
  function drawPointer(ctx, x, y, color, label) {
    const pad = 40;
    if (x > pad && x < W - pad && y > pad && y < H - pad) return;
    const cx = W / 2, cy = H / 2, dx = x - cx, dy = y - cy;
    const k = Math.min((W / 2 - pad) / Math.abs(dx || 0.01), (H / 2 - pad) / Math.abs(dy || 0.01));
    const px = cx + dx * k, py = cy + dy * k, a = Math.atan2(dy, dx);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(a);
    ctx.fillStyle = color;
    ctx.strokeStyle = '#14162a';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(-8, -12); ctx.lineTo(-8, 12); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    shadowText(ctx, label, clamp(px - Math.cos(a) * 46, 50, W - 50), clamp(py - Math.sin(a) * 26, 20, H - 20), color, '800 12px system-ui, sans-serif');
  }

  function drawFlagHud(ctx, m, cam) {
    const me = m.human, mine = m.flags[me.team], theirs = m.flags.red, sc = m.score;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    shadowText(ctx, KG.fmtTime(Math.ceil(m.clock)).replace(/\.\d$/, ''), W / 2, 8, m.clock < 30 ? '#ff8a80' : '#ffffff', '900 24px system-ui, sans-serif');
    ctx.font = '900 20px system-ui, sans-serif';
    const left = 'BLUE ' + sc.blue, right = sc.red + ' RED';
    shadowText(ctx, left, W / 2 - 18 - ctx.measureText(left).width / 2, 38, TEAMS.blue.color, '900 20px system-ui, sans-serif');
    shadowText(ctx, '–', W / 2, 38, '#eef0fa', '900 20px system-ui, sans-serif');
    shadowText(ctx, right, W / 2 + 18 + ctx.measureText(right).width / 2, 38, TEAMS.red.color, '900 20px system-ui, sans-serif');

    const ours = mine.carrier ? 'Your flag: taken by ' + mine.carrier.name + '!' : mine.home ? 'Your flag: safe' : 'Your flag: dropped, touch it to send it home';
    const tgt = theirs.carrier === me ? 'You have their flag!' : theirs.carrier ? 'Their flag: ' + theirs.carrier.name + ' has it' : theirs.home ? 'Their flag: at the Red base' : 'Their flag: dropped';
    shadowText(ctx, ours + '   ·   ' + tgt, W / 2, 66, '#eef0fa', '700 13px system-ui, sans-serif');
    if (theirs.carrier === me) shadowText(ctx, 'Run it back to your Blue base!', W / 2, 92, '#ffd93d', '900 24px system-ui, sans-serif');

    if (!cam || !onGround(me)) return;
    if (theirs.carrier === me) drawPointer(ctx, mine.base.x - cam.x, mine.base.y - cam.y, TEAMS.blue.color, 'Your base');
    else if (theirs.carrier !== me) drawPointer(ctx, theirs.x - cam.x, theirs.y - cam.y, TEAMS.red.color, 'Red flag');
    if (!mine.home) drawPointer(ctx, mine.x - cam.x, mine.y - cam.y, TEAMS.blue.color, 'Your flag');
  }

  function drawHud(ctx, m, mapPic, prompt, now, drag, cam) {
    const me = m.human, s = m.storm;
    ctx.textBaseline = 'top';

    if (me.state === 'bus') {
      ctx.textAlign = 'center';
      shadowText(ctx, 'Press SPACE to jump out!', W / 2, 120, '#ffd93d', '900 34px system-ui, sans-serif');
      shadowText(ctx, 'The yellow line on the map shows where the bus flies.', W / 2, 162, '#eef0fa', '700 15px system-ui, sans-serif');
    } else if (me.state === 'glide') {
      ctx.textAlign = 'center';
      shadowText(ctx, 'Steer with W A S D · landing in ' + Math.ceil(me.glideT), W / 2, 120, '#eef0fa', '800 22px system-ui, sans-serif');
    } else if (!me.alive && m.mode !== 'solo') {
      ctx.textAlign = 'center';
      shadowText(ctx, 'Eliminated by ' + me.beatenBy, W / 2, 170, '#ff8a80', '900 30px system-ui, sans-serif');
      shadowText(ctx, 'Back in ' + Math.max(1, Math.ceil(me.respawnT)) + '…' + (m.mode === 'ctf' ? ' at your base' : ''), W / 2, 210, '#eef0fa', '800 20px system-ui, sans-serif');
    }

    if (me.state === 'ground' || me.state === 'out') {
      bar(ctx, 16, H - 58, 220, 16, me.shield, '#4da3ff', 'Shield');
      bar(ctx, 16, H - 38, 220, 22, me.hp, me.hp > 30 ? '#4cd97b' : '#ff5d5d', 'Health');
      const y0 = drawInventory(ctx, me, now, drag);
      const held = me.inv[me.slot];
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.font = '700 13px system-ui, sans-serif';
      let status = held ? itemName(held) : 'Pickaxe';
      if (me.reloadT > 0) status = 'Reloading…';
      if (me.useT > 0) status = 'Using ' + ITEMS[me.useFor.item].name + '…';
      if (me.protectT > 0) status = 'Spawn shield: ' + Math.ceil(me.protectT);
      ctx.fillStyle = held && held.kind === 'gun' && me.reloadT <= 0 ? RARITY[held.rarity].color : '#eef0fa';
      ctx.fillText(status, W / 2, y0 - 6);
      if (prompt) {
        ctx.fillStyle = '#ffd93d';
        ctx.font = '700 15px system-ui, sans-serif';
        ctx.fillText(prompt, W / 2, y0 - 30);
      }
    }

    // Top: match status
    ctx.textBaseline = 'top';
    if (m.mode === 'ctf') {
      drawFlagHud(ctx, m, cam);
    } else if (m.mode === 'rumble') {
      ctx.textAlign = 'center';
      shadowText(ctx, KG.fmtTime(Math.ceil(m.clock)).replace(/\.\d$/, ''), W / 2, 10, m.clock < 30 ? '#ff8a80' : '#ffffff', '900 26px system-ui, sans-serif');
      shadowText(ctx, '⚔️ ' + me.kills + '  ·  eliminated ' + me.deaths + 'x', W / 2, 40, '#eef0fa', '700 13px system-ui, sans-serif');
      drawLeaderboard(ctx, m);
    } else {
      ctx.textAlign = 'right';
      shadowText(ctx, '👤 ' + m.aliveCount() + ' left   ⚔️ ' + me.kills, W - 16, 12, '#ffffff', '800 16px system-ui, sans-serif');
      const secs = Math.max(0, Math.ceil(s.t));
      shadowText(ctx, s.mode === 'wait' ? 'Storm shrinks in ' + KG.fmtTime(secs).replace(/\.\d$/, '') : s.mode === 'shrink' ? 'Storm is closing in!' : 'Final storm',
        W - 16, 34, '#e0c2ff', '700 13px system-ui, sans-serif');
    }
    if (onGround(me) && Math.hypot(me.x - s.x, me.y - s.y) > s.r) {
      ctx.textAlign = 'center';
      shadowText(ctx, 'You are in the storm! Get inside the circle.', W / 2, 66, '#e0b3ff', '800 18px system-ui, sans-serif');
    }

    // Feed
    ctx.textAlign = 'left';
    ctx.font = '600 13px system-ui, sans-serif';
    m.feed.forEach(function (f, i) {
      ctx.globalAlpha = Math.min(1, f.t);
      ctx.fillStyle = '#0d0f1a99';
      const w = ctx.measureText(f.text).width + 12;
      ctx.fillRect(12, 12 + i * 22, w, 20);
      ctx.fillStyle = '#eef0fa';
      ctx.fillText(f.text, 18, 15 + i * 22);
      ctx.globalAlpha = 1;
    });
    drawMiniMap(ctx, m, mapPic);
  }

  // ---------- The game ----------

  function start(root, session) {
    const h = KG.h, store = KG.store, input = KG.input;
    const stage = KG.stage(root, 'Storm Drop', session.exit);
    const ctx = stage.ctx, canvas = stage.canvas;
    const me = session.p1;
    let mode = 'menu';          // menu | play | done
    let gameMode = 'solo', level = 'medium', size = 20;
    let match = null, mapPic = null;
    const mouse = { x: W / 2, y: H / 2, down: false, hit: false, usedAt: -99 };
    let wheel = 0, clock = 0;
    let drag = null;            // { from, x, y } while dragging an item out of a slot
    let pending = { slot: -1, swap: null, dropSlot: -1 };
    const cam = { x: MAP / 2 - W / 2, y: MAP / 2 - H / 2 };
    // Playing together: the other laptop's player (session.p2) joins the match, with their own view.
    const net = KG.net && KG.net.role === 'host' ? KG.net : null;
    const cam2 = { x: cam.x, y: cam.y };
    if (net) {
      net.ownSounds = true;
      net.show(drawMate);
      net.onstatus = function () { if (mode === 'menu') showMenu(); };
    }

    function bests() {
      const s = store.data.stats[me.id];
      return (s && s.games.royale && s.games.royale.best) || {};
    }

    function choice(options, current, set) {
      const box = h('div', { class: 'row' });
      function paint() {
        box.replaceChildren.apply(box, options.map(function (o) {
          return h('button', { class: 'btn' + (current() === o[0] ? ' primary' : ''), onclick: function () { set(o[0]); paint(); } }, o[1]);
        }));
      }
      paint();
      return box;
    }

    function showMenu() {
      mode = 'menu';
      stage.hint.textContent = '';
      const b = bests();
      const about = h('p', { class: 'muted' });
      function explain() {
        about.textContent = {
          solo: 'Jump out of the flying bus, land anywhere, loot chests and be the last one standing as the storm closes in.',
          rumble: 'Four minutes. Everyone comes back 3 seconds after being eliminated. Most eliminations when time runs out wins.',
          ctf: 'You and your bot teammates are Blue. Cross to the Red half, grab their flag and carry it back to your base. ' +
            'If you are eliminated you come back near your flag. Most captures in 3 minutes wins.'
        }[gameMode];
      }
      explain();
      stage.show(KG.panel('Storm Drop',
        h('h3', null, 'Game mode'),
        choice([['solo', 'Last one standing'], ['rumble', 'Respawn rumble'], ['ctf', 'Capture the flag']], function () { return gameMode; },
          function (v) { gameMode = v; explain(); }),
        about,
        h('h3', null, 'Match size'),
        choice([[10, '10 players (5 vs 5 in capture the flag)'], [20, '20 players (10 vs 10)']], function () { return size; }, function (v) { size = v; }),
        h('p', { class: 'muted' }, 'Best finish: ' + (b.place ? '#' + b.place : 'none yet') + ' · Most eliminations in one match: ' +
          Math.max(b.elims || 0, b.rumbleKills || 0) + ' · Most flag captures: ' + (b.captures || 0)),
        net ? h('p', null, net.connected ? session.p2.name + ' plays too, from their laptop' + (gameMode === 'ctf' ? ', on your team.' : '.')
          : 'Waiting for ' + net.mate + ' to connect. Start now to play alone.') : null,
        h('h3', null, 'Bot skill'),
        ['easy', 'medium', 'hard'].map(function (lv) {
          return h('button', {
            class: 'btn' + (lv === 'medium' ? ' primary' : ''),
            onclick: function () { level = lv; begin(); }
          }, 'Play against ' + lv + ' bots');
        }),
        h('p', { class: 'muted' }, 'Move with W A S D or the arrow keys · aim with the mouse · click (or Action 1) to fire · ' +
          'E (or Action 2) opens chests and picks up · 1–5, Q or the mouse wheel switch slots · R reloads · Space jumps out of the bus · ' +
          'drag an item out of your slots (or press X) to drop it, or onto another slot to swap.')));
    }

    function begin() {
      const mate = net && net.connected && session.p2 ? session.p2 : null;
      match = new Match({ mode: gameMode, bots: size - 1 - (mate ? 1 : 0), level: level, name: me.name, color: me.color,
        mate: mate ? { name: mate.name, color: mate.color } : null });
      match.human.avatar = me.avatar;
      if (mate) match.mate.avatar = mate.avatar;
      mapPic = drawMapPicture(match.island, 150);
      mode = 'play';
      stage.hide();
      stage.hint.textContent = 'Esc: menu';
      KG.sound('go');
    }

    function showPause() {
      stage.show(KG.panel('Paused',
        h('button', { class: 'btn primary', onclick: function () { stage.hide(); } }, 'Keep playing'),
        h('button', { class: 'btn', onclick: showMenu }, 'Leave this match')));
    }

    function finish() {
      if (match.mode === 'ctf') { finishFlags(); return; }
      mode = 'done';
      const you = match.human, won = match.winner === you;
      const rumble = match.mode === 'rumble';
      const place = rumble ? match.rankOf(you) : won ? 1 : you.place;
      const points = {};
      points[me.id] = won ? { easy: 1, medium: 2, hard: 3 }[level] : place <= 3 && level !== 'easy' ? 1 : 0;
      const notes = [];
      if (!rumble && store.setBest(me.id, 'royale', 'place', place, true)) notes.push('Best finish yet!');
      if (you.kills > 0 && store.setBest(me.id, 'royale', rumble ? 'rumbleKills' : 'elims', you.kills, false)) notes.push('Most eliminations yet!');
      const elims = you.kills + (you.kills === 1 ? ' elimination' : ' eliminations');
      store.recordResult({
        game: 'royale', players: [me.id], winner: won ? me.id : null, points: points,
        note: (rumble ? 'Rumble: #' : '#') + place + ' of ' + size + ' · ' + elims + ' (' + level + ' bots)'
      });
      KG.sound(won ? 'win' : 'lose');
      if (points[me.id]) notes.push('+' + points[me.id] + ' rivalry ' + (points[me.id] === 1 ? 'point' : 'points'));

      let title, detail;
      if (rumble) {
        const top = match.standings()[0];
        title = won ? '🏆 You win with the most eliminations!' : match.winner ? match.winner.name + ' wins the rumble' : 'Tied for the most eliminations!';
        detail = 'You finished #' + place + ' with ' + elims + ' · eliminated ' + you.deaths + (you.deaths === 1 ? ' time' : ' times') +
          (won ? '' : ' · top score ' + top.kills);
      } else {
        title = won ? '🏆 #1 Victory!' : 'Eliminated: #' + place + ' of ' + size;
        detail = elims + ' · survived ' + KG.fmtTime(match.time) + (won ? '' : ' · out by ' + you.beatenBy);
      }
      stage.show(KG.panel(title,
        h('p', null, detail),
        mateLine(),
        notes.length ? h('p', { class: 'big-medal' }, notes.join(' ')) : null,
        h('button', { class: 'btn primary', onclick: begin }, 'Play again'),
        h('button', { class: 'btn', onclick: showMenu }, 'Change settings')));
    }

    // How the other laptop's player did, for the results box (both laptops see it).
    function mateLine() {
      const m = match.mate;
      if (!m) return null;
      const elims = m.kills + (m.kills === 1 ? ' elimination' : ' eliminations');
      const place = match.mode === 'rumble' ? match.rankOf(m) : match.winner === m ? 1 : m.place;
      return h('p', null, match.mode === 'ctf' ? m.name + ': ' + m.captures + (m.captures === 1 ? ' flag' : ' flags') + ' · ' + elims
        : m.name + ': ' + (match.winner === m ? '🏆 #1' : '#' + place) + ' · ' + elims);
    }

    function finishFlags() {
      mode = 'done';
      const you = match.human, sc = match.score, won = match.winnerTeam === 'blue';
      const points = {};
      points[me.id] = won ? { easy: 1, medium: 2, hard: 3 }[level] : 0;
      const notes = [];
      if (you.captures > 0 && store.setBest(me.id, 'royale', 'captures', you.captures, false)) notes.push('Most captures yet!');
      if (points[me.id]) notes.push('+' + points[me.id] + ' rivalry ' + (points[me.id] === 1 ? 'point' : 'points'));
      store.recordResult({
        game: 'royale', players: [me.id], winner: won ? me.id : null, points: points,
        note: 'Capture the flag: Blue ' + sc.blue + ' – ' + sc.red + ' Red · you captured ' + you.captures + ' (' + level + ' bots)'
      });
      KG.sound(won ? 'win' : 'lose');
      const title = won ? '🏆 Blue team wins ' + sc.blue + '–' + sc.red + '!' : match.winnerTeam ? 'Red team wins ' + sc.red + '–' + sc.blue : 'It’s a draw, ' + sc.blue + '–' + sc.red + '!';
      stage.show(KG.panel(title,
        h('p', null, 'You captured ' + you.captures + (you.captures === 1 ? ' flag' : ' flags') + ' · ' +
          you.kills + (you.kills === 1 ? ' elimination' : ' eliminations') + ' · eliminated ' + you.deaths + (you.deaths === 1 ? ' time' : ' times')),
        mateLine(),
        notes.length ? h('p', { class: 'big-medal' }, notes.join(' ')) : null,
        h('button', { class: 'btn primary', onclick: begin }, 'Play again'),
        h('button', { class: 'btn', onclick: showMenu }, 'Change settings')));
    }

    // ----- Mouse and keys -----

    function toCanvas(e) {
      const box = canvas.getBoundingClientRect();
      return { x: (e.clientX - box.left) / box.width * W, y: (e.clientY - box.top) / box.height * H };
    }
    function onMove(e) {
      const p = toCanvas(e);
      mouse.x = p.x;
      mouse.y = p.y;
      mouse.usedAt = clock;
      if (drag) { drag.x = p.x; drag.y = p.y; }
      const hover = mode === 'play' && match && onGround(match.human) ? slotAt(p.x, p.y) : -1;
      canvas.style.cursor = drag ? 'grabbing' : hover >= 0 && match.human.inv[hover] ? 'grab' : 'crosshair';
    }
    function onDown(e) {
      if (e.button !== 0) return;
      onMove(e);
      const i = mode === 'play' && match && onGround(match.human) ? slotAt(mouse.x, mouse.y) : -1;
      if (i >= 0) {
        // Clicking the bar never fires; it selects or starts a drag.
        if (match.human.inv[i]) drag = { from: i, x: mouse.x, y: mouse.y };
        else pending.slot = i;
        return;
      }
      mouse.down = mouse.hit = true;
    }
    function onUp(e) {
      mouse.down = false;
      if (!drag) return;
      if (e && e.target === canvas) onMove(e);
      const to = slotAt(drag.x, drag.y);
      if (to === drag.from) pending.slot = to;
      else if (to >= 0) pending.swap = [drag.from, to];
      else if (!overSlotBar(drag.x, drag.y)) pending.dropSlot = drag.from;
      drag = null;
      canvas.style.cursor = 'crosshair';
    }
    function onWheel(e) {
      if (mode !== 'play') return;
      e.preventDefault();
      wheel += e.deltaY > 0 ? 1 : -1;
    }
    function onKey(e) {
      if (mode === 'play' && e.code === 'Space' && !/^(INPUT|BUTTON)$/.test(e.target.tagName)) e.preventDefault();   // no page scrolling
    }
    canvas.addEventListener('mousemove', onMove);
    canvas.addEventListener('mousedown', onDown);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('keydown', onKey);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.style.cursor = 'crosshair';

    // ----- Loop -----

    function readInput() {
      const inp = blankInput(), you = match.human;
      const any = input.localHeld;
      inp.mx = (any('right') ? 1 : 0) - (any('left') ? 1 : 0);
      inp.my = (any('down') ? 1 : 0) - (any('up') ? 1 : 0);
      inp.fire = input.localHeld('a1') || mouse.down;
      inp.fireHit = input.localHit('a1') || mouse.hit;
      inp.interact = input.localHit('a2') || input.keyHit('KeyE');
      inp.reload = input.keyHit('KeyR');
      inp.jump = input.keyHit('Space');
      for (let i = 0; i < 5; i++) if (input.keyHit('Digit' + (i + 1))) inp.slot = i;
      if (input.keyHit('KeyX')) inp.dropSlot = you.slot;
      if (pending.slot >= 0) inp.slot = pending.slot;
      if (pending.swap) inp.swap = pending.swap;
      if (pending.dropSlot >= 0) inp.dropSlot = pending.dropSlot;
      pending = { slot: -1, swap: null, dropSlot: -1 };
      inp.cycle = (input.keyHit('KeyQ') ? 1 : 0) + Math.sign(wheel);
      wheel = 0;
      mouse.hit = false;

      if (clock - mouse.usedAt < 3) {
        inp.aimX = mouse.x + cam.x;
        inp.aimY = mouse.y + cam.y;
      } else autoAim(inp, you);
      return inp;
    }

    // Keyboard only: aim at the closest enemy in sight, or the way you are walking.
    function autoAim(inp, you) {
      let target = null, best = 420;
      match.chars.forEach(function (c) {
        const d = dist(c, you);
        const friend = you.team && c.team === you.team;
        if (c !== you && !friend && onGround(c) && d < best && match.island.clearLine(you.x, you.y, c.x, c.y)) { target = c; best = d; }
      });
      inp.aimX = target ? target.x : you.x + you.face.x * 200;
      inp.aimY = target ? target.y : you.y + you.face.y * 200;
    }

    // The other laptop's keys and mouse (js/net.js), with the same controls as here.
    function readMate() {
      const r = net.remote, inp = blankInput(), m = match.mate, c = store.data.settings.controls;
      const on = function (a) { return !!(r.down[c.p1[a]] || r.down[c.p2[a]]); };
      const hit = function (a) { return !!(r.hits[c.p1[a]] || r.hits[c.p2[a]]); };
      inp.mx = (on('right') ? 1 : 0) - (on('left') ? 1 : 0);
      inp.my = (on('down') ? 1 : 0) - (on('up') ? 1 : 0);
      const bar = onGround(m) ? slotAt(r.mouse.x, r.mouse.y) : -1;   // clicking the slot bar picks a slot, never fires
      if (r.hits.Mouse0 && bar >= 0) inp.slot = bar;
      inp.fire = on('a1') || (!!r.down.Mouse0 && bar < 0);
      inp.fireHit = hit('a1') || (!!r.hits.Mouse0 && bar < 0);
      inp.interact = hit('a2') || !!r.hits.KeyE;
      inp.reload = !!r.hits.KeyR;
      inp.jump = !!r.hits.Space;
      for (let i = 0; i < 5; i++) if (r.hits['Digit' + (i + 1)]) inp.slot = i;
      if (r.hits.KeyX) inp.dropSlot = m.slot;
      inp.cycle = (r.hits.KeyQ ? 1 : 0) + Math.sign(r.wheel);
      r.wheel = 0;
      if (performance.now() - r.mouse.at < 3000) { inp.aimX = r.mouse.x + cam2.x; inp.aimY = r.mouse.y + cam2.y; } else autoAim(inp, m);
      return inp;
    }

    function promptText() {
      const you = match.human, island = match.island;
      if (!onGround(you)) return '';
      if (island.chests.some(function (ch) { return !ch.open && dist(ch, you) < 52; })) return 'E: open chest';
      let best = null, bestD = 46;
      island.loot.forEach(function (l) { const d = dist(l, you); if (d < bestD) { best = l; bestD = d; } });
      return best ? 'E: pick up ' + itemName(best.item) + (you.inv.indexOf(null) < 0 ? ' (swaps with what you hold)' : '') : '';
    }

    function update(dt) {
      clock += dt;
      if (mode !== 'play') return;
      if (stage.open) {
        if (input.keyHit('Escape')) stage.hide();
        return;
      }
      if (input.keyHit('Escape')) { showPause(); return; }

      match.step(dt, readInput(), match.mate && net ? readMate() : null);
      const you = match.human, played = {}, heard = {};
      match.events.forEach(function (e) {
        const name = { ouch: 'hit', elim: 'die', capture: 'win' }[e.name] || e.name;
        // Each laptop hears what happens near its own player.
        if (match.mate && net && !heard[e.name] && (e.name === 'capture' || Math.hypot(e.x - match.mate.x, e.y - match.mate.y) <= 650)) {
          heard[e.name] = true;
          net.soundTo(name);
        }
        if (played[e.name] || (e.name !== 'capture' && Math.hypot(e.x - you.x, e.y - you.y) > 650)) return;
        played[e.name] = true;
        KG.sound(name);
      });
      if (match.over) finish();
    }

    function draw() {
      if (!match) {
        ctx.fillStyle = '#2f6aa3';
        ctx.fillRect(0, 0, W, H);
        return;
      }
      const you = match.human;
      const watch = !you.alive && match.mate && match.mate.alive ? match.mate : you;   // out: watch your mate
      const focus = you.state === 'bus' ? match.bus : watch;
      cam.x = clamp(focus.x - W / 2, -200, MAP - W + 200);
      cam.y = clamp(focus.y - H / 2, -200, MAP - H + 200);
      drawWorld(ctx, match, cam.x, cam.y, clock);
      if (drag && !onGround(you)) drag = null;
      drawHud(ctx, match, mapPic, mode === 'play' ? promptText() : '', clock, drag, cam);
      if (drag && you.inv[drag.from]) {
        const it = you.inv[drag.from];
        ctx.globalAlpha = 0.9;
        if (it.kind === 'gun') drawGun(ctx, it.gun, it.rarity, drag.x, drag.y, 0, 0.9, true);
        else drawItem(ctx, it.item, drag.x, drag.y, 1.3, clock);
        ctx.globalAlpha = 1;
        if (!overSlotBar(drag.x, drag.y)) {
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          shadowText(ctx, 'Let go to drop', drag.x, drag.y - 22, '#ffd93d', '800 14px system-ui, sans-serif');
        }
      }
    }

    // The other laptop's own view of the match, drawn here and sent as its picture.
    function drawMate(g) {
      const m = match && match.mate;
      if (!m || mode === 'menu') { g.drawImage(canvas, 0, 0, W, H); return; }
      const real = match.human;
      const focus = m.state === 'bus' ? match.bus : !m.alive && real.alive ? real : m;
      cam2.x = clamp(focus.x - W / 2, -200, MAP - W + 200);
      cam2.y = clamp(focus.y - H / 2, -200, MAP - H + 200);
      match.human = m;   // the drawing code shows "you" as match.human
      try {
        drawWorld(g, match, cam2.x, cam2.y, clock);
        drawHud(g, match, mapPic, mode === 'play' ? promptText() : '', clock, null, cam2);
      } finally { match.human = real; }
    }

    input.enable(true);
    const stopLoop = KG.loop(update, draw);
    showMenu();
    return function () {
      if (net) { net.ownSounds = false; net.onstatus = null; }
      stopLoop();
      input.enable(false);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('keydown', onKey);
    };
  }

  KG.game('royale').start = start;
  KG.royale = { Match: Match, botInput: botInput, drawWorld: drawWorld, drawHud: drawHud, slotAt: slotAt, MAP: MAP };
})();
