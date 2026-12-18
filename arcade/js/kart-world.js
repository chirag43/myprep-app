// Turbo Karts, part 2: kart physics, battle arenas, race tracks, weapons and
// bots. No drawing in here. Distances are in metres, x right, y up, z ahead.
(function () {
  'use strict';

  const KG = window.KG;
  const GRAVITY = 30, STEP_UP = 0.65, KART_R = 0.85;
  const SIZES = { small: { name: 'Small', s: 0.8, accel: 1.08, top: 1.03 }, medium: { name: 'Medium', s: 1, accel: 1, top: 1 }, large: { name: 'Large', s: 1.3, accel: 0.9, top: 0.96 } };
  const SKILLS = {
    easy: { name: 'Easy', aim: 0.38, react: 0.7, think: 0.32, speed: 0.82 },
    normal: { name: 'Normal', aim: 0.22, react: 0.45, think: 0.22, speed: 0.9 },
    hard: { name: 'Hard', aim: 0.12, react: 0.25, think: 0.15, speed: 0.97 }
  };
  const NAMES = ['Zoom', 'Bolt', 'Pip', 'Rex', 'Nova', 'Turbo', 'Mango', 'Fizz', 'Dash', 'Echo', 'Kiki', 'Jett', 'Lulu', 'Taz', 'Ziggy'];
  const COLORS = ['#ff5d5d', '#ff9f43', '#ffd93d', '#4cd97b', '#35c9d6', '#5b8cff', '#a779ff', '#ff6fb5', '#8d6e63', '#cfd8dc'];

  // The 12 things you can get from a mystery box. weight: how often it comes up.
  const ITEMS = {
    rocket: { name: 'Rocket', weight: 14 },
    homing: { name: 'Homing rocket', weight: 10 },
    triple: { name: 'Triple rocket', weight: 8 },
    gatling: { name: 'Gatling gun', weight: 12 },
    mine: { name: 'Mine', weight: 10 },
    bomb: { name: 'Big bomb', weight: 8 },
    laser: { name: 'Laser', weight: 9 },
    shock: { name: 'Shockwave', weight: 7 },
    flame: { name: 'Flamethrower', weight: 8 },
    freeze: { name: 'Freeze ray', weight: 7 },
    shield: { name: 'Shield', weight: 6 },
    boost: { name: 'Turbo boost', weight: 8 }
  };

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function wrap(a) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }
  function dist2(a, b) { return Math.hypot(a.x - b.x, a.z - b.z); }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function pick(list) { return list[Math.floor(Math.random() * list.length)]; }
  function seeded(seed) {   // small repeatable random numbers, so each race track is the same every time
    return function () {
      seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function randomItem() {
    let total = 0;
    Object.keys(ITEMS).forEach(function (k) { total += ITEMS[k].weight; });
    let r = Math.random() * total;
    const keys = Object.keys(ITEMS);
    for (let i = 0; i < keys.length; i++) { r -= ITEMS[keys[i]].weight; if (r <= 0) return keys[i]; }
    return 'rocket';
  }

  // ---------- Level pieces ----------

  // floors: { x0, z0, x1, z1, y, c } with optional slope: { axis, from, to, y2 }
  // solids: { x0, y0, z0, x1, y1, z1, c } — walls you bump into, and can drive on top of
  function Level(theme) {
    this.theme = theme;
    this.floors = [];
    this.solids = [];
    this.movers = [];
    this.decor = [];
    this.spawns = [];
    this.boxes = [];
    this.killY = -12;
  }

  Level.prototype.floor = function (x0, z0, x1, z1, y, c, extra) {
    const f = { x0: Math.min(x0, x1), z0: Math.min(z0, z1), x1: Math.max(x0, x1), z1: Math.max(z0, z1), y: y, c: c || 'floor' };
    if (extra) Object.keys(extra).forEach(function (k) { f[k] = extra[k]; });
    this.floors.push(f);
    return f;
  };
  // A slope from height yA at coordinate `from` to yB at `to`, along x or z.
  Level.prototype.ramp = function (x0, z0, x1, z1, axis, from, to, yA, yB, c) {
    return this.floor(x0, z0, x1, z1, yA, c || 'ramp', { axis: axis, from: from, to: to, y2: yB });
  };
  Level.prototype.solid = function (x0, y0, z0, x1, y1, z1, c) {
    const s = { x0: Math.min(x0, x1), y0: y0, z0: Math.min(z0, z1), x1: Math.max(x0, x1), y1: y1, z1: Math.max(z0, z1), c: c || 'wall' };
    this.solids.push(s);
    return s;
  };

  function topOf(f, x, z) {
    if (!f.axis) return f.y;
    const t = clamp(((f.axis === 'x' ? x : z) - f.from) / (f.to - f.from), 0, 1);
    return f.y + (f.y2 - f.y) * t;
  }

  // Highest ground under (x, z) that is no higher than maxY. Returns { y, f }.
  Level.prototype.ground = function (x, z, maxY, time) {
    let best = -1e9, piece = null;
    for (let i = 0; i < this.floors.length; i++) {
      const f = this.floors[i];
      if (x < f.x0 || x > f.x1 || z < f.z0 || z > f.z1) continue;
      const y = topOf(f, x, z);
      if (y <= maxY + 0.001 && y > best) { best = y; piece = f; }
    }
    for (let i = 0; i < this.solids.length; i++) {
      const s = this.solids[i];
      if (s.noTop || x < s.x0 || x > s.x1 || z < s.z0 || z > s.z1) continue;
      if (s.y1 <= maxY + 0.001 && s.y1 > best) { best = s.y1; piece = s; }
    }
    for (let i = 0; i < this.movers.length; i++) {
      const m = this.movers[i];
      if (m.type !== 'slide') continue;
      const b = slideBox(m, time);
      if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) continue;
      if (b.y1 <= maxY + 0.001 && b.y1 > best) { best = b.y1; piece = b; }
    }
    return { y: best, f: piece };
  };

  Level.prototype.inSolid = function (x, y, z) {
    for (let i = 0; i < this.solids.length; i++) {
      const s = this.solids[i];
      if (x > s.x0 && x < s.x1 && z > s.z0 && z < s.z1 && y > s.y0 && y < s.y1) return true;
    }
    return false;
  };

  // Is the straight line from a to b (at height y) clear of walls?
  Level.prototype.clear = function (a, b, y) {
    const n = Math.ceil(dist2(a, b) / 1.5);
    for (let i = 1; i < n; i++) if (this.inSolid(a.x + (b.x - a.x) * i / n, y, a.z + (b.z - a.z) * i / n)) return false;
    return true;
  };

  // ----- Moving obstacles (race tracks) -----
  // spin: a bar turning round a post. slide: a block sliding to and fro. swing: a ball on a rope.

  function slideBox(m, t) {
    const k = (Math.sin(t * Math.PI * 2 / m.period + m.phase) + 1) / 2;
    const cx = m.ax + (m.bx - m.ax) * k, cz = m.az + (m.bz - m.az) * k;
    return { x0: cx - m.w / 2, x1: cx + m.w / 2, z0: cz - m.d / 2, z1: cz + m.d / 2, y0: m.y, y1: m.y + m.h, cx: cx, cz: cz };
  }
  function spinBar(m, t) {
    const a = m.phase + t * m.speed;
    return { ax: m.x - Math.cos(a) * m.len / 2, az: m.z - Math.sin(a) * m.len / 2, bx: m.x + Math.cos(a) * m.len / 2, bz: m.z + Math.sin(a) * m.len / 2, a: a };
  }
  function swingBall(m, t) {
    const a = Math.sin(t * Math.PI * 2 / m.period + m.phase) * m.amp;
    const off = Math.sin(a) * m.len;
    return { x: m.x + (m.axis === 'x' ? off : 0), z: m.z + (m.axis === 'z' ? off : 0), y: m.y - Math.cos(a) * m.len, a: a };
  }

  // ---------- Battle arenas ----------

  function fence(L, size, h, c) {   // thick enough that a big knock can't push a kart through
    L.solid(-size - 4, 0, -size - 4, size + 4, h, -size, c);
    L.solid(-size - 4, 0, size, size + 4, h, size + 4, c);
    L.solid(-size - 4, 0, -size, -size, h, size, c);
    L.solid(size, 0, -size, size + 4, h, size, c);
  }
  // A low wall round the edge of a square area, with an opening in the middle of
  // each side listed in `open` ('n' = +z, 's' = -z, 'e' = +x, 'w' = -x) gap metres wide.
  function lip(L, x0, z0, x1, z1, y, open, gap, c) {
    const h = 0.9, t = 0.6, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const side = function (name, a0, a1, mk) {
      if (open.indexOf(name) < 0) { mk(a0, a1); return; }
      const mid = (a0 + a1) / 2;
      mk(a0, mid - gap / 2); mk(mid + gap / 2, a1);
    };
    side('s', x0, x1, function (a, b) { L.solid(a, y - 1, z0, b, y + h, z0 + t, c); });
    side('n', x0, x1, function (a, b) { L.solid(a, y - 1, z1 - t, b, y + h, z1, c); });
    side('w', z0, z1, function (a, b) { L.solid(x0, y - 1, a, x0 + t, y + h, b, c); });
    side('e', z0, z1, function (a, b) { L.solid(x1 - t, y - 1, a, x1, y + h, b, c); });
    return cx + cz;
  }

  function ringSpawns(L, r, y) {
    for (let i = 0; i < 10; i++) {
      const a = i / 10 * Math.PI * 2;
      L.spawns.push({ x: Math.sin(a) * r, y: y || 0, z: Math.cos(a) * r, h: a + Math.PI });
    }
  }
  // A square plateau with four ramps down to the floor.
  function hill(L, cx, cz, half, h, len, c) {
    L.solid(cx - half, 0, cz - half, cx + half, h, cz + half, c || 'hill');
    L.ramp(cx - 4, cz + half, cx + 4, cz + half + len, 'z', cz + half, cz + half + len, h, 0, 'ramp');
    L.ramp(cx - 4, cz - half - len, cx + 4, cz - half, 'z', cz - half, cz - half - len, h, 0, 'ramp');
    L.ramp(cx + half, cz - 4, cx + half + len, cz + 4, 'x', cx + half, cx + half + len, h, 0, 'ramp');
    L.ramp(cx - half - len, cz - 4, cx - half, cz + 4, 'x', cx - half, cx - half - len, h, 0, 'ramp');
  }
  function prop(L, kind, x, z, w, h, y) {
    y = y || 0;
    L.solid(x - w / 2, y, z - w / 2, x + w / 2, y + h, z + w / 2, kind);
    L.decor.push({ kind: kind, x: x, y: y, z: z, w: w, h: h });
  }

  const ARENAS = [
    {
      name: 'Green Park', about: 'Trees, crates and a hill in the middle.',
      build: function (L) {
        L.floor(-45, -45, 45, 45, 0, 'grass');
        fence(L, 45, 1.6, 'fence');
        hill(L, 0, 0, 8, 2.5, 10);
        [[-28, -14], [-20, 26], [26, 22], [30, -26], [-34, 30], [12, -34], [-10, 36], [36, 4], [-36, -32], [20, 40]].forEach(function (p) { prop(L, 'tree', p[0], p[1], 1.6, 4); });
        [[-18, -24], [18, -14], [-24, 12], [24, 30], [6, 24], [-6, -26]].forEach(function (p) { prop(L, 'crate', p[0], p[1], 2.2, 2); });
        ringSpawns(L, 33);
        [[0, 0, 2.5], [-22, 0], [22, 0], [0, -22], [0, 22], [-30, -30], [30, 30], [-30, 30], [30, -30], [-12, 16], [14, -24], [36, -8]].forEach(function (p) { L.boxes.push({ x: p[0], y: p[2] || 0, z: p[1] }); });
      }
    },
    {
      name: 'Desert Mesa', about: 'Four flat-topped rocks to climb and a cross of walls.',
      build: function (L) {
        L.floor(-45, -45, 45, 45, 0, 'sand');
        fence(L, 45, 1.6, 'fence');
        [[-24, -24], [24, -24], [-24, 24], [24, 24]].forEach(function (p) {
          const sx = Math.sign(p[0]), sz = Math.sign(p[1]);
          L.solid(p[0] - 8, 0, p[1] - 8, p[0] + 8, 3, p[1] + 8, 'mesa');
          L.ramp(p[0] - 3, p[1] - sz * 8, p[0] + 3, p[1] - sz * 18, 'z', p[1] - sz * 8, p[1] - sz * 18, 3, 0, 'ramp');
          L.ramp(p[0] - sx * 8, p[1] - 3, p[0] - sx * 18, p[1] + 3, 'x', p[0] - sx * 8, p[0] - sx * 18, 3, 0, 'ramp');
          L.boxes.push({ x: p[0], y: 3, z: p[1] });
        });
        L.solid(-16, 0, -1, -5, 2, 1, 'wall'); L.solid(5, 0, -1, 16, 2, 1, 'wall');
        L.solid(-1, 0, -16, 1, 2, -5, 'wall'); L.solid(-1, 0, 5, 1, 2, 16, 'wall');
        [[-38, 0], [38, 0], [0, -38], [0, 38], [-10, -34], [12, 34]].forEach(function (p) { prop(L, 'cactus', p[0], p[1], 1.2, 3); });
        ringSpawns(L, 35);
        [[0, 0], [-10, 10], [10, -10], [-30, 0], [30, 0], [0, 30], [0, -30], [-14, -36], [14, 36], [36, -14]].forEach(function (p) { L.boxes.push({ x: p[0], y: 0, z: p[1] }); });
      }
    },
    {
      name: 'Ice Rink', about: 'Slippery ice. Karts slide further and turn wider.',
      icy: true,
      build: function (L) {
        L.floor(-40, -40, 40, 40, 0, 'ice');
        fence(L, 40, 1.4, 'board');
        L.solid(-4, 0, -4, 4, 2, 4, 'block');
        L.decor.push({ kind: 'snowman', x: 0, y: 2, z: 0, w: 2, h: 2.5 });
        [[0, 24, 'z', 1], [0, -24, 'z', -1], [24, 0, 'x', 1], [-24, 0, 'x', -1]].forEach(function (p) {   // jumps toward the middle
          if (p[2] === 'z') L.ramp(-4, p[1], 4, p[1] - p[3] * 8, 'z', p[1], p[1] - p[3] * 8, 0, 1.8, 'ramp');
          else L.ramp(p[0], -4, p[0] - p[3] * 8, 4, 'x', p[0], p[0] - p[3] * 8, 0, 1.8, 'ramp');
        });
        [[-20, -20], [20, 20], [-20, 20], [20, -20], [-30, 8], [30, -8]].forEach(function (p) { prop(L, 'snowman', p[0], p[1], 1.6, 2.5); });
        ringSpawns(L, 30);
        [[-12, 0], [12, 0], [0, -12], [0, 12], [-30, -30], [30, 30], [-30, 30], [30, -30], [0, 34], [0, -34]].forEach(function (p) { L.boxes.push({ x: p[0], y: 0, z: p[1] }); });
      }
    },
    {
      name: 'Lava Castle', about: 'A lava pit with two bridges. Do not fall in!',
      build: function (L) {
        L.floor(-45, -45, 45, -12, 0, 'stone'); L.floor(-45, 12, 45, 45, 0, 'stone');
        L.floor(-45, -12, -12, 12, 0, 'stone'); L.floor(12, -12, 45, 12, 0, 'stone');
        L.floor(-12, -12, 12, 12, -1.5, 'lava', { lava: true });
        lip(L, -12.6, -12.6, 12.6, 12.6, 0, ['n', 's', 'e', 'w'], 6, 'rail');   // round the pit, open at the bridges
        L.floor(-3, -12, 3, 12, 0, 'bridge'); L.floor(-12, -3, 12, 3, 0, 'bridge');
        // Low rails along the bridges; a big blast can still throw you over them.
        [[-12, -3], [3, 12]].forEach(function (r) {
          L.solid(-3.6, 0, r[0], -3, 0.9, r[1], 'rail'); L.solid(3, 0, r[0], 3.6, 0.9, r[1], 'rail');
          L.solid(r[0], 0, -3.6, r[1], 0.9, -3, 'rail'); L.solid(r[0], 0, 3, r[1], 0.9, 3.6, 'rail');
        });
        fence(L, 45, 2.5, 'castle');
        [[-41, -41], [41, -41], [-41, 41], [41, 41]].forEach(function (p) { prop(L, 'tower', p[0], p[1], 6, 6); });
        L.solid(-30, 0, -24, -18, 2.2, -22, 'castle'); L.solid(18, 0, 22, 30, 2.2, 24, 'castle');
        L.solid(-24, 0, 18, -22, 2.2, 30, 'castle'); L.solid(22, 0, -30, 24, 2.2, -18, 'castle');
        ringSpawns(L, 32);
        [[0, 0], [0, -26], [0, 26], [-26, 0], [26, 0], [-32, -32], [32, 32], [-32, 32], [32, -32], [-18, 30], [18, -30]].forEach(function (p) { L.boxes.push({ x: p[0], y: 0, z: p[1] }); });
      }
    },
    {
      name: 'Sky Roofs', about: 'Rooftops high in the sky, joined by ramps and bridges. Mind the edges.',
      build: function (L) {
        L.solid(-12, -6, -12, 12, 4, 12, 'roof');
        lip(L, -12, -12, 12, 12, 4, ['n', 's', 'e', 'w'], 10, 'parapet');
        [[0, 32], [0, -32], [32, 0], [-32, 0]].forEach(function (p) {
          L.solid(p[0] - 10, -6, p[1] - 10, p[0] + 10, 0, p[1] + 10, 'roof2');
          // Open toward the middle roof's ramp and toward both corner bridges.
          const toMid = p[0] === 0 ? (p[1] > 0 ? 's' : 'n') : (p[0] > 0 ? 'w' : 'e');
          lip(L, p[0] - 10, p[1] - 10, p[0] + 10, p[1] + 10, 0, p[0] === 0 ? [toMid, 'e', 'w'] : [toMid, 'n', 's'], toMid === 'n' || toMid === 's' ? (p[0] === 0 ? 10 : 6) : (p[0] === 0 ? 6 : 10), 'parapet');
          // Ramps from the middle roof down to each side roof, with rails.
          if (p[0] === 0) {
            const s = Math.sign(p[1]);
            L.ramp(-5, s * 12, 5, s * 22, 'z', s * 12, s * 22, 4, 0, 'ramp');
            L.solid(-5.6, -6, s * 12, -5, 4.9, s * 22, 'rail'); L.solid(5, -6, s * 12, 5.6, 4.9, s * 22, 'rail');
          } else {
            const s = Math.sign(p[0]);
            L.ramp(s * 12, -5, s * 22, 5, 'x', s * 12, s * 22, 4, 0, 'ramp');
            L.solid(s * 12, -6, -5.6, s * 22, 4.9, -5, 'rail'); L.solid(s * 12, -6, 5, s * 22, 4.9, 5.6, 'rail');
          }
          prop(L, 'vent', p[0] + 5, p[1] - 5, 2.4, 1.6, 0);
        });
        [[32, 32], [-32, 32], [32, -32], [-32, -32]].forEach(function (p) {
          L.solid(p[0] - 8, -6, p[1] - 8, p[0] + 8, 0, p[1] + 8, 'roof3');
          lip(L, p[0] - 8, p[1] - 8, p[0] + 8, p[1] + 8, 0, [p[0] > 0 ? 'w' : 'e', p[1] > 0 ? 's' : 'n'], 6, 'parapet');
          const sx = Math.sign(p[0]), sz = Math.sign(p[1]);
          L.floor(p[0] - 3, sz * 10, p[0] + 3, p[1] - sz * 8, 0, 'bridge');
          L.solid(p[0] - 3.6, -1, sz * 10, p[0] - 3, 0.9, p[1] - sz * 8, 'rail'); L.solid(p[0] + 3, -1, sz * 10, p[0] + 3.6, 0.9, p[1] - sz * 8, 'rail');
          L.floor(sx * 10, p[1] - 3, p[0] - sx * 8, p[1] + 3, 0, 'bridge');
          L.solid(sx * 10, -1, p[1] - 3.6, p[0] - sx * 8, 0.9, p[1] - 3, 'rail'); L.solid(sx * 10, -1, p[1] + 3, p[0] - sx * 8, 0.9, p[1] + 3.6, 'rail');
          prop(L, 'chimney', p[0] - 3, p[1] + 3, 1.6, 3, 0);
        });
        L.killY = -14;
        [[0, 32], [0, -32], [32, 0], [-32, 0], [32, 32], [-32, -32], [-32, 32], [32, -32], [0, 6], [6, 0]].forEach(function (p, i) {
          const y = i >= 8 ? 4 : 0;
          L.spawns.push({ x: p[0], y: y, z: p[1], h: Math.atan2(-p[0], -p[1]) });
        });
        [[0, 0, 4], [0, 26], [0, -26], [26, 0], [-26, 0], [30, 30], [-30, -30], [-30, 30], [30, -30], [-6, 6, 4]].forEach(function (p) { L.boxes.push({ x: p[0], y: p[2] || 0, z: p[1] }); });
      }
    }
  ];

  // ---------- Race tracks ----------

  const TRACKS = [
    { name: 'Sunny Start', theme: 'meadow', hard: 0.15 },
    { name: 'Candy Lane', theme: 'candy', hard: 0.25 },
    { name: 'Desert Dash', theme: 'desert', hard: 0.3 },
    { name: 'Frosty Peaks', theme: 'snow', hard: 0.4 },
    { name: 'Jungle Jumps', theme: 'jungle', hard: 0.45 },
    { name: 'Neon Nights', theme: 'neon', hard: 0.55 },
    { name: 'Volcano Run', theme: 'volcano', hard: 0.65 },
    { name: 'Cloud Castle', theme: 'cloud', hard: 0.72 },
    { name: 'Space Station', theme: 'space', hard: 0.82 },
    { name: 'Champion Road', theme: 'gold', hard: 0.95 }
  ];
  const TRACK_LENGTH = 2700;   // metres of road; tuned so bots finish in 3 to 4 minutes

  // Builds a track as a path of pieces. The path heads north (+z), east or west, never back south, so it never crosses itself.
  function buildTrack(index) {
    const info = TRACKS[index], rng = seeded(index * 7919 + 101), L = new Level(info.theme);
    const r = function (a, b) { return a + rng() * (b - a); };
    const cur = { x: 0, z: 0, y: 0, h: 0 };
    L.waypoints = [];
    L.checkpoints = [];
    L.killY = -1e9;

    // local (f ahead, l to the right) -> world
    const W = function (f, l) { return { x: cur.x + Math.sin(cur.h) * f + Math.cos(cur.h) * l, z: cur.z + Math.cos(cur.h) * f - Math.sin(cur.h) * l }; };
    const rect = function (l0, l1, f0, f1, y, c, extra) {
      const a = W(f0, l0), b = W(f1, l1);
      return L.floor(a.x, a.z, b.x, b.z, y, c, extra);
    };
    const block = function (l0, l1, f0, f1, y0, y1, c) { const a = W(f0, l0), b = W(f1, l1); return L.solid(a.x, y0, a.z, b.x, y1, b.z, c); };
    const slope = function (l0, l1, f0, f1, yA, yB, c) {
      const a = W(f0, l0), b = W(f1, l1), s = W(f0, 0), e = W(f1, 0), axis = Math.abs(Math.sin(cur.h)) > 0.5 ? 'x' : 'z';
      return L.ramp(a.x, a.z, b.x, b.z, axis, axis === 'x' ? s.x : s.z, axis === 'x' ? e.x : e.z, cur.y + yA, cur.y + yB, c);
    };
    // A point bots drive through. slow: the safe speed there (bots brake for it).
    // Low walls along both sides, so moving obstacles bump you instead of knocking you off.
    const rails = function (w, f0, f1) {
      block(-w - 0.6, -w, f0, f1, cur.y, cur.y + 1, 'rail').noTop = true;
      block(w, w + 0.6, f0, f1, cur.y, cur.y + 1, 'rail').noTop = true;
    };
    const wp = function (f, l, slow) { const p = W(f, l || 0); L.waypoints.push({ x: p.x, y: cur.y, z: p.z, slow: slow || 99 }); };
    const go = function (f) { const p = W(f, 0); cur.x = p.x; cur.z = p.z; };

    // Start: a wide grid, then the race begins.
    rect(-8, 8, -24, 10, 0, 'start');
    for (let i = 0; i < 8; i++) L.spawns.push({ x: (i % 4 - 1.5) * 3.6, y: 0, z: -6 - Math.floor(i / 4) * 5, h: 0 });
    L.decor.push({ kind: 'gate', x: 0, y: 0, z: 10, h: 0, w: 16, label: 'start' });
    go(10);
    wp(0);
    L.checkpoints.push({ x: 0, y: 0, z: 10, h: 0, wp: 0 });

    const pieces = {
      straight: function (d) { const len = r(24, 40); rect(-6, 6, 0, len, cur.y, 'road'); wp(len / 2); wp(len); go(len); },
      narrow: function (d) {
        const len = r(24, 36), w = 5.5 - d * 2;
        rect(-w / 2, w / 2, 0, len, cur.y, 'narrow');
        for (let f = 10; f <= len; f += 10) wp(f);
        wp(len); go(len);
      },
      jump: function (d) {
        const gap = 5 + d * 4;
        slope(-5, 5, 0, 10, 0, 2.6, 'ramp');
        wp(10);
        rect(-6, 6, 10 + gap, 26 + gap, cur.y, 'road');
        wp(18 + gap); wp(26 + gap); go(26 + gap);
      },
      zigzag: function (d) {
        // Pads to the left and right that only touch along a thin strip down the middle:
        // drive the strip carefully, or weave across the pads. Harder tracks make the strip thinner.
        const n = 4 + Math.round(d * 2), w = 7 - d * 0.8, off = w / 2 - 1.4 + d * 0.9, len = 11;
        rect(-6, 6, 0, 4, cur.y, 'road');
        for (let i = 0; i < n; i++) {
          const side = i % 2 ? off : -off;
          rect(side - w / 2, side + w / 2, 4 + i * len, 4 + (i + 1) * len, cur.y, 'pad');
          wp(4 + (i + 0.5) * len, side, 11);
        }
        rect(-6, 6, 4 + n * len, 10 + n * len, cur.y, 'road');
        wp(10 + n * len); go(10 + n * len);
      },
      sweeper: function (d) {
        rect(-7, 7, 0, 26, cur.y, 'arena');
        rails(7, 0, 26);
        const c = W(13, 0);
        L.movers.push({ type: 'spin', x: c.x, z: c.z, y: cur.y + 0.6, len: 13, speed: (rng() < 0.5 ? -1 : 1) * (1 + d * 1.2), phase: r(0, 6) });
        wp(4, -4, 14); wp(13, -5.5, 14); wp(22, -4, 14); wp(26); go(26);
      },
      sliders: function (d) {
        const len = 38;
        rect(-6, 6, 0, len, cur.y, 'road');
        rails(6, 0, len);
        [9, 19, 29].forEach(function (f) {
          const a = W(f, -4.2), b = W(f, 4.2);
          L.movers.push({ type: 'slide', ax: a.x, az: a.z, bx: b.x, bz: b.z, w: 3, d: 3, h: 2, y: cur.y, period: 3.4 - d * 1.2, phase: r(0, 6) });
        });
        for (let f = 6; f <= len; f += 8) wp(f);
        wp(len); go(len);
      },
      hammers: function (d) {
        const len = 34, w = 6, lateral = Math.abs(Math.sin(cur.h)) > 0.5;   // the balls swing across the road
        rect(-w, w, 0, len, cur.y, 'road');
        rails(w, 0, len);
        [8, 17, 26].forEach(function (f) {
          const p = W(f, 0);
          L.movers.push({ type: 'swing', x: p.x, z: p.z, y: cur.y + 7.5, len: 6.4, amp: 1, period: 2.6 - d * 0.6, phase: r(0, 6), axis: lateral ? 'z' : 'x' });
          L.decor.push({ kind: 'beam', x: p.x, y: cur.y + 7.5, z: p.z, w: 2 * w + 2, axis: lateral ? 'z' : 'x' });
        });
        for (let f = 4; f <= len; f += 4.5) wp(f, 0, 15);
        wp(len); go(len);
      },
      slalom: function (d) {
        // Walls sticking out from alternate sides: weave round their ends.
        const len = 52;
        rect(-7, 7, 0, len, cur.y, 'road');
        rails(7, 0, len);
        for (let i = 0; i < 4; i++) {
          const f = 8 + i * 12, side = i % 2 ? 1 : -1;
          block(side > 0 ? 7 - 6 : -7, side > 0 ? 7 : -7 + 6, f - 0.7, f + 0.7, cur.y, cur.y + 2.2, 'pillar');
          wp(f, -side * 3.5, 13);
        }
        wp(len); go(len);
      },
      stairs: function (d) {
        const steps = 4;
        for (let i = 0; i < steps; i++) rect(-6, 6, i * 4, i * 4 + 4, cur.y + i * 0.5 + 0.5, i % 2 ? 'step' : 'step2');
        cur.y += steps * 0.5;
        rect(-6, 6, steps * 4, steps * 4 + 10, cur.y, 'road');
        wp(steps * 4); wp(steps * 4 + 10); go(steps * 4 + 10);
      },
      drop: function (d) {
        rect(-6, 6, 0, 10, cur.y, 'road');
        slope(-6, 6, 10, 20, 0, -3, 'ramp');
        cur.y -= 3;
        rect(-6, 6, 20, 30, cur.y, 'road');
        wp(10); wp(20); wp(30); go(30);
      },
      boost: function (d) {
        const len = 34;
        rect(-6, 6, 0, len, cur.y, 'road');
        rect(-2.5, 2.5, 8, 14, cur.y + 0.02, 'boost', { boost: true });
        rect(-2.5, 2.5, 22, 28, cur.y + 0.02, 'boost', { boost: true });
        wp(11); wp(25); wp(len); go(len);
      },
      gates: function (d) {
        const len = 36;
        rect(-6, 6, 0, len, cur.y, 'road');
        [9, 19, 29].forEach(function (f) {
          const gap = 4.4 - d, at = r(-6 + gap / 2 + 0.5, 6 - gap / 2 - 0.5);
          block(-6, at - gap / 2, f - 0.6, f + 0.6, cur.y, cur.y + 2.5, 'wall');
          block(at + gap / 2, 6, f - 0.6, f + 0.6, cur.y, cur.y + 2.5, 'wall');
          wp(f - 3, at, 13); wp(f + 2, at, 13);
        });
        wp(len); go(len);
      },
      // Rows of spike blocks on alternate sides of the road, a slalom: touch one and you go back to the last checkpoint.
      spikes: function (d) {
        const len = 44, lateral = Math.abs(Math.sin(cur.h)) > 0.5;
        rect(-6, 6, 0, len, cur.y, 'road');
        rails(6, 0, len);
        let side = rng() < 0.5 ? 1 : -1;
        [10, 22, 34].forEach(function (f) {
          [1.7, 4.3].forEach(function (l) {
            const p = W(f, side * l), hw = lateral ? 0.9 : 1.25, hd = lateral ? 1.25 : 0.9;
            L.movers.push({ type: 'spikes', x: p.x, z: p.z, y: cur.y, x0: p.x - hw, x1: p.x + hw, z0: p.z - hd, z1: p.z + hd, h: 1.6 });
          });
          wp(f - 5, -side * 3.3, 12); wp(f + 3, -side * 3.3, 12);
          side = -side;
        });
        wp(len); go(len);
      },
      // Spiky rollers slide across the road: time it and slip past.
      spikeroll: function (d) {
        const len = 40;
        rect(-6, 6, 0, len, cur.y, 'road');
        rails(6, 0, len);
        [12, 28].forEach(function (f) {
          const a = W(f, -4.3), b = W(f, 4.3);
          L.movers.push({ type: 'spikeslide', ax: a.x, az: a.z, bx: b.x, bz: b.z, w: 2.1, d: 2.1, h: 1.6, y: cur.y, period: 4.4 - d * 1.0, phase: r(0, 6) });
        });
        for (let f = 6; f <= len; f += 8) wp(f, 0, 13);
        wp(len); go(len);
      },
      bumpers: function (d) {
        const len = 36, w = 4.5;
        rect(-w, w, 0, len, cur.y, 'narrow');
        rails(w, 0, len);
        [8, 18, 28].forEach(function (f, i) {
          const p = W(f, i % 2 ? w - 1 : -w + 1);
          L.movers.push({ type: 'bumper', x: p.x, z: p.z, y: cur.y, r: 1.2 });
        });
        for (let f = 6; f <= len; f += 6) wp(f, 0, 15);
        wp(len); go(len);
      }
    };

    const easy = ['straight', 'jump', 'slalom', 'stairs', 'boost', 'drop', 'gates'];
    const tricky = ['narrow', 'zigzag', 'sweeper', 'sliders', 'hammers', 'bumpers'];
    let length = 0, count = 0;
    while (length < TRACK_LENGTH) {
      const d = clamp(info.hard * (0.6 + 0.6 * length / TRACK_LENGTH), 0, 1);
      let kind = rng() < 0.35 + d * 0.45 ? tricky[Math.floor(rng() * tricky.length)] : easy[Math.floor(rng() * easy.length)];
      if (count % 6 === 2) kind = rng() < 0.5 ? 'spikes' : 'spikeroll';   // every track has spikes
      const before = { x: cur.x, z: cur.z };
      pieces[kind](d);
      length += Math.hypot(cur.x - before.x, cur.z - before.z);
      count++;

      if (count % 3 === 0) {   // a checkpoint: falling sends you back here
        rect(-6, 6, 0, 6, cur.y, 'check');
        const p = W(3, 0);
        L.checkpoints.push({ x: p.x, y: cur.y, z: p.z, h: cur.h, wp: L.waypoints.length });
        L.decor.push({ kind: 'gate', x: p.x, y: cur.y, z: p.z, h: cur.h, w: 12, label: 'check' });
        wp(3); go(6);
      }
      // Sometimes turn a corner: north can turn east or west, east and west only turn back north.
      if (rng() < 0.18) {
        const right = cur.h === 0 ? rng() < 0.5 : cur.h < 0;
        rect(-6, 6, 0, 12, cur.y, 'corner');
        wp(6, 0, 8);
        const exit = W(6, right ? 6 : -6);
        cur.h = Math.round((cur.h + (right ? Math.PI / 2 : -Math.PI / 2)) / (Math.PI / 2)) * (Math.PI / 2);
        cur.x = exit.x; cur.z = exit.z;
        length += 12;
      }
    }
    rect(-8, 8, 0, 30, cur.y, 'finish', { finish: true });
    const end = W(6, 0);
    L.decor.push({ kind: 'gate', x: end.x, y: cur.y, z: end.z, h: cur.h, w: 16, label: 'finish' });
    L.finish = { x: end.x, y: cur.y, z: end.z, h: cur.h };
    wp(6);
    L.waypoints.push({ x: end.x, y: cur.y, z: end.z, slow: 99 });
    L.length = length;
    L.name = info.name;
    return L;
  }

  // ---------- Karts ----------

  function makeKart(name, color, human, slot, size) {
    const sz = SIZES[size] || SIZES.medium;
    return {
      name: name, color: color, human: human, slot: slot, size: size || 'medium', s: sz.s, r: KART_R * sz.s, mass: sz.s * sz.s, accelK: sz.accel, topK: sz.top,
      x: 0, y: 0, z: 0, h: 0, speed: 0, vy: 0, kx: 0, kz: 0, grounded: true, climb: 0, pitch: 0, roll: 0,
      hp: 100, alive: true, respawnT: 0, item: null, fireT: 0, shieldT: 0, boostT: 0, frozenT: 0, flameT: 0, gatlingT: 0, gunT: 0, laserT: 0, hurtT: 0,
      kills: 0, deaths: 0, lastBy: null, lastByT: 0, cp: 0, wp: 0, finished: false, finishTime: 0, falls: 0,
      ai: { t: Math.random() * 0.3, goal: null, stuck: 0, backT: 0, holdT: 0, side: 1, ready: 0 }
    };
  }

  function blankInput() { return { throttle: 0, steer: 0, fire: false, hop: false }; }

  // Moves one kart for one step: driving, ramps, falling and bumping.
  function drive(m, k, inp, dt) {
    const L = m.level, icy = m.icy;
    let throttle = inp.throttle, steer = inp.steer;
    if (k.frozenT > 0) { throttle = 0; steer = 0; }
    const top = m.topSpeed * k.topK * (k.boostT > 0 ? 1.55 : 1) * (k.ai && !k.human ? m.botSpeed : 1);
    const accel = 17 * k.accelK;
    if (!k.grounded) { throttle *= 0.3; steer *= 0.5; }
    if (throttle > 0) k.speed = Math.min(top, k.speed + accel * throttle * dt);
    else if (throttle < 0) k.speed = Math.max(-8, k.speed - (k.speed > 0 ? 34 : accel * 0.7) * -throttle * dt);
    else k.speed -= Math.sign(k.speed) * Math.min(Math.abs(k.speed), (icy ? 3 : 9) * dt);
    if (k.speed > top) k.speed = Math.max(top, k.speed - 20 * dt);   // after a boost ends

    // You can turn on the spot while pressing the pedal, so you never get stuck against a wall.
    const sp = Math.abs(k.speed), turn = 2.5 * Math.max(clamp(sp / 5, 0, 1), Math.abs(throttle) * 0.6) * (1 - 0.35 * clamp(sp / 24, 0, 1)) * (icy ? 0.7 : 1);
    k.h = wrap(k.h + steer * turn * dt * (k.speed >= 0 ? 1 : -1));
    const fade = Math.exp(-(icy ? 1.2 : 3.2) * dt), kick = Math.hypot(k.kx, k.kz);
    k.kx *= fade; k.kz *= fade;
    if (kick > 26) { k.kx *= 26 / kick; k.kz *= 26 / kick; }
    k.x += (Math.sin(k.h) * k.speed + k.kx) * dt;
    k.z += (Math.cos(k.h) * k.speed + k.kz) * dt;

    // Walls
    for (let i = 0; i < L.solids.length; i++) bump(k, L.solids[i], 0, 0);
    for (let i = 0; i < L.movers.length; i++) hitMover(m, k, L.movers[i]);

    // Up and down
    const prev = k.y, g = L.ground(k.x, k.z, prev + STEP_UP, m.time);
    if (k.grounded && g.y >= prev - 0.5) {
      k.y = g.y;
      k.climb = (g.y - prev) / dt;
      k.vy = 0;
    } else {
      if (k.grounded) { k.grounded = false; k.vy = clamp(k.climb, 0, 14); }
      k.vy -= GRAVITY * dt;
      k.y += k.vy * dt;
      if (k.y <= g.y) { k.y = g.y; k.vy = 0; k.grounded = true; k.climb = 0; }
    }
    if (inp.hop && k.grounded && k.frozenT <= 0) { k.grounded = false; k.vy = 8; m.emit('hop', k); }
    k.pitch += (clamp(-k.climb / Math.max(4, sp) || 0, -0.5, 0.5) - k.pitch) * Math.min(1, dt * 8);
    if (!k.grounded) k.pitch += (clamp(-k.vy * 0.03, -0.4, 0.4) - k.pitch) * Math.min(1, dt * 4);
    k.ground = k.grounded ? g.f : null;
    if (k.grounded && g.f && g.f.boost) k.boostT = Math.max(k.boostT, 1.2);
  }

  // Pushes a kart out of a box it has driven into.
  function bump(k, s, vx, vz) {
    if (!(k.y < s.y1 - STEP_UP && k.y + 1.3 > s.y0)) return false;
    const nx = clamp(k.x, s.x0, s.x1), nz = clamp(k.z, s.z0, s.z1);
    let dx = k.x - nx, dz = k.z - nz, d = Math.hypot(dx, dz);
    if (d >= k.r) return false;
    if (d < 0.001) {   // centre inside: leave by the nearest side
      const out = [k.x - s.x0, s.x1 - k.x, k.z - s.z0, s.z1 - k.z], least = Math.min.apply(null, out), i = out.indexOf(least);
      dx = [-1, 1, 0, 0][i]; dz = [0, 0, -1, 1][i]; d = 1;
      k.x += dx * (least + k.r); k.z += dz * (least + k.r);
    } else {
      k.x += dx / d * (k.r - d);
      k.z += dz / d * (k.r - d);
    }
    const nX = dx / d, nZ = dz / d, fx = Math.sin(k.h), fz = Math.cos(k.h), into = -(fx * nX + fz * nZ) * Math.sign(k.speed || 1);
    if (into > 0.3) k.speed *= 1 - 0.75 * into;   // driving into a wall slows you
    const kin = k.kx * nX + k.kz * nZ;
    if (kin < 0) { k.kx -= kin * nX * 1.6; k.kz -= kin * nZ * 1.6; }
    if (vx || vz) { k.kx += vx / k.mass; k.kz += vz / k.mass; }
    return true;
  }

  function knock(m, k, dx, dz, force, up) {
    const d = Math.hypot(dx, dz) || 1;
    k.kx += dx / d * force / k.mass;
    k.kz += dz / d * force / k.mass;
    if (up) { k.grounded = false; k.vy = Math.max(k.vy, up / Math.sqrt(k.mass)); }
  }

  function hitMover(m, k, mv) {
    const t = m.time;
    if (mv.type !== 'slide' && k.hitBy === mv && t < k.hitT) return;   // one knock per pass, not one every frame
    const mark = function () { k.hitBy = mv; k.hitT = t + 0.5; };
    if (mv.type === 'spikes' || mv.type === 'spikeslide') {
      const b = mv.type === 'spikes' ? mv : slideBox(mv, t);
      if (Math.abs(k.y - mv.y) > mv.h + 0.5) return;
      const nx = clamp(k.x, b.x0, b.x1), nz = clamp(k.z, b.z0, b.z1);
      if (Math.hypot(k.x - nx, k.z - nz) < k.r) k.spiked = mv.type;
      return;
    }
    if (mv.type === 'slide') {
      const b = slideBox(mv, t), b2 = slideBox(mv, t + 0.05);
      if (bump(k, b, 0, 0)) {
        const vx = (b2.cx - b.cx) / 0.05, vz = (b2.cz - b.cz) / 0.05;
        knock(m, k, k.x - b.cx + vx * 0.3, k.z - b.cz + vz * 0.3, 9 + Math.hypot(vx, vz) * 0.6, 0);
        m.emit('thud', k);
      }
    } else if (mv.type === 'spin') {
      if (Math.abs(k.y - mv.y) > 1.6) return;
      const bar = spinBar(mv, t), ex = bar.bx - bar.ax, ez = bar.bz - bar.az, len2 = ex * ex + ez * ez;
      const u = clamp(((k.x - bar.ax) * ex + (k.z - bar.az) * ez) / len2, 0, 1), px = bar.ax + ex * u, pz = bar.az + ez * u;
      const d = Math.hypot(k.x - px, k.z - pz);
      if (d < k.r + 0.5) {
        const side = Math.sign((k.x - mv.x) * -ez + (k.z - mv.z) * ex) || 1;   // the side the bar is sweeping towards
        const along = Math.hypot(px - mv.x, pz - mv.z);
        knock(m, k, -ez * side * Math.sign(mv.speed), ex * side * Math.sign(mv.speed), 7 + along * Math.abs(mv.speed) * 0.7, 2.5);
        k.x += (k.x - px) / (d || 1) * (k.r + 0.5 - d);
        k.z += (k.z - pz) / (d || 1) * (k.r + 0.5 - d);
        mark();
        m.emit('thud', k);
      }
    } else if (mv.type === 'swing') {
      const ball = swingBall(mv, t), d = Math.hypot(k.x - ball.x, k.z - ball.z);
      if (d < k.r + 1.5 && Math.abs(k.y + 0.6 - ball.y) < 2.2) {
        const v = Math.cos(t * Math.PI * 2 / mv.period + mv.phase);   // which way the ball is moving
        knock(m, k, mv.axis === 'x' ? v : (k.x - ball.x) * 0.2, mv.axis === 'z' ? v : (k.z - ball.z) * 0.2, 10, 2.5);
        mark();
        m.emit('thud', k);
      }
    } else if (mv.type === 'bumper') {
      const d = Math.hypot(k.x - mv.x, k.z - mv.z);
      if (d < k.r + mv.r && Math.abs(k.y - mv.y) < 1.5) {
        k.x = mv.x + (k.x - mv.x) / (d || 1) * (k.r + mv.r);
        k.z = mv.z + (k.z - mv.z) / (d || 1) * (k.r + mv.r);
        knock(m, k, k.x - mv.x, k.z - mv.z, 14, 0);
        k.speed *= 0.6;
        m.emit('boing', k);
      }
    }
  }

  function bumpKarts(m) {
    const ks = m.karts;
    for (let i = 0; i < ks.length; i++) {
      for (let j = i + 1; j < ks.length; j++) {
        const a = ks[i], b = ks[j];
        if (!a.alive || !b.alive || Math.abs(a.y - b.y) > 1.5) continue;
        const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), need = a.r + b.r;
        if (d >= need || d < 0.001) continue;
        const push = (need - d) / 2;
        a.x -= dx / d * push; a.z -= dz / d * push;
        b.x += dx / d * push; b.z += dz / d * push;
        const hit = Math.abs(a.speed - b.speed) * 0.35 + 3;
        knock(m, a, -dx, -dz, hit * b.mass, 0);
        knock(m, b, dx, dz, hit * a.mass, 0);
        if (m.ram) { m.ram(a, b); m.ram(b, a); }
      }
    }
  }

  // ---------- Battle ----------

  // opts = { arena, bots, skill, time, players: [{ name, color }] }
  function Battle(opts) {
    const A = ARENAS[opts.arena] || ARENAS[0];
    this.kind = 'battle';
    this.arena = A;
    this.level = new Level(A.name);
    A.build(this.level);
    this.icy = !!A.icy;
    this.cfg = SKILLS[opts.skill] || SKILLS.normal;
    this.botSpeed = this.cfg.speed;
    this.topSpeed = 19;
    this.time = 0;
    this.clock = opts.time || 180;
    this.over = false;
    this.karts = [];
    this.shots = [];
    this.blasts = [];
    this.beams = [];
    this.feed = [];
    this.events = [];
    this.boxes = this.level.boxes.map(function (b) { return { x: b.x, y: b.y, z: b.z, t: 0 }; });
    const self = this;
    opts.players.forEach(function (p, i) { self.karts.push(makeKart(p.name, p.color, true, i, 'medium')); });
    const names = NAMES.slice().sort(function () { return Math.random() - 0.5; });
    for (let i = 0; i < opts.bots; i++) this.karts.push(makeKart(names[i % names.length], COLORS[(i + 2) % COLORS.length], false, -1, 'medium'));
    this.karts.forEach(function (k, i) { self.place(k, self.level.spawns[i % self.level.spawns.length]); k.shieldT = 2; });
  }

  Battle.prototype.emit = function (name, at) { this.events.push({ name: name, x: at.x, y: at.y, z: at.z }); };
  Battle.prototype.say = function (text) { this.feed.unshift({ text: text, t: 5 }); this.feed.length = Math.min(this.feed.length, 5); };

  Battle.prototype.place = function (k, sp) {
    k.x = sp.x; k.y = sp.y; k.z = sp.z; k.h = sp.h || 0;
    k.speed = 0; k.vy = 0; k.kx = k.kz = 0; k.grounded = true;
  };

  // A spawn point away from other karts.
  Battle.prototype.respawn = function (k) {
    const self = this;
    let best = null, score = -1;
    this.level.spawns.forEach(function (sp) {
      let near = 1e9;
      self.karts.forEach(function (o) { if (o !== k && o.alive) near = Math.min(near, dist2(o, sp)); });
      if (near > score) { score = near; best = sp; }
    });
    this.place(k, best);
    k.alive = true; k.hp = 100; k.item = null; k.shieldT = 2; k.boostT = k.frozenT = k.flameT = k.gatlingT = 0;
    k.lastBy = null;
  };

  Battle.prototype.hurt = function (k, dmg, by, how) {
    if (!k.alive || this.over) return;
    if (k.shieldT > 0) { this.emit('guard', k); return; }
    k.hp -= dmg;
    k.hurtT = 0.4;
    if (by && by !== k) { k.lastBy = by; k.lastByT = this.time; }
    if (k.hp <= 0) this.kill(k, by && by !== k ? by : null, how);
    else this.emit('hit', k);
  };

  Battle.prototype.kill = function (k, by, how) {
    if (!k.alive) return;
    k.alive = false;
    k.hp = 0;
    k.deaths++;
    k.respawnT = 2.5;
    k.item = null;
    if (!by && k.lastBy && this.time - k.lastByT < 5) by = k.lastBy;   // knocked off or into lava by someone
    if (by) { by.kills++; this.say(by.name + ' got ' + k.name + ' (' + how + ')'); }
    else this.say(k.name + ' ' + how);
    this.blasts.push({ x: k.x, y: k.y + 0.6, z: k.z, r: 3, t: 0.5, max: 0.5, color: k.color });
    this.emit('boom', k);
  };

  Battle.prototype.explode = function (x, y, z, radius, most, least, by, how) {
    const self = this;
    this.blasts.push({ x: x, y: y, z: z, r: radius, t: 0.45, max: 0.45 });
    this.emit('boom', { x: x, y: y, z: z });
    this.karts.forEach(function (k) {
      if (!k.alive) return;
      const d = Math.hypot(k.x - x, k.y + 0.5 - y, k.z - z);
      if (d > radius + k.r) return;
      const f = clamp(1 - d / (radius + k.r), 0, 1);
      knock(self, k, k.x - x, k.z - z, 8 + 16 * f, 4 + 4 * f);
      if (k !== by) self.hurt(k, least + (most - least) * f, by, how);   // your own blasts push you but never hurt you
    });
  };

  // Uses the kart's item.
  Battle.prototype.use = function (k) {
    const it = k.item, fx = Math.sin(k.h), fz = Math.cos(k.h), self = this;
    if (!it || k.fireT > 0) return;
    k.item = null;
    k.fireT = 0.3;
    const shot = function (type, angle, speed, extra) {
      const a = k.h + (angle || 0), s = { type: type, x: k.x + Math.sin(a) * (k.r + 1), y: k.y + 0.7, z: k.z + Math.cos(a) * (k.r + 1), vx: Math.sin(a) * speed, vy: 0, vz: Math.cos(a) * speed, by: k, life: 3, age: 0 };
      if (extra) Object.keys(extra).forEach(function (key) { s[key] = extra[key]; });
      self.shots.push(s);
      return s;
    };
    if (it === 'rocket') shot('rocket', 0, 42);
    else if (it === 'homing') shot('homing', 0, 30, { life: 4.5 });
    else if (it === 'triple') { shot('rocket', -0.18, 40, { small: true }); shot('rocket', 0, 40, { small: true }); shot('rocket', 0.18, 40, { small: true }); }
    else if (it === 'gatling') k.gatlingT = 2.5;
    else if (it === 'mine') self.shots.push({ type: 'mine', x: k.x - fx * (k.r + 1.4), y: k.y, z: k.z - fz * (k.r + 1.4), vx: 0, vy: 0, vz: 0, by: k, life: 25, age: 0 });
    else if (it === 'bomb') shot('bomb', 0, 20, { vy: 10, life: 3 });
    else if (it === 'laser') k.laserT = 0.25;
    else if (it === 'shock') {
      this.blasts.push({ x: k.x, y: k.y + 0.3, z: k.z, r: 10, t: 0.5, max: 0.5, ring: true });
      this.emit('boom', k);
      this.karts.forEach(function (o) {
        const d = dist2(o, k);
        if (o === k || !o.alive || d > 10 || Math.abs(o.y - k.y) > 3) return;
        knock(self, o, o.x - k.x, o.z - k.z, 22, 7);
        self.hurt(o, 60 - d * 3, k, 'Shockwave');
      });
    } else if (it === 'flame') k.flameT = 2.2;
    else if (it === 'freeze') shot('ice', 0, 34);
    else if (it === 'shield') k.shieldT = 6;
    else if (it === 'boost') k.boostT = 2.5;
    this.emit(it === 'shield' || it === 'boost' ? 'power' : 'fire', k);
  };

  // A kart boosting into another does damage.
  Battle.prototype.ram = function (a, b) {
    if (a.boostT > 0 && b.alive && a.speed > 12 && !(b.ramT > this.time)) { b.ramT = this.time + 0.6; this.hurt(b, 50, a, 'Turbo ram'); }
  };

  Battle.prototype.stepShots = function (dt) {
    const L = this.level, self = this;
    this.shots = this.shots.filter(function (s) {
      s.age += dt;
      s.life -= dt;
      if (s.type === 'homing') {   // turns toward the nearest kart in front
        let target = null, best = 60;
        self.karts.forEach(function (k) {
          if (k === s.by || !k.alive) return;
          const d = dist2(k, s), a = Math.abs(wrap(Math.atan2(k.x - s.x, k.z - s.z) - Math.atan2(s.vx, s.vz)));
          if (d < best && a < 1.3) { best = d; target = k; }
        });
        if (target) {
          const want = Math.atan2(target.x - s.x, target.z - s.z), have = Math.atan2(s.vx, s.vz), turn = clamp(wrap(want - have), -3 * dt, 3 * dt), sp = Math.hypot(s.vx, s.vz);
          s.vx = Math.sin(have + turn) * sp; s.vz = Math.cos(have + turn) * sp;
        }
      }
      if (s.type === 'bomb') s.vy -= GRAVITY * 0.8 * dt;
      s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
      const g = L.ground(s.x, s.z, s.y + 0.3, self.time).y;
      const into = L.inSolid(s.x, s.y, s.z) || (s.type !== 'mine' && s.y < g - 0.2) || s.y < L.killY;
      if (s.type === 'mine') {
        if (s.y > g) { s.vy -= GRAVITY * dt; } else { s.y = g; s.vy = 0; }
        const hit = s.age > 0.6 && self.karts.filter(function (k) { return k.alive && k !== s.by && Math.hypot(k.x - s.x, k.z - s.z) < k.r + 1 && Math.abs(k.y - s.y) < 1.5; })[0];
        if (hit) { self.explode(s.x, s.y + 0.4, s.z, 3.5, 100, 40, s.by, 'Mine'); return false; }
        return s.life > 0;
      }
      if (s.type === 'bomb') {
        if (into || s.y <= g + 0.05 || s.life <= 0) { self.explode(s.x, Math.max(g, s.y) + 0.5, s.z, 9, 100, 35, s.by, 'Big bomb'); return false; }
        return true;
      }
      const hit = self.karts.filter(function (k) { return k.alive && (k !== s.by || s.age > 1) && Math.hypot(k.x - s.x, k.y + 0.6 - s.y, k.z - s.z) < k.r + 0.7; })[0];
      if (hit || into || s.life <= 0) {
        if (s.type === 'bullet') { if (hit) self.hurt(hit, 7, s.by, 'Gatling gun'); }
        else if (s.type === 'ice') { if (hit) { if (hit.shieldT <= 0) hit.frozenT = 2.5; self.hurt(hit, 15, s.by, 'Freeze ray'); } self.emit('ice', s); }
        else self.explode(s.x, s.y, s.z, 3.2, s.small ? 60 : 100, s.small ? 25 : 45, s.by, s.type === 'homing' ? 'Homing rocket' : s.small ? 'Triple rocket' : 'Rocket');
        return false;
      }
      return true;
    });
  };

  Battle.prototype.stepWeapons = function (k, dt) {
    const self = this;
    k.fireT -= dt; k.shieldT -= dt; k.boostT -= dt; k.frozenT -= dt; k.hurtT -= dt;
    if (k.gatlingT > 0) {
      k.gatlingT -= dt;
      k.gunT -= dt;
      if (k.gunT <= 0) {
        k.gunT = 0.08;
        const a = k.h + rand(-0.05, 0.05);
        this.shots.push({ type: 'bullet', x: k.x + Math.sin(a) * (k.r + 1), y: k.y + 0.7, z: k.z + Math.cos(a) * (k.r + 1), vx: Math.sin(a) * 70, vy: 0, vz: Math.cos(a) * 70, by: k, life: 0.7, age: 0 });
        this.emit('gun', k);
      }
    }
    if (k.flameT > 0) {
      k.flameT -= dt;
      this.karts.forEach(function (o) {
        if (o === k || !o.alive) return;
        const d = dist2(o, k), a = Math.abs(wrap(Math.atan2(o.x - k.x, o.z - k.z) - k.h));
        if (d < 11 && a < 0.5 && Math.abs(o.y - k.y) < 2) self.hurt(o, 45 * dt, k, 'Flamethrower');
      });
    }
    if (k.laserT > 0) {
      k.laserT -= dt;
      if (k.laserT <= 0) {   // fires after a short charge
        const fx = Math.sin(k.h), fz = Math.cos(k.h);
        let end = 60, victim = null;
        for (let d = 1; d < 60; d += 0.5) if (this.level.inSolid(k.x + fx * d, k.y + 0.7, k.z + fz * d)) { end = d; break; }
        this.karts.forEach(function (o) {
          if (o === k || !o.alive) return;
          const along = (o.x - k.x) * fx + (o.z - k.z) * fz, side = Math.abs((o.x - k.x) * fz - (o.z - k.z) * fx);
          if (along > 0 && along < end && side < o.r + 0.6 && Math.abs(o.y - k.y) < 1.8 && (!victim || along < victim.along)) victim = { k: o, along: along };
        });
        if (victim) end = victim.along;
        this.beams.push({ x: k.x, y: k.y + 0.7, z: k.z, h: k.h, len: end, t: 0.3 });
        this.emit('laser', k);
        if (victim) this.hurt(victim.k, 100, k, 'Laser');
      }
    }
  };

  Battle.prototype.step = function (dt, inputs) {
    if (this.over) return;
    this.events.length = 0;
    this.time += dt;
    this.clock -= dt;
    const self = this, L = this.level;
    this.karts.forEach(function (k) {
      if (!k.alive) { if ((k.respawnT -= dt) <= 0) self.respawn(k); return; }
      const inp = k.human ? inputs[k.slot] || blankInput() : battleBot(self, k, dt);
      drive(self, k, inp, dt);
      if (inp.fire && k.frozenT <= 0) self.use(k);
      self.stepWeapons(k, dt);
      if (k.y < L.killY) self.kill(k, null, 'fell off');
      else if (k.grounded && k.ground && k.ground.lava) self.kill(k, null, 'fell in the lava');
    });
    bumpKarts(this);
    this.stepShots(dt);
    this.boxes.forEach(function (b) {
      if (b.t > 0) { b.t -= dt; return; }
      const k = self.karts.filter(function (o) { return o.alive && !o.item && o.gatlingT <= 0 && o.flameT <= 0 && Math.hypot(o.x - b.x, o.z - b.z) < 2 && Math.abs(o.y - b.y) < 2; })[0];
      if (k) { k.item = randomItem(); b.t = 5; self.emit('pickup', k); }
    });
    const age = function (o) { return (o.t -= dt) > 0; };
    this.blasts = this.blasts.filter(age);
    this.beams = this.beams.filter(age);
    this.feed = this.feed.filter(age);
    if (this.clock <= 0) {
      this.clock = 0;
      this.over = true;
      this.ranking = this.karts.slice().sort(function (a, b) { return b.kills - a.kills || a.deaths - b.deaths; });
    }
  };

  function battleBot(m, k, dt) {
    const ai = k.ai, cfg = m.cfg, L = m.level, inp = blankInput();
    ai.t -= dt;
    if (ai.t <= 0) {
      ai.t = cfg.think * rand(0.8, 1.2);
      let target = null, best = 70;
      m.karts.forEach(function (o) {
        if (o === k || !o.alive) return;
        const d = dist2(o, k) * (Math.abs(wrap(Math.atan2(o.x - k.x, o.z - k.z) - k.h)) < 1 ? 0.7 : 1);
        if (d < best && L.clear(k, o, k.y + 0.8)) { best = d; target = o; }
      });
      if (target !== ai.target) ai.ready = m.time + cfg.react;
      ai.target = target;
      ai.wantFire = false;
      const it = k.item, d = target ? dist2(target, k) : 1e9;
      const ang = target ? Math.abs(wrap(Math.atan2(target.x - k.x, target.z - k.z) - k.h)) : 9;
      if (!it && k.gatlingT <= 0 && k.flameT <= 0) {
        let box = null, bd = 1e9;
        m.boxes.forEach(function (b) { const bdist = dist2(b, k); if (b.t <= 0 && bdist < bd && Math.abs(b.y - k.y) < 3.5) { bd = bdist; box = b; } });
        if (!box) m.boxes.forEach(function (b) { const bdist = dist2(b, k); if (b.t <= 0 && bdist < bd) { bd = bdist; box = b; } });
        ai.goal = box || target || ai.wander;
      } else {
        ai.goal = target || ai.goal;
        ai.holdT += cfg.think;
        const aimed = ang < cfg.aim + 0.04;
        if (it === 'mine') ai.wantFire = m.karts.some(function (o) { return o !== k && o.alive && dist2(o, k) < 16 && Math.abs(wrap(Math.atan2(o.x - k.x, o.z - k.z) - k.h)) > 2; }) || ai.holdT > 4;
        else if (it === 'shield') ai.wantFire = (target && d < 14) || ai.holdT > 5 || k.hp < 50;
        else if (it === 'boost') ai.wantFire = ai.goal && dist2(ai.goal, k) > 25 && ang < 0.25;
        else if (it === 'shock') ai.wantFire = target && d < 8;
        else if (it === 'flame') ai.wantFire = target && d < 10 && ang < 0.45;
        else if (it === 'bomb') ai.wantFire = target && d > 10 && d < 30 && ang < 0.35;
        else if (it === 'homing') ai.wantFire = target && d < 50 && ang < 0.9;
        else if (it) ai.wantFire = target && aimed && d < (it === 'laser' ? 55 : 40);
        if (k.gatlingT > 0 || k.flameT > 0) ai.goal = target || ai.goal;
      }
      if (!ai.goal || (ai.goal === ai.wander && dist2(ai.wander, k) < 6)) {
        const sp = pick(L.boxes);
        ai.wander = { x: sp.x, y: sp.y, z: sp.z };
        if (!ai.goal) ai.goal = ai.wander;
      }
    }
    if (ai.wantFire && m.time >= ai.ready) { inp.fire = true; ai.wantFire = false; ai.holdT = 0; }
    steerTo(m, k, viaRamp(m, k, ai.goal), inp, dt, true);
    return inp;
  }

  // When a goal is on a different level (a hilltop, a mesa, another roof), head for the best ramp first.
  function viaRamp(m, k, goal) {
    if (!goal || goal.y == null || Math.abs(goal.y - k.y) < 1.2) return goal;
    const L = m.level;
    if (!L.ramps) L.ramps = L.floors.filter(function (f) { return f.axis; }).map(function (f) { return { x: (f.x0 + f.x1) / 2, z: (f.z0 + f.z1) / 2, y: (f.y + f.y2) / 2 }; });
    let best = null, score = 1e9;
    L.ramps.forEach(function (r) { const sc = dist2(k, r) + dist2(r, goal); if (sc < score) { score = sc; best = r; } });
    return best && dist2(k, best) > 3 ? best : goal;
  }

  // Bot steering: head for a goal, look ahead for walls and drops, and back up when stuck.
  function steerTo(m, k, goal, inp, dt, careful) {
    const ai = k.ai, L = m.level;
    if (ai.backT > 0) {
      ai.backT -= dt;
      inp.throttle = -1;
      inp.steer = ai.side;
      return;
    }
    if (!goal) { inp.throttle = 0.5; return; }
    let want = wrap(Math.atan2(goal.x - k.x, goal.z - k.z) - k.h);
    let slow = false;
    if (careful) {
      // Try directions near the one we want and take the closest one with no wall, drop or lava ahead.
      const safe = function (a) {
        let y = k.y;
        for (let d = 2; d <= 8; d += 2) {
          const x = k.x + Math.sin(k.h + a) * d, z = k.z + Math.cos(k.h + a) * d;
          if (L.inSolid(x, y + 0.6, z)) return false;
          const g = L.ground(x, z, y + STEP_UP, m.time);
          if (g.y < y - 1.5 || (g.f && g.f.lava)) return false;
          y = g.y;
        }
        return true;
      };
      const options = [];
      for (let a = -1.2; a <= 1.21; a += 0.3) options.push(a);
      options.sort(function (a, b) { return Math.abs(a - clamp(want, -1.2, 1.2)) - Math.abs(b - clamp(want, -1.2, 1.2)); });
      const ok = options.filter(safe)[0];
      if (ok == null) { slow = true; want = ai.side * 1.2; }
      else if (Math.abs(ok - want) > 0.05) want = ok;
    }
    inp.steer = clamp(want * 2.2, -1, 1);
    inp.throttle = slow ? -0.6 : Math.abs(want) > 1.4 ? 0.35 : 1;
    ai.stuck = Math.abs(k.speed) < 2 && inp.throttle > 0 ? ai.stuck + dt : 0;
    if (ai.stuck > 1) { ai.stuck = 0; ai.backT = 0.8; ai.side = Math.random() < 0.5 ? -1 : 1; }
  }

  // ---------- Race ----------

  // opts = { track, bots, skill, players: [{ name, color, size }] }
  function Race(opts) {
    this.kind = 'race';
    this.trackIndex = opts.track || 0;
    this.level = buildTrack(this.trackIndex);
    this.cfg = SKILLS[opts.skill] || SKILLS.normal;
    this.botSpeed = this.cfg.speed;
    this.topSpeed = 23;
    this.icy = false;
    this.time = -3;   // counts up from -3: the start countdown
    this.over = false;
    this.karts = [];
    this.feed = [];
    this.events = [];
    this.shots = []; this.blasts = []; this.beams = [];
    const self = this;
    opts.players.forEach(function (p, i) { self.karts.push(makeKart(p.name, p.color, true, i, p.size)); });
    const names = NAMES.slice().sort(function () { return Math.random() - 0.5; });
    for (let i = 0; i < opts.bots; i++) this.karts.push(makeKart(names[i % names.length], COLORS[(i + 2) % COLORS.length], false, -1, 'medium'));
    this.karts.forEach(function (k, i) { const sp = self.level.spawns[i % self.level.spawns.length]; k.x = sp.x; k.y = 0; k.z = sp.z; k.h = 0; });
  }

  Race.prototype.emit = Battle.prototype.emit;
  Race.prototype.say = Battle.prototype.say;

  Race.prototype.toCheckpoint = function (k) {
    const c = this.level.checkpoints[k.cp];
    k.x = c.x + Math.cos(c.h) * ((this.karts.indexOf(k) % 3) - 1) * 2.2;
    k.z = c.z - Math.sin(c.h) * ((this.karts.indexOf(k) % 3) - 1) * 2.2;
    k.y = c.y; k.roadY = c.y; k.h = c.h; k.speed = 0; k.vy = 0; k.kx = k.kz = 0; k.grounded = true; k.boostT = 0;
    k.wp = c.wp;
    k.falls++;
  };

  // How far along the track a kart is, for placing karts 1st, 2nd and so on.
  Race.prototype.progress = function (k) {
    if (k.finished) return 1e6 - k.finishTime;
    const w = this.level.waypoints[Math.min(k.wp, this.level.waypoints.length - 1)];
    return k.wp * 1000 - dist2(k, w);
  };

  Race.prototype.places = function () {
    const self = this;
    return this.karts.slice().sort(function (a, b) { return self.progress(b) - self.progress(a); });
  };

  Race.prototype.step = function (dt, inputs) {
    if (this.over) return;
    this.events.length = 0;
    const was = this.time;
    this.time += dt;
    if (this.time < 0) { if (Math.ceil(this.time) !== Math.ceil(was)) this.emit('tick', this.karts[0]); return; }
    if (was < 0) this.emit('go', this.karts[0]);
    const self = this, L = this.level, wps = L.waypoints;
    this.karts.forEach(function (k) {
      if (k.finished) { drive(self, k, { throttle: 0.2, steer: 0, fire: false, hop: false }, dt); return; }
      const inp = k.human ? inputs[k.slot] || blankInput() : raceBot(self, k, dt);
      drive(self, k, inp, dt);
      if (k.spiked) { k.spiked = false; self.emit('spike', k); self.toCheckpoint(k); if (k.human) self.say(k.name + ' hit the spikes!'); }
      if (!k.human && (k.ai.lost += Math.abs(k.speed) < 3 ? dt : -k.ai.lost) > 4) { k.ai.lost = 0; self.toCheckpoint(k); }   // a stuck bot starts again from its checkpoint
      if (inp.fire && k.human) self.toCheckpoint(k);   // Action 1 in a race: back to the last checkpoint
      k.boostT -= dt;
      // Moving along the waypoints and checkpoints
      for (let n = 0; n < 4 && k.wp < wps.length - 1; n++) {
        // Passed the next waypoint once you are beyond it along the road, or close to it.
        const a = wps[k.wp], b = wps[k.wp + 1], ex = b.x - a.x, ez = b.z - a.z;
        const t = ((k.x - a.x) * ex + (k.z - a.z) * ez) / (ex * ex + ez * ez || 1);
        if (t >= 1 || dist2(k, b) < 2.5) k.wp++; else break;
      }
      const next = L.checkpoints[k.cp + 1];
      if (next && dist2(k, next) < 9 && Math.abs(k.y - next.y) < 4) { k.cp++; if (k.human) self.emit('check', k); }
      // Fallen well below the last road you touched: back to the checkpoint.
      if (k.grounded) k.roadY = k.y;
      if (k.y < (k.roadY == null ? L.checkpoints[k.cp].y : k.roadY) - 12) { self.toCheckpoint(k); self.emit('fall', k); }
      if (k.grounded && k.ground && k.ground.finish) {
        k.finished = true;
        k.finishTime = self.time;
        self.say(k.name + ' finished! ' + KG.fmtTime(self.time));
        self.emit(k.human ? 'win' : 'check', k);
      }
    });
    bumpKarts(this);
    this.feed = this.feed.filter(function (f) { return (f.t -= dt) > 0; });
    const humans = this.karts.filter(function (k) { return k.human; }), watch = humans.length ? humans : this.karts;
    if (watch.every(function (k) { return k.finished; }) || this.time > 600) this.over = true;
  };

  function raceBot(m, k, dt) {
    const inp = blankInput(), wps = m.level.waypoints, ai = k.ai;
    const target = wps[Math.min(k.wp + 1, wps.length - 1)];
    const want = wrap(Math.atan2(target.x - k.x, target.z - k.z) - k.h);
    inp.steer = clamp(want * 2.5, -1, 1);
    // The safe speed for the next stretch: brake for corners, zigzags and obstacles ahead.
    let limit = 99, ahead = 0;
    for (let i = k.wp + 1; i < wps.length && ahead < 26; i++) {
      ahead += i === k.wp + 1 ? dist2(k, wps[i]) : dist2(wps[i - 1], wps[i]);
      limit = Math.min(limit, (wps[i].slow || 99) + ahead * 0.5);
    }
    limit = Math.min(limit, Math.abs(want) > 0.5 ? 9 : 99);
    inp.throttle = k.speed > limit + 1 ? -1 : k.speed > limit ? 0 : 1;
    // Spike rollers ahead: wait if one will be in the way while we cross its path.
    const fx = Math.sin(k.h), fz = Math.cos(k.h), v = Math.max(0, k.speed), acc = 17;
    const timeTo = function (d) { return d <= 0 ? 0 : (-v + Math.sqrt(v * v + 2 * acc * d)) / acc; };
    ai.waited = false;
    m.level.movers.forEach(function (mv) {
      if (mv.type !== 'spikeslide') return;
      const cx = (mv.ax + mv.bx) / 2 - k.x, cz = (mv.az + mv.bz) / 2 - k.z, along = cx * fx + cz * fz;
      if (along < -2 || along > 14 || Math.abs(cx * fz - cz * fx) > 7) return;
      const pad = k.r + 0.8, reach = mv.d / 2 + pad;
      for (let s = 0; s <= 4; s++) {
        const d = along - reach + s / 4 * reach * 2, b = slideBox(mv, m.time + timeTo(d) + 0.15);
        const px = k.x + fx * d, pz = k.z + fz * d;
        if (px > b.x0 - pad && px < b.x1 + pad && pz > b.z0 - pad && pz < b.z1 + pad) {
          // Still short of it: wait (not counted as stuck), but never more than 4 seconds in a row.
          if (along - reach > 0.5 && (ai.waitT = (ai.waitT || 0) + dt) < 4) { inp.throttle = k.speed > 0.5 ? -1 : 0; ai.lost = -1; ai.waited = true; }
          return;
        }
      }
    });
    if (!ai.waited) ai.waitT = 0;
    ai.lost = ai.lost || 0;
    return inp;
  }

  KG.karts = {
    Battle: Battle, Race: Race, ARENAS: ARENAS, TRACKS: TRACKS, ITEMS: ITEMS, SIZES: SIZES, SKILLS: SKILLS,
    buildTrack: buildTrack, blankInput: blankInput, slideBox: slideBox, spinBar: spinBar, swingBall: swingBall, topOf: topOf
  };
})();
