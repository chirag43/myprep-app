// Turbo Karts, part 3: the lobby, controls, 3D drawing, split screen and HUD.
(function () {
  'use strict';

  const KG = window.KG, K = KG.karts, G3 = KG.kart3d;
  const W = 960, H = 540;
  const place = G3.place, rgb = G3.rgb;

  const ACTIONS = [
    ['up', 'Accelerate'], ['down', 'Brake / reverse'], ['left', 'Steer left'], ['right', 'Steer right'],
    ['item', 'Use item (race: back to checkpoint)'], ['hop', 'Hop']
  ];
  const DEFAULT_KEYS = {
    p1: { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD', item: 'KeyF', hop: 'KeyG' },
    p2: { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', item: 'KeyK', hop: 'KeyL' }
  };
  const RESERVED = /^(Escape|Meta|Control|Alt|F\d|OS|ContextMenu|Tab|CapsLock|Fn)/;

  // Saved choices, checked so a damaged backup can't break the game.
  function cleanPrefs(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    const keys = JSON.parse(JSON.stringify(DEFAULT_KEYS)), used = {};
    let ok = raw.keys && typeof raw.keys === 'object';
    ['p1', 'p2'].forEach(function (p) {
      ACTIONS.forEach(function (a) {
        const v = ok && raw.keys[p] && raw.keys[p][a[0]];
        if (typeof v !== 'string' || !/^\w{1,24}$/.test(v) || RESERVED.test(v) || used[v]) ok = false; else used[v] = true;
      });
    });
    if (ok) ['p1', 'p2'].forEach(function (p) { ACTIONS.forEach(function (a) { keys[p][a[0]] = raw.keys[p][a[0]]; }); });
    const num = function (v, lo, hi, d) { v = Math.round(Number(v)); return v >= lo && v <= hi ? v : d; };
    const size = function (v) { return K.SIZES[v] ? v : 'medium'; };
    return {
      keys: keys, mode: raw.mode === 'race' ? 'race' : 'battle', players: raw.players === 2 ? 2 : 1,
      arena: num(raw.arena, 0, K.ARENAS.length - 1, 0), track: num(raw.track, 0, K.TRACKS.length - 1, 0),
      bots: num(raw.bots, 0, 9, 5), raceBots: num(raw.raceBots, 0, 7, 3), skill: K.SKILLS[raw.skill] ? raw.skill : 'normal',
      minutes: [2, 3, 5].indexOf(raw.minutes) >= 0 ? raw.minutes : 3, size1: size(raw.size1), size2: size(raw.size2)
    };
  }

  function keyName(code) {
    const names = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Space: 'Space' };
    return names[code] || code.replace(/^Key|^Digit/, '').replace(/(Left|Right)$/, ' $1');
  }

  function ordinal(n) { return n + (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'); }

  // ---------- Colours ----------

  const ARENA_LOOK = {
    'Green Park': { sky: '#9fd8ff', ground: { grass: ['#6cc04a', '#5aa83c'] } },
    'Desert Mesa': { sky: '#ffd9a0', ground: { sand: ['#e8c27a', '#d9ad62'] } },
    'Ice Rink': { sky: '#d8ecff', ground: { ice: ['#cfeaff', '#b8dcf5'] } },
    'Lava Castle': { sky: '#3a2633', ground: { stone: ['#8b8796', '#7a7685'] } },
    'Sky Roofs': { sky: '#86c5ff', ground: {} }
  };
  const TRACK_LOOK = {
    meadow: { sky: '#9fd8ff', road: '#8a93a8', road2: '#7d869b', edge: '#5aa83c', accent: '#ffd93d' },
    candy: { sky: '#ffd1ea', road: '#ff8fc7', road2: '#ffa8d6', edge: '#fff2a8', accent: '#7ee0ff' },
    desert: { sky: '#ffd9a0', road: '#c9965a', road2: '#b9864c', edge: '#e8c27a', accent: '#ff7043' },
    snow: { sky: '#e3f1ff', road: '#d7e7f7', road2: '#c3d6ea', edge: '#ffffff', accent: '#4da3ff' },
    jungle: { sky: '#bfe8b0', road: '#6b5a3e', road2: '#5c4d34', edge: '#3c8a3a', accent: '#ffd93d' },
    neon: { sky: '#1b1335', road: '#2a2350', road2: '#342b62', edge: '#ff4fd8', accent: '#35f0ff' },
    volcano: { sky: '#4a2a2a', road: '#4a4048', road2: '#3d343c', edge: '#ff6a2a', accent: '#ffd93d' },
    cloud: { sky: '#cfe4ff', road: '#ffffff', road2: '#e8f0ff', edge: '#a6c8ff', accent: '#ffb3d1' },
    space: { sky: '#0c0f22', road: '#4b5170', road2: '#3f4561', edge: '#8a7dff', accent: '#4cd97b' },
    gold: { sky: '#2a2140', road: '#d4a72c', road2: '#c09523', edge: '#fff2b3', accent: '#ff5d5d' }
  };
  const SOLID_COLORS = {
    fence: '#c89b6d', hill: '#7cc05a', tree: '#7a5236', crate: '#c78a2c', mesa: '#c97f4a', wall: '#9aa0b4', cactus: '#3d9a52',
    board: '#ffffff', block: '#a9c7e8', snowman: '#ffffff', castle: '#8b8796', tower: '#7a7685', roof: '#b85c4a', roof2: '#5b7fa8',
    roof3: '#7a6aa8', vent: '#c8cde6', chimney: '#a0522d', rail: '#eef0fa', parapet: '#d8d2c8', pillar: '#ff7043'
  };
  const FLOOR_COLORS = { bridge: '#a0785a', lava: '#ff5a1f', ramp: '#f0b54a', boost: '#35f0ff', start: '#eef0fa', finish: '#eef0fa', check: '#4cd97b', pad: null, corner: null };

  function shade(hex, k) {
    const c = rgb(hex);
    return [Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k)];
  }

  // ---------- Meshes ----------

  function buildLevel(r, m) {
    const L = m.level, S = new G3.Shape(), race = m.kind === 'race';
    const look = race ? TRACK_LOOK[L.theme] : ARENA_LOOK[m.arena.name];
    L.floors.forEach(function (f, i) {
      let top;
      if (race) {
        top = FLOOR_COLORS[f.c] || (f.c === 'pad' ? look.accent : i % 2 ? look.road : look.road2);
        if (f.c === 'narrow') top = look.edge;
      } else top = (look.ground[f.c] || [FLOOR_COLORS[f.c] || '#9aa0b4'])[0];
      const side = race ? look.edge : shade(top, 0.75);
      const thick = race ? 1.4 : f.c === 'lava' ? 0.5 : 0.6;
      if (f.axis) {
        const fn = function (x, z) { return K.topOf(f, x, z); };
        S.box(f.x0, Math.min(f.y, f.y2) - thick, f.z0, f.x1, 0, f.z1, side, top, fn);
      } else S.box(f.x0, f.y - thick, f.z0, f.x1, f.y, f.z1, side, top);
      if (f.c === 'start' || f.c === 'finish') {   // checkered strip
        const across = Math.abs(f.x1 - f.x0) > Math.abs(f.z1 - f.z0);
        for (let i2 = 0; i2 < 16; i2++) {
          const t = i2 / 16, n = 1 / 16;
          if (across) S.box(f.x0 + (f.x1 - f.x0) * t, f.y, (f.z0 + f.z1) / 2 + (i2 % 2 ? 0 : 1), f.x0 + (f.x1 - f.x0) * (t + n), f.y + 0.02, (f.z0 + f.z1) / 2 + (i2 % 2 ? 1 : 2), '#14162a');
          else S.box((f.x0 + f.x1) / 2 + (i2 % 2 ? 0 : 1), f.y, f.z0 + (f.z1 - f.z0) * t, (f.x0 + f.x1) / 2 + (i2 % 2 ? 1 : 2), f.y + 0.02, f.z0 + (f.z1 - f.z0) * (t + n), '#14162a');
        }
      }
      if (f.c === 'boost') S.box(f.x0 + 0.4, f.y, f.z0 + 0.4, f.x1 - 0.4, f.y + 0.03, f.z1 - 0.4, '#ffffff', '#b8fbff');
    });
    L.solids.forEach(function (s) {
      if (s.c === 'tree' || s.c === 'cactus' || s.c === 'snowman' || s.c === 'vent' || s.c === 'chimney' || s.c === 'tower') return;   // drawn as decor
      const col = race && s.c === 'rail' ? look.accent : race && s.c === 'wall' ? look.edge : SOLID_COLORS[s.c] || '#9aa0b4';
      S.box(s.x0, s.y0, s.z0, s.x1, s.y1, s.z1, col, s.c === 'crate' ? '#e0a64a' : s.c === 'hill' ? '#8fd66a' : null);
    });
    L.decor.forEach(function (d) {
      if (d.kind === 'tree') { S.cyl(d.x, d.y + 1.2, d.z, 0.35, 2.4, '#7a5236', 'y', 8); S.ball(d.x, d.y + 3.2, d.z, 1.7, '#3c8a3a', 7); }
      else if (d.kind === 'cactus') { S.cyl(d.x, d.y + 1.5, d.z, 0.4, 3, '#3d9a52', 'y', 8); S.cyl(d.x + 0.6, d.y + 1.8, d.z, 0.25, 1.2, '#3d9a52', 'y', 6); }
      else if (d.kind === 'snowman') { S.ball(d.x, d.y + 0.8, d.z, 0.8, '#ffffff', 7); S.ball(d.x, d.y + 1.9, d.z, 0.55, '#ffffff', 7); S.cyl(d.x, d.y + 2.6, d.z, 0.35, 0.5, '#14162a', 'y', 8); }
      else if (d.kind === 'tower') { S.cyl(d.x, d.y + 3, d.z, 3, 6, '#7a7685', 'y', 10); S.cyl(d.x, d.y + 7, d.z, 3.3, 2.4, '#a44a3f', 'y', 10, 0); }
      else if (d.kind === 'vent') S.box(d.x - d.w / 2, d.y, d.z - d.w / 2, d.x + d.w / 2, d.y + d.h, d.z + d.w / 2, '#c8cde6', '#9aa0b4');
      else if (d.kind === 'chimney') S.box(d.x - d.w / 2, d.y, d.z - d.w / 2, d.x + d.w / 2, d.y + d.h, d.z + d.w / 2, '#a0522d');
      else if (d.kind === 'beam') {
        const half = d.w / 2;
        if (d.axis === 'x') S.box(d.x - half, d.y - 0.2, d.z - 0.25, d.x + half, d.y + 0.3, d.z + 0.25, '#4a505e');
        else S.box(d.x - 0.25, d.y - 0.2, d.z - half, d.x + 0.25, d.y + 0.3, d.z + half, '#4a505e');
        const a = d.axis === 'x' ? [d.x - half, d.z] : [d.x, d.z - half], b = d.axis === 'x' ? [d.x + half, d.z] : [d.x, d.z + half];
        [a, b].forEach(function (p) { S.box(p[0] - 0.25, d.y - 7.5 - 1, p[1] - 0.25, p[0] + 0.25, d.y + 0.3, p[1] + 0.25, '#4a505e'); });
      } else if (d.kind === 'gate') {
        const across = Math.abs(Math.sin(d.h)) < 0.5, half = d.w / 2;
        const col = d.label === 'finish' ? '#ffd93d' : d.label === 'start' ? '#4cd97b' : '#35c9d6';
        const post = function (dx, dz) { S.box(d.x + dx - 0.35, d.y, d.z + dz - 0.35, d.x + dx + 0.35, d.y + 5, d.z + dz + 0.35, '#eef0fa'); };
        if (across) { post(-half, 0); post(half, 0); S.box(d.x - half - 0.4, d.y + 4.2, d.z - 0.3, d.x + half + 0.4, d.y + 5.4, d.z + 0.3, col); }
        else { post(0, -half); post(0, half); S.box(d.x - 0.3, d.y + 4.2, d.z - half - 0.4, d.x + 0.3, d.y + 5.4, d.z + half + 0.4, col); }
      }
    });
    return { mesh: r.upload(S), sky: rgb(look.sky) };
  }

  function kartShape(color) {
    const S = new G3.Shape(), dark = shade(color, 0.6);
    S.box(-0.75, 0.25, -1.1, 0.75, 0.7, 1.1, color, color);                 // body
    S.box(-0.6, 0.25, 1.1, 0.6, 0.55, 1.5, dark);                           // nose
    S.box(-0.85, 0.6, -1.35, 0.85, 0.75, -1.15, '#14162a');                 // spoiler
    S.box(-0.1, 0.25, -1.35, 0.1, 0.65, -1.15, '#14162a');
    S.box(-0.45, 0.7, -0.6, 0.45, 0.85, 0.2, '#2b2f3a');                    // seat
    S.cyl(0, 1.05, -0.2, 0.32, 0.6, color, 'y', 8);                        // driver
    S.ball(0, 1.55, -0.15, 0.36, '#f3cfa8', 7);                             // head
    S.ball(0, 1.62, -0.18, 0.38, dark, 7);                                  // helmet
    S.box(-0.25, 1.48, 0.12, 0.25, 1.62, 0.24, '#7fd4ff');                   // visor
    [[-0.8, 0.7], [0.8, 0.7], [-0.8, -0.75], [0.8, -0.75]].forEach(function (w) { S.cyl(w[0], 0.35, w[1], 0.36, 0.34, '#22252f', 'x', 10); });
    return S;
  }

  function buildPieces(r) {
    const mk = function (fn) { const S = new G3.Shape(); fn(S); return r.upload(S); };
    return {
      box: mk(function (S) { S.cube(0, 0, 0, 1.4, 1.4, 1.4, '#ffd93d', '#ff9f43'); S.cube(0, 0, 0.71, 0.5, 0.8, 0.02, '#ffffff'); S.cube(0.71, 0, 0, 0.02, 0.8, 0.5, '#ffffff'); }),
      rocket: mk(function (S) { S.cyl(0, 0, 0, 0.22, 1.1, '#eef0fa', 'z', 8); S.cyl(0, 0, 0.75, 0.22, 0.4, '#ff5d5d', 'z', 8, 0); S.cube(0, 0, -0.5, 0.7, 0.05, 0.2, '#ff5d5d'); }),
      homing: mk(function (S) { S.cyl(0, 0, 0, 0.22, 1.1, '#ffd93d', 'z', 8); S.cyl(0, 0, 0.75, 0.22, 0.4, '#a779ff', 'z', 8, 0); }),
      mine: mk(function (S) { S.cyl(0, 0.12, 0, 0.55, 0.24, '#ff5d5d', 'y', 10); S.ball(0, 0.3, 0, 0.18, '#ffd93d', 5); }),
      bomb: mk(function (S) { S.ball(0, 0, 0, 0.6, '#22252f', 8); S.cyl(0, 0.65, 0, 0.08, 0.3, '#c8cde6', 'y', 5); }),
      bullet: mk(function (S) { S.cube(0, 0, 0, 0.12, 0.12, 0.6, '#ffe066'); }),
      ice: mk(function (S) { S.ball(0, 0, 0, 0.45, '#9fe8ff', 6); }),
      blast: mk(function (S) { S.ball(0, 0, 0, 1, '#ffb347', 9); }),
      ring: mk(function (S) { S.disc(0, 0, 0, 1, '#ffffff', 28); }),
      shadow: mk(function (S) { S.disc(0, 0, 0, 1, '#000000', 16); }),
      shield: mk(function (S) { S.ball(0, 0, 0, 1, '#7fc8ff', 9); }),
      beam: mk(function (S) { S.box(-0.15, -0.15, 0, 0.15, 0.15, 1, '#ff3b3b'); }),
      flame: mk(function (S) { S.cube(0, 0, 0, 0.5, 0.5, 0.5, '#ff8a2a'); }),
      bar: mk(function (S) { S.box(-0.5, -0.35, -0.35, 0.5, 0.35, 0.35, '#ff5d5d'); }),
      post: mk(function (S) { S.cyl(0, 0.5, 0, 0.5, 1.4, '#4a505e', 'y', 10); }),
      slider: mk(function (S) { S.box(-0.5, 0, -0.5, 0.5, 1, 0.5, '#ff9f43', '#ffd93d'); }),
      ball: mk(function (S) { S.ball(0, 0, 0, 1.5, '#4a505e', 9); S.ball(0.6, 0.6, 0.6, 0.4, '#8a90a3', 5); }),
      rope: mk(function (S) { S.box(-0.08, 0, -0.08, 0.08, 1, 0.08, '#c8cde6'); }),
      // A dark block bristling with silver spikes on every side, 1 x 1 x 1 (scaled to fit).
      spikes: mk(function (S) {
        S.box(-0.42, 0, -0.42, 0.42, 0.75, 0.42, '#3a3f4f', '#555b6e');
        [-0.22, 0.22].forEach(function (u) {
          [0.2, 0.52].forEach(function (y) {
            S.cyl(0.42 + 0.14, y, u, 0.11, 0.28, '#e6e9f2', 'x', 6, 0);
            S.cyl(-0.42 - 0.14, y, u, 0.11, 0.28, '#e6e9f2', 'x', 6, 0);
            S.cyl(u, y, 0.42 + 0.14, 0.11, 0.28, '#e6e9f2', 'z', 6, 0);
            S.cyl(u, y, -0.42 - 0.14, 0.11, 0.28, '#e6e9f2', 'z', 6, 0);
          });
          [-0.22, 0.22].forEach(function (v) { S.cyl(u, 0.75 + 0.14, v, 0.11, 0.28, '#e6e9f2', 'y', 6, 0); });
        });
      }),
      bumper: mk(function (S) { S.cyl(0, 0.6, 0, 1.2, 1.2, '#ff6fb5', 'y', 14); S.cyl(0, 1.25, 0, 1.25, 0.1, '#ffd1ea', 'y', 14); })
    };
  }

  // ---------- Drawing a view ----------

  const RED_TINT = new Float32Array([1, 1, 1, 0.6]), ICE_TINT = new Float32Array([0.6, 0.85, 1, 0.55]);

  function drawScene(r, m, scene, eye, target, fov, part, now) {
    const fogFar = m.kind === 'race' ? 230 : 170;
    r.view(part, eye, target, fov, scene.sky, fogFar * 0.45, fogFar);
    r.draw(scene.mesh, place(0, 0, 0));
    const P = scene.pieces, L = m.level;
    const near = function (o, d) { return Math.hypot(o.x - eye[0], o.z - eye[2]) < (d || fogFar + 20); };

    // Moving obstacles
    L.movers.forEach(function (mv) {
      if (mv.type === 'spin') {
        if (!near(mv)) return;
        const b = K.spinBar(mv, m.time);
        r.draw(P.post, place(mv.x, mv.y - 0.6, mv.z));
        r.draw(P.bar, place(mv.x, mv.y, mv.z, -b.a, 0, 0, mv.len, 1, 1));
      } else if (mv.type === 'slide') {
        const b = K.slideBox(mv, m.time);
        if (near({ x: b.cx, z: b.cz })) r.draw(P.slider, place(b.cx, mv.y, b.cz, 0, 0, 0, mv.w, mv.h, mv.d));
      } else if (mv.type === 'swing') {
        if (!near(mv)) return;
        const b = K.swingBall(mv, m.time);
        r.draw(P.ball, place(b.x, b.y, b.z));
        for (let i = 1; i < 8; i++) {   // the rope, as a chain of links from the pivot to the ball
          const t = i / 8;
          r.draw(P.rope, place(mv.x + (b.x - mv.x) * t, mv.y + (b.y - mv.y) * t, mv.z + (b.z - mv.z) * t, 0, 0, 0, 1, 0.5, 1));
        }
      } else if (mv.type === 'spikes' && near(mv)) {
        r.draw(P.spikes, place(mv.x, mv.y, mv.z, 0, 0, 0, mv.x1 - mv.x0, mv.h, mv.z1 - mv.z0));
      } else if (mv.type === 'spikeslide') {
        const b = K.slideBox(mv, m.time);
        if (near({ x: b.cx, z: b.cz })) r.draw(P.spikes, place(b.cx, mv.y, b.cz, now * 3, 0, 0, mv.w, mv.h, mv.d));
      } else if (mv.type === 'bumper' && near(mv)) {
        r.draw(P.bumper, place(mv.x, mv.y, mv.z, 0, 0, 0, 1, 1 + Math.sin(now * 8) * 0.04, 1));
      }
    });

    // Mystery boxes
    if (m.boxes) m.boxes.forEach(function (b) {
      if (b.t > 0 || !near(b)) return;
      r.draw(P.box, place(b.x, b.y + 1.2 + Math.sin(now * 3 + b.x) * 0.2, b.z, now * 1.5, 0.3, 0.2), { glow: 0.25 });
    });

    // Karts
    m.karts.forEach(function (k) {
      if (!k.alive || !near(k)) return;
      const mesh = scene.karts.get(k);
      const tint = k.frozenT > 0 ? ICE_TINT : k.hurtT > 0 ? RED_TINT : null;
      r.draw(mesh, place(k.x, k.y, k.z, k.h, k.pitch, 0, k.s), { tint: tint });
      if (k.boostT > 0) {
        for (let i = 0; i < 3; i++) r.draw(P.flame, place(k.x - Math.sin(k.h) * (1.6 + i * 0.5) * k.s, k.y + 0.5, k.z - Math.cos(k.h) * (1.6 + i * 0.5) * k.s, now * 9 + i, 0, 0, 0.9 - i * 0.2), { glow: 1, alpha: 0.8 });
      }
      if (k.flameT > 0) {
        for (let i = 0; i < 7; i++) {
          const d = 2 + ((now * 14 + i * 1.7) % 9), spread = Math.sin(i * 2.3 + now * 10) * d * 0.25;
          r.draw(P.flame, place(k.x + Math.sin(k.h) * d + Math.cos(k.h) * spread, k.y + 0.8, k.z + Math.cos(k.h) * d - Math.sin(k.h) * spread, now * 5 + i, 0, 0, 0.6 + d * 0.12), { glow: 1, alpha: 0.75 });
        }
      }
      if (k.shieldT > 0) r.draw(P.shield, place(k.x, k.y + 0.9, k.z, 0, 0, 0, 1.9 * k.s), { alpha: 0.3, glow: 0.5 });
      const g = L.ground(k.x, k.z, k.y + 0.2, m.time).y;
      if (g > -1e8 && k.y - g < 8) r.draw(P.shadow, place(k.x, g + 0.04, k.z, 0, 0, 0, 1.2 * k.s), { alpha: 0.25 });
    });

    // Shots, beams and blasts
    if (m.shots) m.shots.forEach(function (s) {
      const yaw = Math.atan2(s.vx, s.vz);
      const mesh = s.type === 'homing' ? P.homing : s.type === 'mine' ? P.mine : s.type === 'bomb' ? P.bomb : s.type === 'bullet' ? P.bullet : s.type === 'ice' ? P.ice : P.rocket;
      const blink = s.type === 'mine' && Math.sin(now * 12) > 0;
      r.draw(mesh, place(s.x, s.y, s.z, yaw, 0, 0, s.small ? 0.8 : 1), { glow: s.type === 'bullet' || s.type === 'ice' || blink ? 0.8 : 0 });
    });
    if (m.beams) m.beams.forEach(function (b) { r.draw(P.beam, place(b.x, b.y, b.z, b.h, 0, 0, 1, 1, b.len), { glow: 1, alpha: b.t / 0.3 }); });
    if (m.blasts) m.blasts.forEach(function (b) {
      const k = 1 - b.t / b.max;
      if (b.ring) r.draw(P.ring, place(b.x, b.y, b.z, 0, 0, 0, b.r * (0.3 + 0.7 * k)), { glow: 1, alpha: 0.6 * (1 - k) });
      else r.draw(P.blast, place(b.x, b.y, b.z, 0, 0, 0, b.r * (0.35 + 0.65 * k)), { glow: 0.8, alpha: 0.75 * (1 - k), tint: b.color ? new Float32Array(rgb(b.color).concat([0.5])) : null });
    });
  }

  // ---------- The game ----------

  function start(root, session) {
    const h = KG.h, store = KG.store, me = session.p1, two = session.p2;
    const stage = KG.stage(root, 'Turbo Karts', session.exit), ctx = stage.ctx, hud = stage.canvas;
    const glCanvas = h('canvas', { class: 'gl' });
    hud.parentNode.insertBefore(glCanvas, hud);
    hud.classList.add('over-gl');
    if (KG.net) KG.net.show([glCanvas, hud]);   // playing together: the other laptop sees both layers
    let r = null, problem = '';
    try { r = new G3.Renderer(glCanvas); } catch (e) { problem = e.message; }

    const prefs = cleanPrefs(store.prefs(me.id, 'karts'));
    let mode = 'lobby', match = null, scene = null, people = [], clock = 0, countdown = 0, binding = null, eatClick = false;
    let held = {}, hits = {};
    const cams = [];

    function remember() { store.setPrefs(me.id, 'karts', prefs); }
    function release() { held = {}; hits = {}; }

    function choose(list, key, after) {
      const row = h('div', { class: 'row' });
      (function paint() {
        row.replaceChildren.apply(row, list.map(function (o) {
          return h('button', {
            class: 'btn' + (prefs[key] === o[0] ? ' picked' : ''), disabled: !!o[2],
            title: o[2] || '', onclick: function () { prefs[key] = o[0]; remember(); paint(); if (after) after(); }
          }, o[1]);
        }));
      })();
      return row;
    }

    function slider(key, lo, hi, label, after) {
      const out = h('strong', null), input = h('input', { type: 'range', min: String(lo), max: String(hi), value: String(prefs[key]) });
      const paint = function () { out.textContent = label(prefs[key]); };
      input.addEventListener('input', function () { prefs[key] = Number(input.value); remember(); paint(); if (after) after(); });
      paint();
      return h('div', null, out, input);
    }

    function best(person, key) {
      const s = store.data.stats[person.id];
      return s && s.games.karts && s.games.karts.best[key];
    }

    function lobby() {
      mode = 'lobby';
      match = null;
      release();
      stage.hint.textContent = '';
      if (problem) { stage.show(KG.panel('Turbo Karts needs 3D graphics', h('p', null, problem), h('p', { class: 'muted' }, 'Try a different browser, or turn on hardware acceleration in this browser’s settings.'))); return; }
      if (prefs.players === 2 && !two) prefs.players = 1;
      const settings = h('div', null);
      function paintSettings() {
        settings.replaceChildren();
        if (prefs.mode === 'battle') {
          settings.append(
            h('h3', null, 'Arena'),
            h('div', { class: 'level-grid' }, K.ARENAS.map(function (a, i) {
              return h('button', {
                class: 'btn level' + (prefs.arena === i ? ' picked' : ''), title: a.about,
                onclick: function () { prefs.arena = i; remember(); paintSettings(); }
              }, h('span', { class: 'level-num' }, i + 1), h('span', null, a.name));
            })),
            h('p', { class: 'muted' }, K.ARENAS[prefs.arena].about),
            h('div', { class: 'lobby-cols' },
              h('div', null, h('h3', null, 'Bots'), slider('bots', 0, 9, function (v) { return v + (v === 1 ? ' bot' : ' bots'); })),
              h('div', null, h('h3', null, 'Match length'), choose([[2, '2 min'], [3, '3 min'], [5, '5 min']], 'minutes'))));
        } else {
          settings.append(
            h('h3', null, 'Track'),
            h('div', { class: 'level-grid' }, K.TRACKS.map(function (t, i) {
              const b = best(me, 'race' + i);
              return h('button', {
                class: 'btn level' + (prefs.track === i ? ' picked' : ''),
                onclick: function () { prefs.track = i; remember(); paintSettings(); }
              }, h('span', { class: 'level-num' }, i + 1), h('span', null, t.name), h('span', { class: 'level-medal' }, b ? KG.fmtTime(b) : ''));
            })),
            h('p', { class: 'muted' }, 'Difficulty ' + '★'.repeat(1 + Math.round(K.TRACKS[prefs.track].hard * 4)) + ' · about 3 to 4 minutes · fall off and you go back to the last checkpoint'),
            h('div', { class: 'lobby-cols' },
              h('div', null, h('h3', null, me.name + '’s kart'), choose(Object.keys(K.SIZES).map(function (s) { return [s, K.SIZES[s].name]; }), 'size1'),
                prefs.players === 2 ? h('h3', null, two.name + '’s kart') : null,
                prefs.players === 2 ? choose(Object.keys(K.SIZES).map(function (s) { return [s, K.SIZES[s].name]; }), 'size2') : null),
              h('div', null, h('h3', null, 'Bots'), slider('raceBots', 0, 7, function (v) { return v + (v === 1 ? ' bot' : ' bots'); }))),
            h('p', { class: 'muted' }, 'Small karts speed up quicker and fit narrow paths, but get knocked about more. Large karts are steadier but slower to get going.'));
        }
        settings.append(h('h3', null, 'Bot skill'), choose(Object.keys(K.SKILLS).map(function (k) { return [k, K.SKILLS[k].name]; }), 'skill'));
      }
      paintSettings();
      const panel = KG.panel('Turbo Karts',
        h('div', { class: 'lobby-cols' },
          h('div', null, h('h3', null, 'Mode'), choose([['battle', 'Battle arena'], ['race', 'Obstacle race']], 'mode', paintSettings)),
          h('div', null, h('h3', null, 'Players'), choose([[1, '1 player'], [2, '2 players (split screen)', two ? '' : 'Pick a Player 2 on the home screen first']], 'players', paintSettings))),
        settings,
        h('div', { class: 'row' },
          h('button', { class: 'btn primary', onclick: begin }, 'Start'),
          h('button', { class: 'btn', onclick: function () { controls(lobby); } }, 'Controls')));
      panel.classList.add('lobby');
      stage.show(panel);
    }

    function controls(back) {
      binding = null;
      const note = h('p', { class: 'muted' }, 'Click a control, then press the key you want. Esc cancels. In 1-player games, player 2’s keys also drive player 1.');
      const grid = h('div', { class: 'lobby-cols' });
      function paint() {
        grid.replaceChildren.apply(grid, ['p1', 'p2'].map(function (p, n) {
          return h('div', null, h('h3', null, n ? 'Player 2' + (two ? ' (' + two.name + ')' : '') : 'Player 1 (' + me.name + ')'), ACTIONS.map(function (a) {
            const wait = binding && binding.p === p && binding.a === a[0];
            return h('div', { class: 'control-row' }, h('span', { class: 'grow' }, a[1]),
              h('button', {
                class: 'btn key' + (wait ? ' waiting' : ''), onclick: function () {
                  binding = {
                    p: p, a: a[0], done: function (code) {
                      binding = null;
                      if (code && RESERVED.test(code)) note.textContent = 'That key belongs to the browser or the pause menu. Pick another.';
                      else if (code) {
                        const old = prefs.keys[p][a[0]];
                        ['p1', 'p2'].forEach(function (q) { ACTIONS.forEach(function (b) { if (prefs.keys[q][b[0]] === code) prefs.keys[q][b[0]] = old; }); });
                        prefs.keys[p][a[0]] = code;
                        remember();
                        note.textContent = 'Saved.';
                      }
                      paint();
                    }
                  };
                  paint();
                }
              }, wait ? 'Press…' : keyName(prefs.keys[p][a[0]])));
          }));
        }));
      }
      paint();
      const panel = KG.panel('Controls', note, grid, h('div', { class: 'row' },
        h('button', { class: 'btn primary', onclick: function () { binding = null; back(); } }, 'Done'),
        h('button', { class: 'btn', onclick: function () { prefs.keys = JSON.parse(JSON.stringify(DEFAULT_KEYS)); remember(); note.textContent = 'Back to the default keys.'; paint(); } }, 'Reset')));
      panel.classList.add('lobby');
      stage.show(panel);
    }

    function begin() {
      const players = prefs.players === 2 && two ? [me, two] : [me];
      people = players;
      const list = players.map(function (p, i) { return { name: p.name, color: p.color, size: i ? prefs.size2 : prefs.size1 }; });
      match = prefs.mode === 'race'
        ? new K.Race({ track: prefs.track, bots: prefs.raceBots, skill: prefs.skill, players: list })
        : new K.Battle({ arena: prefs.arena, bots: prefs.bots, skill: prefs.skill, time: prefs.minutes * 60, players: list });
      match.settings = { mode: prefs.mode, bots: prefs.mode === 'race' ? prefs.raceBots : prefs.bots, skill: prefs.skill, track: prefs.track };
      if (scene) { r.free(scene.mesh); scene.karts.forEach(function (m) { r.free(m); }); }
      const lvl = buildLevel(r, match);
      scene = { mesh: lvl.mesh, sky: lvl.sky, pieces: scene ? scene.pieces : buildPieces(r), karts: new Map() };
      match.karts.forEach(function (k) { scene.karts.set(k, r.upload(kartShape(k.color))); });
      cams.length = 0;
      countdown = match.kind === 'battle' ? 3 : 0;
      mode = 'play';
      resume();
    }

    function resume() {
      release();
      stage.hide();
      stage.hint.textContent = 'Esc: pause' + (match && match.kind === 'race' ? ' · Item key: back to checkpoint' : '');
    }

    function pause() {
      release();
      stage.show(KG.panel('Paused',
        h('button', { class: 'btn primary', onclick: resume }, 'Keep playing'),
        h('button', { class: 'btn', onclick: function () { controls(pause); } }, 'Controls'),
        h('button', { class: 'btn', onclick: lobby }, 'Leave')));
    }

    function finish() {
      mode = 'done';
      release();
      const set = match.settings, skill = K.SKILLS[set.skill], humans = match.karts.filter(function (k) { return k.human; });
      const order = match.kind === 'race' ? match.places() : match.ranking;
      const rankOf = function (k) { return order.indexOf(k) + 1; };
      const notes = [], points = {};
      let winner = null;
      if (humans.length === 2) {
        const a = humans[0], b = humans[1];
        if (rankOf(a) !== rankOf(b)) winner = rankOf(a) < rankOf(b) ? a : b;
        if (winner) points[people[winner.slot].id] = 3;
      } else if (rankOf(humans[0]) === 1 && set.bots >= 3) {
        winner = humans[0];
        points[me.id] = skill.name === 'Easy' ? 1 : skill.name === 'Normal' ? 2 : 3;
      }
      humans.forEach(function (k) {
        const p = people[k.slot];
        if (match.kind === 'race' && k.finished && store.setBest(p.id, 'karts', 'race' + set.track, Math.round(k.finishTime * 10) / 10, true)) notes.push(p.name + ': best time on this track!');
        if (match.kind === 'battle' && k.kills > 0 && store.setBest(p.id, 'karts', 'battleKills', k.kills, false)) notes.push(p.name + ': most knockouts yet!');
      });
      const what = match.kind === 'race' ? K.TRACKS[set.track].name : match.arena.name;
      store.recordResult({
        game: 'karts', players: people.map(function (p) { return p.id; }), winner: winner ? people[winner.slot].id : null, points: points,
        note: (match.kind === 'race' ? 'Race' : 'Battle') + ' on ' + what + ': ' + humans.map(function (k) { return people[k.slot].name + ' ' + ordinal(rankOf(k)); }).join(', ')
      });
      KG.sound(winner ? 'win' : 'lose');
      const lines = order.slice(0, 8).map(function (k, i) {
        const extra = match.kind === 'race' ? (k.finished ? KG.fmtTime(k.finishTime) : 'did not finish') : k.kills + ' knockouts · out ' + k.deaths + 'x';
        return h('div', { class: 'control-row' + (k.human ? ' you' : '') }, h('span', { class: 'grow' }, ordinal(i + 1) + '  ' + k.name), h('span', { class: 'muted' }, extra));
      });
      const title = winner ? '🏆 ' + people[winner.slot].name + ' wins!' : humans.length === 1 ? 'You finished ' + ordinal(rankOf(humans[0])) : 'It’s a tie!';
      stage.show(KG.panel(title, lines, notes.length ? h('p', { class: 'big-medal' }, notes.join(' ')) : null,
        Object.keys(points).length ? h('p', { class: 'muted' }, '+' + points[Object.keys(points)[0]] + ' rivalry points') : null,
        h('button', { class: 'btn primary', onclick: begin }, 'Play again'),
        h('button', { class: 'btn', onclick: lobby }, 'Back to lobby')));
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    }

    // ----- Keys -----

    function playing() { return mode === 'play' && !stage.open; }
    function onKeyDown(e) {
      if (binding) { e.preventDefault(); e.stopPropagation(); binding.done(e.code === 'Escape' ? null : e.code); return; }
      if (e.code === 'Escape' && mode === 'play' && !e.repeat) { if (!stage.open) pause(); else resume(); return; }
      if (!playing() || e.metaKey || e.ctrlKey || e.altKey) return;
      const used = ['p1', 'p2'].some(function (p) { return ACTIONS.some(function (a) { return prefs.keys[p][a[0]] === e.code; }); });
      if (used) e.preventDefault();
      if (!held[e.code]) hits[e.code] = true;
      held[e.code] = true;
    }
    function onKeyUp(e) { held[e.code] = false; }
    function onClick(e) { if (eatClick) { eatClick = false; e.preventDefault(); e.stopPropagation(); } }
    function onMouseDown(e) { if (binding) { e.preventDefault(); e.stopPropagation(); eatClick = true; binding.done(null); } }
    const listeners = [[window, 'keydown', onKeyDown, true], [window, 'keyup', onKeyUp, true], [window, 'blur', release, false], [window, 'mousedown', onMouseDown, true], [window, 'click', onClick, true]];
    listeners.forEach(function (l) { l[0].addEventListener(l[1], l[2], l[3]); });

    function read(slot) {
      let k = prefs.keys['p' + (slot + 1)], extra = people.length === 1 ? prefs.keys.p2 : null, down = held, pressed = hits;
      if (KG.net && KG.net.role === 'host') {
        // Playing together: player 2 drives from the other laptop; each laptop may use either set of keys.
        k = prefs.keys.p1; extra = prefs.keys.p2;
        if (slot === 1) { k = DEFAULT_KEYS.p1; extra = DEFAULT_KEYS.p2; down = KG.net.remote.down; pressed = KG.net.remote.hits; }
      }
      const on = function (a) { return !!down[k[a]] || !!(extra && down[extra[a]]); };
      const hit = function (a) { return !!pressed[k[a]] || !!(extra && pressed[extra[a]]); };
      return { throttle: (on('up') ? 1 : 0) - (on('down') ? 1 : 0), steer: (on('left') ? 1 : 0) - (on('right') ? 1 : 0), fire: hit('item'), hop: hit('hop') };
    }

    // ----- Loop -----

    function update(dt) {
      clock += dt;
      if (!playing()) return;
      if (countdown > 0) {
        const before = Math.ceil(countdown);
        countdown -= dt;
        if (countdown <= 0) KG.sound('go'); else if (Math.ceil(countdown) !== before) KG.sound('tick');
        hits = {};
        return;
      }
      const inputs = people.map(function (p, i) { return read(i); });
      hits = {};
      match.step(dt, inputs);
      const played = {};
      match.events.forEach(function (e) {
        if (played[e.name]) return;
        const close = match.karts.some(function (k) { return k.human && Math.hypot(k.x - e.x, k.z - e.z) < 45; });
        if (!close && e.name !== 'go' && e.name !== 'tick') return;
        played[e.name] = true;
        KG.sound({ boom: 'boom', hit: 'hit', fire: 'swing', gun: 'shot', laser: 'special', pickup: 'pickup', power: 'heal', guard: 'guard', ice: 'rotate', hop: 'jump', thud: 'hit', boing: 'junk', check: 'pickup', fall: 'die', spike: 'boom', win: 'win', tick: 'tick', go: 'go' }[e.name] || '');
      });
      if (match.over) finish();
    }

    function camera(i, k) {
      const fx = Math.sin(k.h), fz = Math.cos(k.h);
      const want = { x: k.x - fx * 7.5 * (0.8 + k.s * 0.2), y: k.y + 3.4, z: k.z - fz * 7.5 * (0.8 + k.s * 0.2) };
      let c = cams[i];
      if (!c || Math.hypot(c.x - want.x, c.z - want.z) > 30) c = cams[i] = { x: want.x, y: want.y, z: want.z };
      const t = 0.15;
      c.x += (want.x - c.x) * t; c.y += (want.y - c.y) * t; c.z += (want.z - c.z) * t;
      return { eye: [c.x, c.y, c.z], at: [k.x + fx * 4, k.y + 1, k.z + fz * 4] };
    }

    function draw() {
      ctx.clearRect(0, 0, W, H);
      if (!r) return;
      r.fit();
      if (!match) { r.clear([0.1, 0.12, 0.2]); return; }
      r.clear(scene.sky);
      const humans = match.karts.filter(function (k) { return k.human; });
      const parts = humans.length === 2 ? [{ x: 0, y: 0, w: 0.5, h: 1 }, { x: 0.5, y: 0, w: 0.5, h: 1 }] : [{ x: 0, y: 0, w: 1, h: 1 }];
      humans.forEach(function (k, i) {
        const cam = camera(i, k), part = parts[i];
        drawScene(r, match, scene, cam.eye, cam.at, humans.length === 2 ? 1.2 : 1.05, part, clock);
        drawTags(k, part);
        drawHud(k, part, i);
      });
      if (humans.length === 2) { ctx.fillStyle = '#0d0f1a'; ctx.fillRect(W / 2 - 2, 0, 4, H); }
      drawShared();
    }

    function text(t, x, y, color, font, align, base) {
      ctx.font = font; ctx.textAlign = align || 'center'; ctx.textBaseline = base || 'top';
      ctx.fillStyle = '#0d0f1acc'; ctx.fillText(t, x + 1.5, y + 1.5);
      ctx.fillStyle = color; ctx.fillText(t, x, y);
    }

    function drawTags(viewer, part) {
      match.karts.forEach(function (k) {
        if (k === viewer || !k.alive) return;
        const p = r.project(k.x, k.y + 2.6, k.z);
        if (!p || p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) return;
        const x = (part.x + p.x * part.w) * W, y = (part.y + p.y * part.h) * H;
        if (Math.hypot(k.x - viewer.x, k.z - viewer.z) > 70) return;
        text(k.name, x, y, k.human ? '#ffd93d' : '#ffffff', '700 12px system-ui', 'center', 'bottom');
        if (match.kind === 'battle') {
          ctx.fillStyle = '#0d0f1a'; ctx.fillRect(x - 18, y + 1, 36, 5);
          ctx.fillStyle = k.hp > 40 ? '#4cd97b' : '#ff5d5d'; ctx.fillRect(x - 18, y + 1, 36 * Math.max(0, k.hp) / 100, 5);
        }
      });
    }

    function drawHud(k, part, i) {
      const x0 = part.x * W, w = part.w * W, person = people[k.slot];
      text(person.avatar + ' ' + person.name, x0 + 14, 12, person.color, '800 15px system-ui', 'left');
      if (match.kind === 'battle') {
        ctx.fillStyle = '#0d0f1acc'; ctx.fillRect(x0 + 14, 34, 170, 14);
        ctx.fillStyle = k.hp > 40 ? '#4cd97b' : '#ff5d5d'; ctx.fillRect(x0 + 14, 34, 170 * Math.max(0, k.hp) / 100, 14);
        text('Knockouts ' + k.kills, x0 + 14, 54, '#ffffff', '800 14px system-ui', 'left');
        // Item slot
        const bx = x0 + w / 2 - 70, by = H - 64;
        ctx.fillStyle = '#0d0f1acc'; ctx.fillRect(bx, by, 140, 48);
        ctx.strokeStyle = k.item ? '#ffd93d' : '#4a5170'; ctx.lineWidth = 2; ctx.strokeRect(bx + 1, by + 1, 138, 46);
        const now = k.gatlingT > 0 ? 'Gatling!' : k.flameT > 0 ? 'Flames!' : k.laserT > 0 ? 'Charging…' : k.item ? K.ITEMS[k.item].name : 'Find a ? box';
        text(now, bx + 70, by + 8, k.item ? '#ffd93d' : '#9aa1c0', '800 15px system-ui');
        if (k.item) text(keyName(prefs.keys['p' + (k.slot + 1)].item) + ' to use', bx + 70, by + 28, '#c8cde6', '600 11px system-ui');
        if (!k.alive) text('Back in ' + Math.max(1, Math.ceil(k.respawnT)) + '…', x0 + w / 2, H / 2 - 20, '#ff8a80', '900 30px system-ui');
        if (k.frozenT > 0) text('Frozen!', x0 + w / 2, H / 2 + 30, '#9fe8ff', '900 24px system-ui');
        if (k.shieldT > 0 && k.alive) text('Shield ' + Math.ceil(k.shieldT), x0 + w / 2, by - 24, '#7fc8ff', '800 14px system-ui');
      } else {
        const places = match.places(), pos = places.indexOf(k) + 1;
        text(ordinal(pos) + ' / ' + places.length, x0 + 14, 34, '#ffd93d', '900 28px system-ui', 'left');
        text(KG.fmtTime(Math.max(0, k.finished ? k.finishTime : match.time)), x0 + w - 14, 12, '#ffffff', '800 18px system-ui', 'right');
        const done = Math.min(1, k.wp / (match.level.waypoints.length - 1));
        ctx.fillStyle = '#0d0f1acc'; ctx.fillRect(x0 + 14, H - 30, w - 28, 10);
        ctx.fillStyle = '#4cd97b'; ctx.fillRect(x0 + 14, H - 30, (w - 28) * (k.finished ? 1 : done), 10);
        text('Checkpoint ' + k.cp + ' / ' + (match.level.checkpoints.length - 1), x0 + 14, H - 50, '#c8cde6', '700 12px system-ui', 'left');
        if (match.time < 0) text(String(Math.ceil(-match.time)), x0 + w / 2, H / 2 - 60, '#ffd93d', '900 90px system-ui');
        else if (match.time < 1) text('GO!', x0 + w / 2, H / 2 - 60, '#4cd97b', '900 90px system-ui');
        if (k.finished) text('Finished ' + ordinal(pos) + '!', x0 + w / 2, H / 2 - 40, '#ffd93d', '900 34px system-ui');
        if (k.speed < 2 && match.time > 5 && !k.finished) text(keyName(prefs.keys['p' + (k.slot + 1)].item) + ': back to checkpoint', x0 + w / 2, H - 80, '#c8cde6', '700 13px system-ui');
      }
    }

    function drawShared() {
      if (match.kind === 'battle') {
        const s = Math.ceil(match.clock);
        text(Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'), W / 2, 8, s < 20 ? '#ff8a80' : '#ffffff', '900 22px system-ui');
        if (countdown > 0) text(String(Math.ceil(countdown)), W / 2, H / 2 - 60, '#ffd93d', '900 90px system-ui');
        const top = match.karts.slice().sort(function (a, b) { return b.kills - a.kills; }).slice(0, 4);
        top.forEach(function (k, i) { text((i + 1) + '. ' + k.name + ' ' + k.kills, W - 14, (people.length === 2 ? 60 : 12) + i * 17, k.human ? '#ffd93d' : '#ffffff', '700 13px system-ui', 'right'); });
        match.feed.forEach(function (f, i) { ctx.globalAlpha = Math.min(1, f.t); text(f.text, W / 2, 36 + i * 17, '#ffffff', '600 12px system-ui'); ctx.globalAlpha = 1; });
      } else {
        match.feed.slice(0, 3).forEach(function (f, i) { ctx.globalAlpha = Math.min(1, f.t); text(f.text, W / 2, 10 + i * 17, '#ffffff', '600 12px system-ui'); ctx.globalAlpha = 1; });
      }
    }

    // For checking the game by hand in the browser console.
    KG.karts.live = { match: function () { return match; }, read: read };
    const stopLoop = KG.loop(update, draw);
    lobby();
    return function () {
      stopLoop();
      listeners.forEach(function (l) { l[0].removeEventListener(l[1], l[2], l[3]); });
    };
  }

  KG.game('karts').start = start;
  KG.kartUI = { cleanPrefs: cleanPrefs, buildLevel: buildLevel, kartShape: kartShape, buildPieces: buildPieces, drawScene: drawScene };
})();
