// Gas Rush, part 1: the map, the rules and the bots. No drawing in here.
(function () {
  'use strict';

  const KG = window.KG;
  const T = 32, N = 200, MAP = T * N, R = 14, SPEED = 210;
  const SLOTS = 5, STACK = 3, MAX = 100;        // 100 health + 100 shield = 200
  const GRASS = 0, WALL = 1, TREE = 2, ROCK = 3, FLOOR = 4, ROAD = 5, WINDOW = 6;   // you can see and shoot through windows, not walk
  // Duo and squad: at 0 health you are knocked with this much extra, and crawl at this speed until a teammate revives you.
  const KNOCK_HP = 300, CRAWL = 0.35, REVIVE_TIME = 5, REVIVE_HP = 30, REVIVE_REACH = 60;
  const MODES = { solo: 1, mystery: 1, duo: 2, squad: 4, ctf: 1 };   // team size
  const PLANE_SPEED = 430, DROP_TIME = 3, DROP_SPEED = 420;
  const CTF_TIME = 180, CTF_BASE = 1300, RESPAWN = 3, PROTECT = 2.5, FLAG_HOME = 20, REFILL = 45;

  const RARITY = [
    { name: 'Common', color: '#c3c8d8', mult: 1, weight: 40 },
    { name: 'Uncommon', color: '#52d273', mult: 1.15, weight: 28 },
    { name: 'Rare', color: '#4da3ff', mult: 1.3, weight: 18 },
    { name: 'Epic', color: '#b76bff', mult: 1.5, weight: 10 },
    { name: 'Legendary', color: '#ffb020', mult: 1.75, weight: 4 }
  ];
  // rate: seconds between shots. keep: distance bots like to fight from.
  const GUNS = {
    shotgun: { name: 'Shotgun', dmg: 7, pellets: 9, rate: 0.9, mag: 5, reload: 2, spread: 0.3, speed: 1000, range: 330, keep: 130 },
    machine: { name: 'Machine gun', dmg: 7, rate: 0.09, mag: 40, reload: 2.3, spread: 0.15, speed: 1050, range: 600, keep: 240 },
    ranger: { name: 'Ranger rifle', dmg: 15, rate: 0.22, mag: 24, reload: 1.8, spread: 0.045, speed: 1250, range: 850, keep: 360 },
    sniper: { name: 'Sniper', dmg: 75, rate: 1.3, mag: 3, reload: 2.6, spread: 0.008, speed: 2000, range: 1500, keep: 520 },
    // Very fast, sprays a lot, and slows you down while firing.
    minigun: { name: 'Minigun', dmg: 5, rate: 0.04, mag: 120, reload: 3.6, spread: 0.2, speed: 1100, range: 520, keep: 220 }
  };
  const GUN_POOL = ['shotgun', 'shotgun', 'machine', 'machine', 'ranger', 'ranger', 'sniper', 'minigun'];
  const ITEMS = {
    grenade: { name: 'Grenade' },
    medkit: { name: 'Medkit', use: 3 },
    shield: { name: 'Shield pot', use: 2, gives: 50 }
  };
  const GRENADE = { dmg: 85, radius: 130, reach: 420, flight: 0.6, fuse: 0.9 };
  const FIST = { dmg: 20, rate: 0.4, reach: 34 };
  const GAS_START = 4600;
  const GAS = [   // calm seconds, closing seconds, size it closes to, damage per second
    { wait: 40, close: 35, r: 2300, dps: 2 },
    { wait: 25, close: 30, r: 1300, dps: 4 },
    { wait: 25, close: 25, r: 700, dps: 7 },
    { wait: 20, close: 20, r: 320, dps: 10 },
    { wait: 15, close: 20, r: 0, dps: 15 }
  ];
  const CTF_GAS = [{ wait: 45, close: 45, r: 1900, dps: 5 }];
  const SKILLS = {
    easy: { name: 'Easy', aim: 0.36, react: 1, think: 0.45, sight: 380, trigger: 0.4, points: 1 },
    normal: { name: 'Normal', aim: 0.24, react: 0.65, think: 0.32, sight: 430, trigger: 0.55, points: 2 },
    hard: { name: 'Hard', aim: 0.15, react: 0.4, think: 0.22, sight: 480, trigger: 0.7, points: 3 },
    expert: { name: 'Expert', aim: 0.09, react: 0.25, think: 0.16, sight: 540, trigger: 0.85, points: 3 }
  };
  const TEAMS = { blue: { name: 'Blue', color: '#4da3ff' }, red: { name: 'Red', color: '#ff5d5d' } };
  const NAMES = ['Rocket', 'Mochi', 'Blitz', 'Pepper', 'Comet', 'Tango', 'Nacho', 'Frost', 'Zigzag', 'Cobra', 'Biscuit', 'Storm', 'Panda',
    'Viper', 'Pickle', 'Ninja', 'Orbit', 'Spark', 'Yeti', 'Falcon', 'Noodle', 'Shadow', 'Taco', 'Wolf', 'Glitch'];
  const COLORS = ['#e57373', '#f0a35e', '#e6d36a', '#81c784', '#4fc3f7', '#7986cb', '#ba68c8', '#f06292', '#a1887f', '#90a4ae'];
  const TOWNS = ['Pebble Port', 'Maple Mile', 'Sunny Stacks', 'Copper Corner', 'Center City', 'Windy Wharf', 'Foggy Flats', 'Berry Bay', 'Hilltop Homes'];

  function rand(a, b) { return a + Math.random() * (b - a); }
  function int(a, b) { return Math.floor(rand(a, b + 1)); }
  function pick(l) { return l[Math.floor(Math.random() * l.length)]; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
  function ground(c) { return c.alive && c.state === 'ground'; }
  function other(team) { return team === 'blue' ? 'red' : 'blue'; }
  function mid(i) { return (i + 0.5) * T; }
  function shuffle(list) {
    for (let i = list.length - 1; i > 0; i--) { const j = int(0, i), t = list[i]; list[i] = list[j]; list[j] = t; }
    return list;
  }

  function rollRarity(lucky) {
    let roll = Math.random() * 100, i = 0;
    while (i < 4 && roll >= RARITY[i].weight) { roll -= RARITY[i].weight; i++; }
    return Math.min(4, i + (lucky && Math.random() < 0.45 ? 1 : 0));
  }
  function makeGun(type, rarity) { return { kind: 'gun', type: type, rarity: rarity, mag: GUNS[type].mag }; }
  // only: in mystery mode, the one gun type this round has (and no grenades).
  function randomGun(lucky, only) { return makeGun(only || pick(GUN_POOL), rollRarity(lucky)); }
  function randomItem(lucky, only) {
    const r = only ? 0.35 + Math.random() * 0.65 : Math.random();
    if (r < 0.35) return { kind: 'item', type: 'grenade', rarity: rollRarity(lucky), count: int(1, 2) };
    if (r < 0.55) return { kind: 'item', type: 'medkit', rarity: 0, count: 1 };
    return { kind: 'item', type: 'shield', rarity: 0, count: int(1, 2) };
  }
  function itemName(it) {
    if (it.kind === 'gun') return RARITY[it.rarity].name + ' ' + GUNS[it.type].name;
    return (it.type === 'grenade' ? RARITY[it.rarity].name + ' ' : '') + ITEMS[it.type].name + (it.count > 1 ? ' ×' + it.count : '');
  }
  function power(it) { const g = GUNS[it.type]; return RARITY[it.rarity].mult * g.dmg * (g.pellets || 1) * g.mag / (g.rate * g.mag + g.reload); }

  // ---------- Map ----------

  function World(only) {
    this.only = only || null;
    this.tiles = new Uint8Array(N * N);
    this.reach = new Uint8Array(N * N);   // 1 = open ground connected to the rest of the map
    this.houses = [];
    this.towns = [];
    this.chests = [];
    this.loot = [];
    this.build();
  }

  World.prototype.at = function (tx, ty) { return tx < 0 || ty < 0 || tx >= N || ty >= N ? WALL : this.tiles[ty * N + tx]; };
  World.prototype.open = function (tx, ty) { const t = this.at(tx, ty); return t === GRASS || t === FLOOR || t === ROAD; };
  World.prototype.set = function (tx, ty, t) { if (tx >= 0 && ty >= 0 && tx < N && ty < N) this.tiles[ty * N + tx] = t; };

  World.prototype.build = function () {
    const self = this, flagTiles = [-1, 1].map(function (s) { return Math.floor((MAP / 2 + s * CTF_BASE) / T); });
    const nearFlag = function (x, y, w, h) {
      return flagTiles.some(function (fx) { return x < fx + 8 && x + w > fx - 7 && y < N / 2 + 8 && y + h > N / 2 - 7; });
    };
    for (let i = 0; i < 9; i++) {
      this.towns.push({ name: TOWNS[i], x: 34 + (i % 3) * 66 + (i === 4 ? 0 : int(-8, 8)), y: 34 + Math.floor(i / 3) * 66 + (i === 4 ? 0 : int(-8, 8)) });
    }
    function road(a, b) {   // an L-shaped road, three tiles wide
      for (let x = Math.min(a.x, b.x) - 1; x <= Math.max(a.x, b.x) + 1; x++) for (let k = -1; k <= 1; k++) self.set(x, a.y + k, ROAD);
      for (let y = Math.min(a.y, b.y) - 1; y <= Math.max(a.y, b.y) + 1; y++) for (let k = -1; k <= 1; k++) self.set(b.x + k, y, ROAD);
    }
    for (let i = 0; i < 9; i++) {
      if (i % 3 < 2) road(this.towns[i], this.towns[i + 1]);
      if (i < 6) road(this.towns[i], this.towns[i + 3]);
    }

    const tryHouse = function (cx, cy, spread) {
      const w = int(9, 15), h = int(8, 12), x = cx + int(-spread, spread), y = cy + int(-spread, spread);
      if (x < 4 || y < 4 || x + w > N - 4 || y + h > N - 4 || nearFlag(x, y, w, h)) return false;
      if (self.houses.some(function (o) { return x < o.x + o.w + 3 && x + w + 3 > o.x && y < o.y + o.h + 3 && y + h + 3 > o.y; })) return false;
      for (let yy = y - 1; yy <= y + h; yy++) for (let xx = x - 1; xx <= x + w; xx++) if (self.at(xx, yy) === ROAD) return false;
      self.addHouse(x, y, w, h);
      return true;
    };
    this.towns.forEach(function (t, i) {
      const want = i === 4 ? 11 : 7;
      for (let made = 0, tries = 0; made < want && tries < 300; tries++) if (tryHouse(t.x - 6, t.y - 5, i === 4 ? 27 : 22)) made++;
    });
    for (let made = 0, tries = 0; made < 20 && tries < 500; tries++) if (tryHouse(int(8, N - 20), int(8, N - 20), 0)) made++;

    // Trees and rocks, kept clear of roads, flags and house walls so doors stay usable.
    for (let i = 0; i < 1500; i++) {
      const x = int(1, N - 2), y = int(1, N - 2);
      if (nearFlag(x, y, 1, 1)) continue;
      let clear = true;
      for (let yy = y - 2; yy <= y + 2 && clear; yy++) for (let xx = x - 2; xx <= x + 2; xx++) if (this.at(xx, yy) !== GRASS && xx >= 0 && yy >= 0 && xx < N && yy < N) { clear = false; break; }
      if (clear) this.set(x, y, Math.random() < 0.8 ? TREE : ROCK);
    }

    // Mark everything that can be walked to from the middle flag line.
    const start = (N / 2) * N + flagTiles[0], stack = [start];
    this.reach[start] = 1;
    while (stack.length) {
      const i = stack.pop(), x = i % N, y = (i - x) / N;
      [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]].forEach(function (p) {
        const j = p[1] * N + p[0];
        if (self.open(p[0], p[1]) && !self.reach[j]) { self.reach[j] = 1; stack.push(j); }
      });
    }

    this.houses.forEach(function (o) {
      for (let k = Math.random() < 0.5 ? 2 : 1; k > 0; k--) {
        for (let tries = 0; tries < 30; tries++) {
          const x = int(o.x + 1, o.x + o.w - 2), y = int(o.y + 1, o.y + o.h - 2);
          if (self.at(x, y) !== FLOOR || !self.reach[y * N + x] || self.chests.some(function (c) { return Math.hypot(c.x - mid(x), c.y - mid(y)) < 70; })) continue;
          self.chests.push({ x: mid(x), y: mid(y), open: false, openedAt: 0 });
          break;
        }
      }
      if (Math.random() < 0.7) {
        const at = self.freeSpot((o.x + o.w / 2) * T, (o.y + o.h / 2) * T, 90);
        self.loot.push({ x: at.x, y: at.y, item: Math.random() < 0.55 ? randomGun(false, self.only) : randomItem(false, self.only), block: null });
      }
    });
    for (let i = 0; i < 25; i++) { const at = this.freeSpot(); this.chests.push({ x: at.x, y: at.y, open: false, openedAt: 0 }); }
  };

  World.prototype.addHouse = function (x, y, w, h) {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) this.set(xx, yy, yy === y || yy === y + h - 1 || xx === x || xx === x + w - 1 ? WALL : FLOOR);
    if (w >= 12) {   // a wall inside splits bigger houses into two rooms
      const ix = x + Math.floor(w / 2), gap = int(y + 2, y + h - 4);
      for (let yy = y + 1; yy < y + h - 1; yy++) if (yy !== gap && yy !== gap + 1) this.set(ix, yy, WALL);
    }
    const self = this;
    shuffle(['n', 's', 'e', 'w']).slice(0, 2).forEach(function (side) {
      // Doors sit well away from the inside wall, which is at the middle.
      const dx = Math.random() < 0.5 ? x + 2 : x + w - 4, dy = int(y + 2, y + h - 4);
      for (let k = 0; k < 2; k++) {
        if (side === 'n') self.set(dx + k, y, FLOOR);
        if (side === 's') self.set(dx + k, y + h - 1, FLOOR);
        if (side === 'w') self.set(x, dy + k, FLOOR);
        if (side === 'e') self.set(x + w - 1, dy + k, FLOOR);
      }
    });
    // One or two windows in the outside walls, away from corners, doors and the inside wall.
    const spots = [];
    for (let xx = x + 2; xx < x + w - 3; xx++) {
      [y, y + h - 1].forEach(function (yy) { spots.push([xx, yy, 1, 0]); });
    }
    for (let yy = y + 2; yy < y + h - 3; yy++) {
      [x, x + w - 1].forEach(function (xx) { spots.push([xx, yy, 0, 1]); });
    }
    const ix = w >= 12 ? x + Math.floor(w / 2) : -9;
    let made = 0;
    shuffle(spots).forEach(function (sp) {
      if (made >= (w >= 12 ? 2 : 1)) return;
      const a = [sp[0], sp[1]], b = [sp[0] + sp[2], sp[1] + sp[3]];
      const clear = [a, b].every(function (t) {
        return self.at(t[0], t[1]) === WALL && Math.abs(t[0] - ix) > 1 &&
          self.at(t[0] - sp[2], t[1] - sp[3]) === WALL && self.at(t[0] + sp[2], t[1] + sp[3]) !== FLOOR;   // never next to a door
      }) && self.at(b[0] + sp[2], b[1] + sp[3]) === WALL;
      if (!clear) return;
      self.set(a[0], a[1], WINDOW);
      self.set(b[0], b[1], WINDOW);
      made++;
    });
    this.houses.push({ x: x, y: y, w: w, h: h, roof: pick(['#a44a3f', '#7a5c8e', '#3f6e8c', '#8c6a3f', '#4f7a4a']) });
  };

  World.prototype.canStand = function (x, y) {
    const tx = Math.floor(x / T), ty = Math.floor(y / T);
    return tx >= 0 && ty >= 0 && tx < N && ty < N && this.reach[ty * N + tx] === 1;
  };

  // A random reachable spot, anywhere or within r of a point.
  World.prototype.freeSpot = function (cx, cy, r) {
    for (let i = 0; i < 300; i++) {
      const tx = r ? Math.floor((cx + rand(-r, r)) / T) : int(2, N - 3), ty = r ? Math.floor((cy + rand(-r, r)) / T) : int(2, N - 3);
      if (this.canStand(mid(tx), mid(ty))) return { x: mid(tx), y: mid(ty) };
    }
    return r ? this.nearestFree(cx, cy) : { x: MAP / 2, y: MAP / 2 };
  };

  World.prototype.nearestFree = function (x, y) {
    const cx = clamp(Math.floor(x / T), 0, N - 1), cy = clamp(Math.floor(y / T), 0, N - 1);
    for (let d = 0; d < N; d++) {
      for (let yy = cy - d; yy <= cy + d; yy++) {
        for (let xx = cx - d; xx <= cx + d; xx++) {
          if (Math.max(Math.abs(xx - cx), Math.abs(yy - cy)) === d && this.canStand(mid(xx), mid(yy))) return { x: mid(xx), y: mid(yy) };
        }
      }
    }
    return { x: MAP / 2, y: MAP / 2 };
  };

  // solid: stops bullets and sight. blocked: stops walking (windows too).
  World.prototype.solid = function (x, y) { const t = this.at(Math.floor(x / T), Math.floor(y / T)); return t !== GRASS && t !== FLOOR && t !== ROAD && t !== WINDOW; };
  World.prototype.blocked = function (x, y) { return !this.open(Math.floor(x / T), Math.floor(y / T)); };

  World.prototype.sees = function (a, b) {
    const n = Math.ceil(dist(a, b) / 12);
    for (let i = 1; i < n; i++) if (this.solid(a.x + (b.x - a.x) * i / n, a.y + (b.y - a.y) * i / n)) return false;
    return true;
  };

  // Like sees, but wide enough to walk along.
  World.prototype.walkLine = function (a, b) {
    const d = dist(a, b) || 1, ox = -(b.y - a.y) / d * R, oy = (b.x - a.x) / d * R, self = this;
    const line = function (p, q) {
      const n = Math.ceil(dist(p, q) / 12);
      for (let i = 1; i < n; i++) if (self.blocked(p.x + (q.x - p.x) * i / n, p.y + (q.y - p.y) * i / n)) return false;
      return true;
    };
    return line(a, b) && line({ x: a.x + ox, y: a.y + oy }, { x: b.x + ox, y: b.y + oy }) && line({ x: a.x - ox, y: a.y - oy }, { x: b.x - ox, y: b.y - oy });
  };

  World.prototype.pushOut = function (c) {
    c.x = clamp(c.x, R, MAP - R);
    c.y = clamp(c.y, R, MAP - R);
    for (let pass = 0; pass < 2; pass++) {
      for (let ty = Math.floor((c.y - R) / T); ty <= Math.floor((c.y + R) / T); ty++) {
        for (let tx = Math.floor((c.x - R) / T); tx <= Math.floor((c.x + R) / T); tx++) {
          if (this.open(tx, ty)) continue;
          const nx = clamp(c.x, tx * T, tx * T + T), ny = clamp(c.y, ty * T, ty * T + T), dx = c.x - nx, dy = c.y - ny, d = Math.hypot(dx, dy);
          if (d >= R || d === 0) continue;
          c.x += dx / d * (R - d);
          c.y += dy / d * (R - d);
        }
      }
    }
    if (this.solid(c.x, c.y) || !this.canStand(c.x, c.y)) { const at = this.nearestFree(c.x, c.y); c.x = at.x; c.y = at.y; }
  };

  // ----- Route finding (A*) -----

  const gCost = new Float32Array(N * N), from = new Int32Array(N * N), seen = new Uint32Array(N * N), shut = new Uint32Array(N * N);
  let run = 0;

  World.prototype.route = function (a, b) {
    const s = Math.floor(a.y / T) * N + Math.floor(a.x / T), spot = this.canStand(b.x, b.y) ? b : this.nearestFree(b.x, b.y);
    const gx = Math.floor(spot.x / T), gy = Math.floor(spot.y / T), goal = gy * N + gx;
    if (s === goal) return [{ x: spot.x, y: spot.y }];
    run++;
    const heap = [], keys = [];
    function push(i, k) {
      let p = heap.length;
      heap.push(i); keys.push(k);
      while (p) {
        const up = (p - 1) >> 1;
        if (keys[up] <= k) break;
        heap[p] = heap[up]; keys[p] = keys[up]; p = up;
      }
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
    function guess(x, y) { const dx = Math.abs(x - gx), dy = Math.abs(y - gy); return (Math.max(dx, dy) + 0.414 * Math.min(dx, dy)) * 1.15; }
    gCost[s] = 0; seen[s] = run; from[s] = -1;
    push(s, 0);
    while (heap.length) {
      const i = pop();
      if (i === goal) {
        const path = [];
        for (let j = goal; j !== s && j >= 0; j = from[j]) path.push({ x: mid(j % N), y: mid(Math.floor(j / N)) });
        return path.reverse();
      }
      if (shut[i] === run) continue;
      shut[i] = run;
      const x = i % N, y = (i - x) / N;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if ((!dx && !dy) || !this.open(x + dx, y + dy)) continue;
          if (dx && dy && (!this.open(x + dx, y) || !this.open(x, y + dy))) continue;   // no cutting corners
          const j = (y + dy) * N + x + dx, g = gCost[i] + (dx && dy ? 1.414 : 1);
          if (seen[j] === run && gCost[j] <= g) continue;
          seen[j] = run; gCost[j] = g; from[j] = i;
          push(j, g + guess(x + dx, y + dy));
        }
      }
    }
    return null;
  };

  // ---------- Match ----------

  function blankInput() {
    return { mx: 0, my: 0, aimX: null, aimY: null, fire: false, hit: false, interact: false, slot: -1, cycle: 0, reload: false, jump: false, drop: -1, swap: null };
  }

  function makeChar(name, color, human) {
    return {
      name: name, color: color, human: human, team: null, x: 0, y: 0, vx: 0, vy: 0, hp: MAX, shield: 0, alive: true, state: 'ground',
      dropT: 0, respawnT: 0, protectT: 0, inv: [null, null, null, null, null], slot: 0, aim: 0, cool: 0, reloadT: 0, useT: 0,
      swingT: 0, hurtT: 0, kills: 0, deaths: 0, captures: 0, place: 0, beatenBy: '',
      down: false, downHp: 0, reviving: null, reviveT: 0, revives: 0,
      brain: { t: rand(0, 0.4), goal: null, path: null, pathAt: -9, strafe: 1, err: 0, jumpAt: rand(0.05, 0.92), role: 'attack', skip: [], px: 0, py: 0, stuck: 0, dodge: 0, readyAt: 0 }
    };
  }

  // opts = { mode: 'solo' | 'duo' | 'squad' | 'mystery' | 'ctf', bots, skill, name, color, mate }
  // mate = { name, color }: a second person playing from another laptop (js/net.js). In duo, squad and
  // capture the flag they are on your team; in solo and mystery everyone is on their own.
  function Match(opts) {
    this.mode = MODES[opts.mode] ? opts.mode : 'solo';
    this.teamSize = MODES[this.mode];
    this.only = this.mode === 'mystery' ? pick(Object.keys(GUNS)) : null;
    this.cfg = SKILLS[opts.skill] || SKILLS.normal;
    this.world = new World(this.only);
    this.time = 0;
    this.bullets = []; this.grenades = []; this.blasts = []; this.puffs = []; this.floats = []; this.feed = []; this.events = [];
    this.over = false; this.winner = null; this.winnerTeam = null;
    this.plane = null;
    this.human = makeChar(opts.name, opts.color, true);
    this.chars = [this.human];
    this.mate = opts.mate ? makeChar(opts.mate.name, opts.mate.color, true) : null;
    if (this.mate) this.chars.push(this.mate);
    const people = this.chars.length;
    const names = shuffle(NAMES.slice()), blues = Math.floor((opts.bots + people) / 2) - people;
    for (let i = 0; i < opts.bots; i++) {
      const c = makeChar(names[i % names.length] + (i >= names.length ? ' ' + (Math.floor(i / names.length) + 1) : ''), COLORS[i % COLORS.length], false);
      if (this.mode === 'ctf') {
        const k = i < blues ? i + people : i - blues;
        c.team = i < blues ? 'blue' : 'red';
        c.brain.role = k % 3 === 2 ? 'defend' : 'attack';
      }
      this.chars.push(c);
    }
    if (this.teamSize > 1) {
      // Teams of 2 or 4, you in the first. A team jumps from the plane together.
      const size = this.teamSize;
      this.chars.forEach(function (c, i) {
        c.team = 'team' + Math.floor(i / size);
        const lead = this.chars[Math.floor(i / size) * size];
        c.brain.jumpAt = lead.brain.jumpAt;
        c.brain.withYou = !c.human && i < size;
      }, this);
    }
    this.phases = this.mode === 'ctf' ? CTF_GAS : GAS;
    this.gas = { i: 0, mode: 'wait', t: this.phases[0].wait, x: MAP / 2, y: MAP / 2, r: GAS_START, dps: 1, from: null, next: null };
    this.gas.next = this.nextCircle();

    const self = this;
    if (this.mode === 'ctf') {
      this.clock = CTF_TIME;
      this.score = { blue: 0, red: 0 };
      this.flags = {};
      ['blue', 'red'].forEach(function (team) {
        const base = self.world.nearestFree(MAP / 2 + (team === 'blue' ? -CTF_BASE : CTF_BASE), MAP / 2);
        self.flags[team] = { team: team, base: base, x: base.x, y: base.y, carrier: null, home: true, t: 0 };
      });
      this.human.team = 'blue';
      if (this.mate) this.mate.team = 'blue';
      this.chars.forEach(function (c) { self.spawn(c); });
    } else {
      const a = rand(0, Math.PI * 2), dx = Math.cos(a), dy = Math.sin(a), half = (MAP / 2 - 60) / Math.max(Math.abs(dx), Math.abs(dy));
      const p = { sx: MAP / 2 - dx * half, sy: MAP / 2 - dy * half, ex: MAP / 2 + dx * half, ey: MAP / 2 + dy * half, k: 0, angle: a, gone: false };
      p.x = p.sx; p.y = p.sy;
      p.dur = half * 2 / PLANE_SPEED;
      this.plane = p;
      this.chars.forEach(function (c) { c.state = 'plane'; c.x = p.x; c.y = p.y; });
    }
  }

  Match.prototype.nextCircle = function () {
    const g = this.gas, r = this.phases[g.i].r;
    if (this.mode === 'ctf') return { x: MAP / 2, y: MAP / 2, r: r };   // both bases stay clear of the gas
    const a = rand(0, Math.PI * 2), room = Math.min(g.r - r, MAP / 2 - r) * 0.8, d = rand(0, Math.max(0, room));
    const at = { x: clamp(g.x + Math.cos(a) * d, Math.min(r, MAP / 2), MAP - Math.min(r, MAP / 2)), y: clamp(g.y + Math.sin(a) * d, Math.min(r, MAP / 2), MAP - Math.min(r, MAP / 2)), r: r };
    return at;
  };

  Match.prototype.say = function (text) { this.feed.unshift({ text: text, t: 6 }); this.feed.length = Math.min(5, this.feed.length); };
  Match.prototype.emit = function (name, at) { this.events.push({ name: name, x: at.x, y: at.y }); };
  // Players left, or teams left in duo and squad.
  Match.prototype.left = function () {
    if (this.teamSize === 1) return this.chars.filter(function (c) { return c.alive; }).length;
    const teams = {};
    this.chars.forEach(function (c) { if (c.alive) teams[c.team] = true; });
    return Object.keys(teams).length;
  };
  Match.prototype.teams = function () {
    const teams = {};
    this.chars.forEach(function (c) { teams[c.team] = true; });
    return Object.keys(teams).length;
  };
  Match.prototype.mates = function (c) {
    return this.chars.filter(function (o) { return o !== c && o.team && o.team === c.team; });
  };
  Match.prototype.inGas = function (p, margin) { return Math.hypot(p.x - this.gas.x, p.y - this.gas.y) > this.gas.r - (margin || 0); };

  Match.prototype.spawn = function (c) {
    const base = this.flags[c.team].base, at = this.world.freeSpot(base.x, base.y, 190);
    c.x = at.x; c.y = at.y; c.hp = MAX; c.shield = 0; c.alive = true; c.state = 'ground';
    c.inv = [makeGun('ranger', 0), null, null, null, null];
    c.slot = 0; c.cool = c.reloadT = c.useT = 0; c.protectT = PROTECT;
    c.brain.path = c.brain.goal = c.brain.target = null;
    c.brain.lane = this.world.freeSpot(MAP / 2 + (c.team === 'blue' ? 500 : -500), MAP / 2 + pick([-1150, -700, 700, 1150]), 150);
  };

  // ----- Plane and parachute -----

  Match.prototype.stepPlane = function (dt, jump, mateJump) {
    const p = this.plane, self = this;
    if (!p || p.gone) return;
    p.k = Math.min(1, p.k + dt / p.dur);
    p.x = p.sx + (p.ex - p.sx) * p.k;
    p.y = p.sy + (p.ey - p.sy) * p.k;
    this.chars.forEach(function (c) {
      if (c.state !== 'plane') return;
      c.x = p.x; c.y = p.y;
      const go = c.human ? (c === self.mate ? mateJump : jump) : c.brain.withYou ? self.human.state !== 'plane' : p.k >= c.brain.jumpAt;
      if (p.k < 1 && !go) return;
      c.state = 'drop';
      c.dropT = DROP_TIME;
      if (c.human) self.emit('swap', c);
      const mate = self.mates(c).filter(function (o) { return o.brain.land && o.state !== 'plane'; })[0];
      if (mate) { c.brain.land = { x: mate.brain.land.x + rand(-60, 60), y: mate.brain.land.y + rand(-60, 60) }; return; }
      const near = self.world.chests.filter(function (ch) { return dist(ch, c) < DROP_TIME * DROP_SPEED * 0.9 && !(ch.claims > 1); });
      const t = near.length ? pick(near) : null;
      if (t) { t.claims = (t.claims || 0) + 1; c.brain.land = t; } else c.brain.land = self.world.freeSpot(c.x, c.y, 500);
    });
    if (p.k >= 1) p.gone = true;
  };

  Match.prototype.stepDrop = function (c, inp, dt) {
    let mx = inp.mx, my = inp.my;
    if (!c.human) {
      if (c.brain.withYou) c.brain.land = { x: this.human.x + 50, y: this.human.y + 40 };   // your teammates follow you down
      const d = dist(c.brain.land, c);
      mx = d > 12 ? (c.brain.land.x - c.x) / d : 0;
      my = d > 12 ? (c.brain.land.y - c.y) / d : 0;
    }
    const len = Math.max(1, Math.hypot(mx, my));
    c.x = clamp(c.x + mx / len * DROP_SPEED * dt, 40, MAP - 40);
    c.y = clamp(c.y + my / len * DROP_SPEED * dt, 40, MAP - 40);
    c.dropT -= dt;
    if (c.dropT > 0) return;
    const at = this.world.canStand(c.x, c.y) ? c : this.world.nearestFree(c.x, c.y);
    c.x = at.x; c.y = at.y;
    c.dropT = 0;
    c.state = 'ground';
    c.brain.readyAt = this.time + 1.5;
    this.world.pushOut(c);
    this.emit('drop', c);
  };

  // ----- Gas -----

  Match.prototype.stepGas = function (dt) {
    const g = this.gas;
    if (g.mode === 'done') return;
    g.t -= dt;
    const ph = this.phases[g.i];
    if (g.mode === 'wait') {
      if (g.t <= 0) { g.mode = 'close'; g.t = ph.close; g.from = { x: g.x, y: g.y, r: g.r }; g.dps = ph.dps; this.emit('special', this.human); }
      return;
    }
    const k = clamp(1 - g.t / ph.close, 0, 1);
    g.x = g.from.x + (g.next.x - g.from.x) * k;
    g.y = g.from.y + (g.next.y - g.from.y) * k;
    g.r = g.from.r + (g.next.r - g.from.r) * k;
    if (g.t > 0) return;
    g.i++;
    if (g.i >= this.phases.length) { g.i--; g.mode = 'done'; return; }
    g.mode = 'wait';
    g.t = this.phases[g.i].wait;
    g.next = this.nextCircle();
  };

  // ----- Items -----

  function sameStack(a, b) { return a && a.kind === 'item' && b.kind === 'item' && a.type === b.type && a.rarity === b.rarity; }

  // Adds as much as fits. True when nothing is left over.
  Match.prototype.give = function (c, it) {
    if (it.kind === 'item') {
      c.inv.forEach(function (s) {
        if (!sameStack(s, it)) return;
        const n = Math.min(it.count, STACK - s.count);
        s.count += n; it.count -= n;
      });
      if (!it.count) return true;
    }
    const free = c.inv[c.slot] ? c.inv.indexOf(null) : c.slot;
    if (free < 0) return false;
    c.inv[free] = it;
    return true;
  };

  Match.prototype.scatter = function (it, at, block) {
    let x = at.x, y = at.y;
    for (let i = 0; i < 12; i++) {
      const p = { x: at.x + rand(-38, 38), y: at.y + rand(-38, 38) };
      const crowded = i < 9 && this.world.loot.some(function (l) { return dist(l, p) < 30; });   // keep items apart while there is room
      if (!crowded && this.world.canStand(p.x, p.y) && this.world.sees(at, p)) { x = p.x; y = p.y; break; }
    }
    this.world.loot.push({ x: x, y: y, item: it, block: block || null });
  };

  Match.prototype.nearChest = function (c) {
    const self = this;
    return this.world.chests.filter(function (ch) { return !ch.open && dist(ch, c) < 54 && self.world.sees(c, ch); })[0] || null;
  };
  Match.prototype.nearLoot = function (c) {
    let best = null, d = 80;
    const w = this.world;
    w.loot.forEach(function (l) { const k = dist(l, c); if (k < d && w.sees(c, l)) { best = l; d = k; } });
    return best;
  };

  Match.prototype.knockedMate = function (c) {
    return this.mates(c).filter(function (o) { return o.alive && o.down && dist(o, c) < REVIVE_REACH; })[0] || null;
  };

  Match.prototype.interact = function (c) {
    const hurt = this.knockedMate(c);
    if (hurt) { c.reviving = hurt; c.reviveT = REVIVE_TIME; c.useT = c.reloadT = 0; return; }
    const ch = this.nearChest(c), list = this.world.loot;
    if (ch) {
      ch.open = true; ch.openedAt = this.time;
      this.scatter(randomGun(true, this.only), ch);
      this.scatter(randomItem(true, this.only), ch);
      if (Math.random() < 0.5) this.scatter(randomItem(true, this.only), ch);
      this.emit('open', ch);
      return;
    }
    const l = this.nearLoot(c);
    if (!l) return;
    if (this.give(c, l.item)) list.splice(list.indexOf(l), 1);
    else {
      const held = c.inv[c.slot];
      c.inv[c.slot] = l.item;
      l.item = held; l.block = c;
      c.reloadT = c.useT = 0;
    }
    this.emit('pickup', c);
  };

  Match.prototype.drop = function (c, i) {
    const it = c.inv[i];
    if (!it) return;
    c.inv[i] = null;
    if (i === c.slot) c.reloadT = c.useT = 0;
    const p = { x: c.x + Math.cos(c.aim) * 40, y: c.y + Math.sin(c.aim) * 40 };
    const ok = this.world.canStand(p.x, p.y) && this.world.sees(c, p);
    this.world.loot.push({ x: ok ? p.x : c.x, y: ok ? p.y : c.y, item: it, block: c });
    this.emit('drop', c);
  };

  // ----- Damage -----

  Match.prototype.hurt = function (c, amount, by, how, ignoreShield) {
    if (this.over || !ground(c) || c.protectT > 0) return;
    if (by && by !== c && by.team && by.team === c.team) return;
    if (c.down) {
      // Knocked: shield does nothing, and losing the extra health ends it.
      c.downHp -= amount;
      c.hurtT = 1.5;
      if (by && by.human && by !== c) this.floats.push({ x: c.x + rand(-10, 10), y: c.y - 22, text: String(Math.round(amount)), t: 0.8, blue: false });
      if (c.downHp <= 0) this.eliminate(c, by, how);
      return;
    }
    let rest = amount;
    if (!ignoreShield) { const s = Math.min(c.shield, rest); c.shield -= s; rest -= s; }
    c.hp -= rest;
    c.hurtT = 1.5;
    if (by && by.human && by !== c) this.floats.push({ x: c.x + rand(-10, 10), y: c.y - 22, text: String(Math.round(amount)), t: 0.8, blue: rest <= 0 });
    if (c.human && by) this.emit('ouch', c);
    if (by && by !== c && !c.human && !c.brain.target) { c.brain.alert = by; c.brain.t = Math.min(c.brain.t, 0.15); }
    if (c.hp > 0.001) return;
    c.hp = 0;
    const standing = this.mates(c).some(function (o) { return ground(o) && !o.down; });
    if (this.teamSize > 1 && standing) {
      c.down = true; c.downHp = KNOCK_HP; c.useT = c.reloadT = 0; c.reviving = null;
      this.say(by && by !== c ? by.name + ' knocked ' + c.name + '!' : c.name + ' was knocked by ' + how);
      this.emit('die', c);
      return;
    }
    this.eliminate(c, by, how);
  };

  Match.prototype.eliminate = function (c, by, how) {
    if (!c.alive) return;
    c.hp = 0; c.alive = false; c.down = false; c.reviving = null; c.state = 'out'; c.deaths++; c.useT = c.reloadT = 0;
    c.place = this.left() + 1;
    c.beatenBy = by && by !== c ? by.name : how;
    this.puffs.push({ x: c.x, y: c.y, t: 0.6, color: c.color });
    const self = this;
    if (this.flags) ['blue', 'red'].forEach(function (t) {
      const f = self.flags[t];
      if (f.carrier === c) { f.carrier = null; f.t = FLAG_HOME; f.x = c.x; f.y = c.y; self.say(c.name + ' dropped the ' + TEAMS[t].name + ' flag'); }
    });
    c.inv.forEach(function (it) { if (it && !(self.mode === 'ctf' && it.type === 'ranger' && it.rarity === 0)) self.scatter(it, c); });
    c.inv = [null, null, null, null, null];
    if (by && by !== c && !(by.team && by.team === c.team)) { by.kills++; this.say(by.name + ' eliminated ' + c.name + ' (' + how + ')'); }
    else this.say(c.name + ' was taken out by ' + (by === c ? 'their own grenade' : how));
    this.emit('die', c);
    if (this.mode === 'ctf') { c.respawnT = RESPAWN; return; }
    if (this.teamSize > 1) {
      // When nobody on a team is left standing, the knocked ones are out too.
      const rest = this.mates(c).filter(function (o) { return o.alive; });
      if (rest.length && rest.every(function (o) { return o.down; })) rest.forEach(function (o) { this.eliminate(o, by, how); }, this);
      if (!this.mates(c).some(function (o) { return o.alive; })) {
        const place = this.left() + 1;
        c.place = place;
        this.mates(c).forEach(function (o) { o.place = place; });
        if (c.team === this.human.team) this.over = true;
      }
      const alive = this.chars.filter(function (o) { return o.alive; });
      if (this.left() === 1 && !this.winnerTeam) {
        this.winnerTeam = alive[0].team;
        this.chars.forEach(function (o) { if (o.team === alive[0].team) o.place = 1; });
        this.over = true;
      }
      return;
    }
    if (this.left() === 1) { this.winner = this.chars.filter(function (o) { return o.alive; })[0]; this.winner.place = 1; this.over = true; }
    // Over when nobody playing is left (with a mate, the first one out watches the other).
    if (c.human && !this.chars.some(function (o) { return o.human && o.alive; })) this.over = true;
  };

  // ----- Acting -----

  Match.prototype.act = function (c, inp, dt) {
    const w = this.world;
    if (c.down) {   // knocked: crawl only
      const crawl = blankInput();
      crawl.mx = inp.mx; crawl.my = inp.my; crawl.aimX = inp.aimX; crawl.aimY = inp.aimY;
      inp = crawl;
    }
    if (c.reviving) {
      const t = c.reviving;
      if (inp.mx || inp.my || !t.alive || !t.down || dist(t, c) > REVIVE_REACH + 10) c.reviving = null;
      else {
        inp = blankInput();
        c.reviveT -= dt;
        if (c.reviveT <= 0) {
          t.down = false; t.hp = REVIVE_HP; t.downHp = 0; c.reviving = null; c.revives++;
          this.say(c.name + ' revived ' + t.name + '!');
          this.emit('heal', t);
        }
      }
    }
    if (inp.swap) {
      const a = inp.swap[0], b = inp.swap[1], A = c.inv[a], B = c.inv[b];
      if (a !== b && A && sameStack(B, A) && B.count < STACK) {
        const n = Math.min(A.count, STACK - B.count);
        B.count += n; A.count -= n;
        if (!A.count) c.inv[a] = null;
      } else { c.inv[a] = B; c.inv[b] = A; if (c.slot === a) c.slot = b; else if (c.slot === b) c.slot = a; }
      c.reloadT = c.useT = 0;
    }
    if (inp.drop >= 0) this.drop(c, inp.drop);
    const slot = inp.slot >= 0 ? inp.slot : (c.slot + inp.cycle + SLOTS * 2) % SLOTS;
    if (slot !== c.slot) { c.slot = slot; c.reloadT = c.useT = 0; if (c.inv[slot] && c.inv[slot].kind === 'gun') c.cool = Math.max(c.cool, 0.15); }

    const spin = c.inv[c.slot] && c.inv[c.slot].type === 'minigun' && inp.fire;
    const len = Math.max(1, Math.hypot(inp.mx, inp.my)), sp = SPEED * (c.down ? CRAWL : c.useT > 0 ? 0.55 : spin ? 0.7 : 1);
    c.vx = inp.mx / len * sp; c.vy = inp.my / len * sp;
    c.x += c.vx * dt; c.y += c.vy * dt;
    w.pushOut(c);
    if (inp.aimX != null) c.aim = Math.atan2(inp.aimY - c.y, inp.aimX - c.x);
    c.cool -= dt; c.swingT -= dt; c.hurtT -= dt; c.protectT -= dt;

    const it = c.inv[c.slot], gun = it && it.kind === 'gun' ? GUNS[it.type] : null;
    if (c.useT > 0) {
      c.useT -= dt;
      if (c.useT <= 0 && it && it.kind === 'item') {
        if (it.type === 'medkit') c.hp = MAX; else c.shield = Math.min(MAX, c.shield + ITEMS.shield.gives);
        if (!--it.count) c.inv[c.slot] = null;
        this.emit('heal', c);
      }
    } else if (c.reloadT > 0) {
      c.reloadT -= dt;
      if (c.reloadT <= 0 && gun) it.mag = gun.mag;
    } else if (gun && (!it.mag || (inp.reload && it.mag < gun.mag))) {
      c.reloadT = gun.reload;
    } else if (c.cool <= 0) {
      if (gun && inp.fire) this.shoot(c, it, gun);
      else if (!it && inp.fire) this.punch(c);
      else if (it && !gun && inp.hit) {
        if (it.type === 'grenade') this.toss(c, it, inp);
        else if (it.type === 'medkit' ? c.hp < MAX : c.shield < MAX) c.useT = ITEMS[it.type].use;
      }
    }
    if (inp.interact) this.interact(c);

    for (let i = c.down ? -1 : w.loot.length - 1; i >= 0; i--) {
      const l = w.loot[i], d = dist(l, c);
      if (l.block === c) { if (d > R + 45) l.block = null; continue; }
      if (d < R + 12 && this.give(c, l.item)) { w.loot.splice(i, 1); this.emit('pickup', c); }
    }
  };

  Match.prototype.shoot = function (c, it, g) {
    for (let p = 0; p < (g.pellets || 1); p++) {
      const a = c.aim + rand(-0.5, 0.5) * g.spread;
      // Bullets start at the shooter so nobody can fire through a wall they are touching.
      this.bullets.push({ x: c.x, y: c.y, vx: Math.cos(a) * g.speed, vy: Math.sin(a) * g.speed, life: g.range / g.speed, dmg: g.dmg * RARITY[it.rarity].mult, by: c, how: g.name, color: RARITY[it.rarity].color });
    }
    it.mag--;
    c.cool = g.rate;
    c.protectT = 0;
    this.emit('shot', c);
  };

  Match.prototype.punch = function (c) {
    const self = this;
    c.cool = FIST.rate; c.swingT = 0.18; c.protectT = 0;
    this.chars.forEach(function (o) {
      if (o === c || !ground(o) || dist(o, c) > FIST.reach + R || !self.world.sees(c, o)) return;
      const d = Math.atan2(o.y - c.y, o.x - c.x) - c.aim;
      if (Math.cos(d) > 0.4) self.hurt(o, FIST.dmg, c, 'Fists');
    });
    this.emit('swing', c);
  };

  Match.prototype.toss = function (c, it, inp) {
    const d = inp.aimX == null ? 250 : Math.min(GRENADE.reach, Math.hypot(inp.aimX - c.x, inp.aimY - c.y));
    this.grenades.push({ x: c.x, y: c.y, vx: Math.cos(c.aim) * d / GRENADE.flight, vy: Math.sin(c.aim) * d / GRENADE.flight, t: 0, rarity: it.rarity, by: c });
    if (!--it.count) c.inv[c.slot] = null;
    c.cool = 0.6; c.protectT = 0;
    this.emit('swing', c);
  };

  Match.prototype.stepShots = function (dt) {
    const self = this;
    this.bullets = this.bullets.filter(function (b) {
      const time = Math.min(dt, b.life), parts = Math.max(1, Math.ceil(Math.hypot(b.vx, b.vy) * time / 9));
      for (let p = 0; p < parts; p++) {
        b.x += b.vx * time / parts; b.y += b.vy * time / parts;
        if (self.world.solid(b.x, b.y)) return false;
        for (let j = 0; j < self.chars.length; j++) {
          const c = self.chars[j];
          if (c === b.by || !ground(c) || (c.team && c.team === b.by.team) || Math.abs(c.x - b.x) > 18 || Math.hypot(c.x - b.x, c.y - b.y) > R + 2) continue;
          self.hurt(c, b.dmg, b.by, b.how);
          self.emit('hit', c);
          return false;
        }
      }
      b.life -= dt;
      return b.life > 0;
    });
    this.grenades = this.grenades.filter(function (g) {
      g.t += dt;
      if (g.t < GRENADE.flight) {   // bounces off walls
        if (self.world.blocked(g.x + g.vx * dt, g.y)) g.vx *= -0.5; else g.x += g.vx * dt;
        if (self.world.blocked(g.x, g.y + g.vy * dt)) g.vy *= -0.5; else g.y += g.vy * dt;
      }
      if (g.t < GRENADE.flight + GRENADE.fuse) return true;
      self.blasts.push({ x: g.x, y: g.y, t: 0.4 });
      self.emit('boom', g);
      self.chars.forEach(function (c) {
        const d = dist(c, g);
        if (!ground(c) || d > GRENADE.radius || !self.world.sees(g, c)) return;
        self.hurt(c, GRENADE.dmg * RARITY[g.rarity].mult * (1 - 0.65 * d / GRENADE.radius) * (c === g.by ? 0.5 : 1), g.by, 'Grenade');
      });
      return false;
    });
  };

  // ----- Flags -----

  Match.prototype.sendHome = function (f) { f.carrier = null; f.home = true; f.x = f.base.x; f.y = f.base.y; };

  Match.prototype.stepFlags = function (dt) {
    const self = this;
    ['blue', 'red'].forEach(function (team) {
      const f = self.flags[team], label = TEAMS[team].name + ' flag';
      if (f.carrier) {
        const c = f.carrier;
        f.x = c.x; f.y = c.y;
        if (dist(c, self.flags[c.team].base) > 48) return;
        self.score[c.team]++; c.captures++;
        self.say(c.name + ' captured the ' + label + '!');
        self.emit('capture', c);
        self.sendHome(f);
        return;
      }
      if (!f.home && (f.t -= dt) <= 0) { self.sendHome(f); self.say('The ' + label + ' went home'); return; }
      const c = self.chars.filter(function (o) { return ground(o) && dist(o, f) < 30 && (o.team !== team || !f.home); })[0];
      if (!c) return;
      if (c.team === team) { self.sendHome(f); self.say(c.name + ' saved the ' + label); }
      else { f.carrier = c; f.home = false; c.protectT = 0; self.say(c.name + ' took the ' + label + '!'); }
      self.emit('pickup', c);
    });
  };

  // ----- One step -----

  Match.prototype.step = function (dt, inp, mateInp) {
    mateInp = mateInp || blankInput();
    if (this.over) return;
    this.events.length = 0;
    this.time += dt;
    this.stepGas(dt);
    this.stepPlane(dt, inp.jump, mateInp.jump);
    this.budget = 3;   // routes the bots may work out in this step
    const self = this;
    this.chars.forEach(function (c) {
      if (!c.alive) { if (self.mode === 'ctf' && (c.respawnT -= dt) <= 0) self.spawn(c); return; }
      const mine = c === self.mate ? mateInp : inp;
      if (c.state === 'drop') self.stepDrop(c, mine, dt);
      else if (c.state === 'ground') self.act(c, c.human ? mine : botInput(self, c, dt), dt);
    });
    const list = this.chars.filter(ground);
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        let dx = b.x - a.x, dy = b.y - a.y;
        if (Math.abs(dx) > R * 2 || Math.abs(dy) > R * 2) continue;
        let d = Math.hypot(dx, dy);
        if (d >= R * 2) continue;
        if (d < 0.01) { dx = d = 1; dy = 0; }
        const push = (R * 2 - d) / 4;
        a.x -= dx / d * push; a.y -= dy / d * push; b.x += dx / d * push; b.y += dy / d * push;
        this.world.pushOut(a); this.world.pushOut(b);
      }
    }
    this.stepShots(dt);
    this.chars.forEach(function (c) { if (self.inGas(c)) self.hurt(c, self.gas.dps * dt, null, 'the gas', true); });
    if (this.mode === 'ctf' && !this.over) {
      this.stepFlags(dt);
      this.world.chests.forEach(function (ch) { if (ch.open && self.time - ch.openedAt > REFILL) ch.open = false; });
      if (this.world.loot.length > 400) this.world.loot.splice(0, this.world.loot.length - 400);
      this.clock -= dt;
      if (this.clock <= 0) {
        this.clock = 0; this.over = true;
        this.winnerTeam = this.score.blue > this.score.red ? 'blue' : this.score.red > this.score.blue ? 'red' : null;
      }
    }
    const age = function (o) { return (o.t -= dt) > 0; };
    this.blasts = this.blasts.filter(age);
    this.puffs = this.puffs.filter(age);
    this.feed = this.feed.filter(age);
    this.floats = this.floats.filter(function (f) { f.y -= 30 * dt; return age(f); });
  };

  // ---------- Bots ----------

  function flagGoal(m, c) {
    const b = c.brain, mine = m.flags[c.team], theirs = m.flags[other(c.team)];
    if (theirs.carrier === c) return mine.base;
    if (!mine.home && (b.role === 'defend' || dist(c, mine) < 600)) return mine;
    if (b.role === 'attack') {
      // Spread out: go round by a side lane before turning in for the flag.
      if (!theirs.carrier && b.lane && dist(c, theirs) > 300) {
        if (dist(b.lane, c) > 90) return b.lane;
        b.lane = null;
      }
      return theirs;
    }
    if (!b.patrol || dist(b.patrol, c) < 40) b.patrol = m.world.freeSpot(mine.base.x, mine.base.y, 260);
    return b.patrol;
  }

  // The teammate a bot should stay near: you if you are on its team, otherwise its first teammate standing.
  function leader(m, c) {
    const mates = m.mates(c).filter(function (o) { return ground(o) && !o.down; });
    return mates.filter(function (o) { return o.human; })[0] || (mates[0] && m.chars.indexOf(mates[0]) < m.chars.indexOf(c) ? mates[0] : null);
  }

  function think(m, c) {
    const b = c.brain, w = m.world, cfg = m.cfg, gas = m.gas;
    b.fire = b.hit = b.interact = b.fight = false;
    if (c.down) {   // crawl to the nearest teammate who can revive
      let best = null;
      m.mates(c).forEach(function (o) { if (ground(o) && !o.down && (!best || dist(o, c) < dist(best, c))) best = o; });
      b.target = null;
      b.goal = best;
      return;
    }
    if (c.reviving) { b.goal = null; return; }
    let enemy = null, ed = m.flags ? cfg.sight * 0.75 : cfg.sight, score = ed;
    m.chars.forEach(function (o) {
      if (o === c || !ground(o) || o.protectT > 0 || (c.team && o.team === c.team)) return;
      const d = dist(o, c), s = o.down ? d * 1.8 : d;   // finish knocked players only when nothing else is close
      if (d < ed && s < score && w.sees(c, o)) { enemy = o; score = s; }
    });
    if (enemy) ed = dist(enemy, c);
    if (enemy && enemy !== b.target) b.readyAt = Math.max(b.readyAt, m.time + cfg.react);   // time to react
    b.target = enemy;
    const held = function (type) { return c.inv.findIndex(function (it) { return it && it.type === type; }); };
    const guns = [];
    c.inv.forEach(function (it, i) { if (it && it.kind === 'gun') guns.push(i); });
    let gun = -1, bestScore = -1;
    guns.forEach(function (i) {
      const g = GUNS[c.inv[i].type], s = power(c.inv[i]) * (enemy && ed > g.range * 0.9 ? 0.1 : enemy && c.inv[i].type === 'sniper' && ed < 200 ? 0.4 : 1);
      if (s > bestScore) { bestScore = s; gun = i; }
    });

    const carrier = m.flags && m.flags[other(c.team)].carrier === c;
    const safe = gas.next || gas, outNext = Math.hypot(c.x - safe.x, c.y - safe.y) > Math.max(safe.r - 60, 20);
    const flee = m.inGas(c, 120) || (outNext && (gas.mode === 'close' || (gas.mode === 'wait' && gas.t < 18)));

    if (!enemy && !flee && !carrier) {
      const med = c.hp < 60 ? held('medkit') : -1, pot = c.shield < 55 ? held('shield') : -1, use = med >= 0 ? med : pot;
      if (use >= 0) { b.slot = use; b.hit = true; b.goal = null; return; }
    }
    if (c.useT > 0 && !enemy && !flee) return;

    let goal = null;
    if (flee) {
      if (!b.safe || Math.hypot(b.safe.x - safe.x, b.safe.y - safe.y) > Math.max(safe.r * 0.75, 40)) b.safe = w.freeSpot(safe.x, safe.y, Math.max(40, safe.r * 0.5));
      goal = b.safe;
    } else if (m.flags) goal = flagGoal(m, c);
    let helping = false;
    if (!flee && m.teamSize > 1) {
      // Go and revive a knocked teammate when no enemy is close.
      let hurt = null;
      m.mates(c).forEach(function (o) { if (o.alive && o.down && dist(o, c) < 1500 && (!hurt || dist(o, c) < dist(hurt, c))) hurt = o; });
      if (hurt && (!enemy || ed > 350)) {
        goal = hurt; helping = true; enemy = null; b.target = null;
        if (dist(hurt, c) < REVIVE_REACH - 10) { b.interact = true; b.goal = null; return; }
      }
    }

    if (enemy && (gun >= 0 || ed < 110)) {
      const nade = held('grenade');
      b.err = rand(-1, 1) * cfg.aim;
      if (nade >= 0 && ed > 170 && ed < GRENADE.reach && m.time > (b.nadeAt || 0) && Math.random() < 0.3) {
        b.slot = nade; b.hit = true; b.nadeAt = m.time + 3;
      } else {
        const empty = c.inv.indexOf(null);
        b.slot = gun >= 0 ? gun : empty >= 0 ? empty : c.slot;
        b.fire = gun < 0 || (ed < GUNS[c.inv[gun].type].range && Math.random() < cfg.trigger);
      }
      const keepGoing = flee || carrier || (m.flags && (b.role === 'attack' || !m.flags[c.team].home));
      if (!keepGoing) {
        b.fight = true;
        b.keep = gun >= 0 ? GUNS[c.inv[gun].type].keep : 0;
        if (Math.random() < 0.2) b.strafe = -b.strafe;
        if (!w.sees(c, enemy)) goal = enemy;
      }
    } else if (!flee && !carrier && !helping) {
      if (gun >= 0) b.slot = gun;
      // Look for loot that is worth the walk and not in the gas.
      const room = c.inv.indexOf(null) >= 0, needGun = gun < 0;
      let best = null, bd = m.flags ? (needGun ? 500 : 200) : needGun ? 1800 : guns.length < 2 || room ? 1000 : 0;
      const consider = function (o, d) { if (d < bd && b.skip.indexOf(o) < 0 && !m.inGas(o, 80)) { best = o; bd = d; } };
      w.chests.forEach(function (ch) { if (!ch.open) consider(ch, dist(ch, c)); });
      if (room) w.loot.forEach(function (l) { if (l.block !== c) consider(l, dist(l, c) - (needGun && l.item.kind === 'gun' ? 250 : 0)); });
      if (b.alert && b.alert.alive && gun >= 0 && !best) goal = goal || b.alert;
      if (best) {
        goal = best;
        if (best.open === false && dist(best, c) < 50) b.interact = true;
        if (b.lootGoal !== best) { b.lootGoal = best; b.lootAt = m.time; }
        else if (m.time - b.lootAt > 14) { b.skip.push(best); if (b.skip.length > 12) b.skip.shift(); }
      }
      const lead = m.teamSize > 1 ? leader(m, c) : null;
      if (lead && dist(lead, c) > (best ? 700 : 300)) goal = lead;   // keep up with the team
      if (!goal) {
        if (!b.wander || dist(b.wander, c) < 60 || m.inGas(b.wander, 100)) b.wander = lead ? w.freeSpot(lead.x, lead.y, 220) : w.freeSpot(safe.x, safe.y, clamp(safe.r * 0.6, 40, 2200));
        goal = b.wander;
      }
    }
    b.goal = goal;
  }

  function botInput(m, c, dt) {
    const b = c.brain, w = m.world, inp = blankInput();
    b.t -= dt;
    if (b.t <= 0) { b.t = m.cfg.think * rand(0.8, 1.2); think(m, c); }
    if (c.reviving) return inp;   // stay still until the revive is done
    if (b.slot != null) inp.slot = b.slot;
    inp.hit = b.hit; inp.interact = b.interact;
    b.hit = b.interact = false;

    const e = b.target && ground(b.target) ? b.target : null;
    if (e) {
      const it = c.inv[inp.slot >= 0 ? inp.slot : c.slot], d = dist(e, c), lead = it && it.kind === 'gun' ? d / GUNS[it.type].speed : 0;
      const a = Math.atan2(e.y + e.vy * lead - c.y, e.x + e.vx * lead - c.x) + b.err;
      inp.aimX = c.x + Math.cos(a) * d; inp.aimY = c.y + Math.sin(a) * d;
      inp.fire = b.fire && m.time >= b.readyAt;
    }
    if (e && b.fight) {
      const d = dist(e, c) || 1, ux = (e.x - c.x) / d, uy = (e.y - c.y) / d;
      let mx = -uy * b.strafe, my = ux * b.strafe;
      if (d > b.keep + 40) { mx += ux * 1.5; my += uy * 1.5; } else if (d < b.keep - 50) { mx -= ux; my -= uy; }
      const l = Math.hypot(mx, my) || 1;
      if (w.blocked(c.x + mx / l * 26, c.y + my / l * 26)) { b.strafe = -b.strafe; mx = ux * (d > b.keep ? 1 : 0); my = uy * (d > b.keep ? 1 : 0); }
      inp.mx = mx; inp.my = my;
      return inp;
    }
    if (!b.goal || c.useT > 0 && !e) return inp;

    // Follow a route to the goal, working out a new one when it moves or gets old.
    const g = b.goal, moved = !b.end || Math.hypot(b.end.x - g.x, b.end.y - g.y) > 60;
    if ((moved && m.time - b.pathAt > 0.4 || m.time - b.pathAt > 4 || !b.path) && m.budget > 0 && m.time - b.pathAt > 0.25) {
      m.budget--;
      b.path = w.route(c, g);
      b.pathAt = m.time;
      b.end = { x: g.x, y: g.y };
    }
    if (b.path) {
      while (b.path.length && dist(b.path[0], c) < 9) b.path.shift();
      for (let k = Math.min(5, b.path.length - 1); k > 0; k--) if (w.walkLine(c, b.path[k])) { b.path.splice(0, k); break; }
      const p = b.path[0] || (dist(g, c) > 6 && w.walkLine(c, g) ? g : null);
      if (p) { const d = dist(p, c) || 1; inp.mx = (p.x - c.x) / d; inp.my = (p.y - c.y) / d; }
    }
    b.stuck += dt;
    if (b.stuck > 0.7) {
      if ((inp.mx || inp.my) && Math.hypot(c.x - b.px, c.y - b.py) < 10) { b.dodge = 0.3; b.da = rand(0, 7); b.path = null; }
      b.px = c.x; b.py = c.y; b.stuck = 0;
    }
    if (b.dodge > 0) { b.dodge -= dt; inp.mx = Math.cos(b.da); inp.my = Math.sin(b.da); }
    if (!e && (inp.mx || inp.my)) { inp.aimX = c.x + inp.mx * 100; inp.aimY = c.y + inp.my * 100; }
    return inp;
  }

  KG.gasrush = {
    Match: Match, World: World, botInput: botInput, blankInput: blankInput, itemName: itemName, makeGun: makeGun,
    T: T, N: N, MAP: MAP, R: R, MAX: MAX, STACK: STACK, DROP_TIME: DROP_TIME, RARITY: RARITY, GUNS: GUNS, ITEMS: ITEMS, GRENADE: GRENADE,
    SKILLS: SKILLS, TEAMS: TEAMS, MODES: MODES, KNOCK_HP: KNOCK_HP, REVIVE_TIME: REVIVE_TIME, REVIVE_REACH: REVIVE_REACH,
    WALL: WALL, TREE: TREE, ROCK: ROCK, FLOOR: FLOOR, ROAD: ROAD, WINDOW: WINDOW
  };
})();
