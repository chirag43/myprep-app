// Gas Rush, part 2: the lobby, the controls screen, drawing and input.
(function () {
  'use strict';

  const KG = window.KG, G = KG.gasrush;
  const T = G.T, N = G.N, MAP = G.MAP, R = G.R, W = 960, H = 540;
  const MAX_BOTS = 49, FULL_MATCH = 9;   // fewer bots than FULL_MATCH earn no rivalry points or records

  const ACTIONS = [
    ['up', 'Move up', 'KeyW'], ['left', 'Move left', 'KeyA'], ['down', 'Move down', 'KeyS'], ['right', 'Move right', 'KeyD'],
    ['fire', 'Fire / use item', 'Mouse0'], ['interact', 'Open chest / pick up', 'KeyE'], ['jump', 'Jump from plane', 'Space'], ['reload', 'Reload', 'KeyR'],
    ['drop', 'Drop item', 'KeyX'], ['next', 'Next slot', 'KeyQ'], ['map', 'Big map', 'KeyM'],
    ['slot1', 'Slot 1', 'Digit1'], ['slot2', 'Slot 2', 'Digit2'], ['slot3', 'Slot 3', 'Digit3'], ['slot4', 'Slot 4', 'Digit4'], ['slot5', 'Slot 5', 'Digit5']
  ];
  // Keys that belong to the browser or the pause menu.
  const RESERVED = /^(Escape|Meta|Control|Alt|F\d|OS|ContextMenu|Tab|CapsLock|Fn)/;

  function defaults() {
    const c = {};
    ACTIONS.forEach(function (a) { c[a[0]] = a[2]; });
    return c;
  }

  // Saved choices, checked so a damaged backup can't break the game.
  function cleanPrefs(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    const c = defaults(), saved = raw.controls && typeof raw.controls === 'object' ? raw.controls : {}, used = {};
    let ok = true;
    ACTIONS.forEach(function (a) {
      const v = saved[a[0]];
      if (typeof v !== 'string' || !/^\w{1,24}$/.test(v) || RESERVED.test(v) || used[v]) ok = false; else used[v] = true;
    });
    if (ok) ACTIONS.forEach(function (a) { c[a[0]] = saved[a[0]]; });
    const bots = Math.round(Number(raw.bots));
    return { controls: c, bots: bots >= 1 && bots <= MAX_BOTS ? bots : 19, skill: Object.keys(G.SKILLS).indexOf(raw.skill) >= 0 ? raw.skill : 'normal', mode: G.MODES[raw.mode] ? raw.mode : 'solo' };
  }

  const MODE_NAMES = { solo: 'Solo', duo: 'Duo', squad: 'Squad', mystery: 'Mystery', ctf: 'Capture the flag' };
  const MODE_ABOUT = {
    solo: 'Everyone for themselves. Jump from the plane, loot houses, stay out of the gas and be the last one left.',
    duo: 'You and one bot teammate. At 0 health you are knocked with 300 extra health: crawl to your teammate, who presses E for 5 seconds to revive you. Last team left wins.',
    squad: 'Like duo, but your team has 4 players. Knocked teammates can be revived with E. Last team left wins.',
    mystery: 'Solo, but every gun in the match is the same mystery type, picked at random each round. No grenades. Last one left wins.',
    ctf: 'Blue (you and bots) against Red. Both teams start at their flag. Carry theirs to your base. Out of health? You come back near your flag. 3 minutes, most captures wins.'
  };

  // Lifetime numbers for the lobby, one row per mode. Checked so a damaged backup can't break the game.
  function cleanCareer(raw) {
    const out = {};
    Object.keys(MODE_NAMES).forEach(function (k) {
      const r = raw && typeof raw === 'object' && raw[k] && typeof raw[k] === 'object' ? raw[k] : {};
      const n = function (v) { v = Math.floor(Number(v)); return v >= 0 && v < 1e7 ? v : 0; };
      out[k] = { played: n(r.played), wins: n(r.wins), kills: n(r.kills), best: n(r.best), captures: n(r.captures), revives: n(r.revives) };
    });
    return out;
  }

  function keyName(code) {
    const names = { Mouse0: 'Left click', Mouse1: 'Middle click', Mouse2: 'Right click', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };
    return names[code] || code.replace(/^Key|^Digit/, '').replace(/(Left|Right)$/, ' $1');
  }

  // ---------- Pictures ----------

  // Guns as rectangles [x, y, w, h, colour], pointing right, grip at 0,0. 'r' is the rarity colour.
  const SHAPES = {
    shotgun: [[-20, -3, 18, 8, '#8d5a32'], [-3, -6, 15, 9, '#30343f'], [12, -6, 32, 4, '#30343f'], [15, -2, 17, 5, 'r'], [0, 3, 5, 7, '#30343f']],
    machine: [[-16, -4, 14, 8, '#30343f'], [-3, -7, 27, 11, '#30343f'], [2, -7, 16, 3, 'r'], [24, -5, 20, 5, '#4a505e'], [8, 4, 13, 12, 'r'], [0, 4, 5, 8, '#30343f'], [32, 0, 3, 9, '#4a505e']],
    ranger: [[-16, -4, 14, 8, '#30343f'], [-3, -6, 22, 9, '#30343f'], [19, -5, 14, 6, 'r'], [33, -4, 11, 3, '#4a505e'], [9, 3, 6, 11, '#30343f'], [0, 3, 5, 8, '#30343f'], [5, -10, 8, 4, '#4a505e']],
    sniper: [[-20, -4, 18, 10, 'r'], [-3, -5, 24, 8, '#30343f'], [21, -4, 36, 3, '#4a505e'], [0, -12, 22, 6, '#4a505e'], [20, -11, 3, 4, '#7fd4ff'], [0, 3, 5, 8, '#30343f']],
    minigun: [[-14, -7, 14, 14, '#30343f'], [0, -9, 11, 18, 'r'], [11, -7, 30, 3, '#4a505e'], [11, -2, 30, 3, '#4a505e'], [11, 3, 30, 3, '#4a505e'], [39, -9, 4, 18, '#30343f'], [2, 9, 6, 8, '#30343f'], [-10, 7, 8, 9, 'r']]
  };
  const CENTRE = { shotgun: 12, machine: 14, ranger: 14, sniper: 18, minigun: 14 };

  function drawGun(ctx, it, x, y, angle, scale, centred) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(scale, Math.cos(angle) < 0 ? -scale : scale);
    if (centred) ctx.translate(-CENTRE[it.type], 0);
    ctx.strokeStyle = '#0d0f1a';
    ctx.lineWidth = 1.2;
    SHAPES[it.type].forEach(function (p) {
      ctx.fillStyle = p[4] === 'r' ? G.RARITY[it.rarity].color : p[4];
      ctx.fillRect(p[0], p[1], p[2], p[3]);
      ctx.strokeRect(p[0], p[1], p[2], p[3]);
    });
    ctx.restore();
  }

  function circle(ctx, x, y, r, fill, stroke, width) {
    ctx.beginPath();
    ctx.arc(x, y, Math.max(0, r), 0, Math.PI * 2);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width || 1; ctx.stroke(); }
  }

  function drawItem(ctx, it, x, y, s) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    if (it.type === 'grenade') {
      circle(ctx, 0, 2, 9, '#4d6b3c', '#0d0f1a', 1.5);
      ctx.fillStyle = G.RARITY[it.rarity].color;
      ctx.fillRect(-9, 0, 18, 4);
      ctx.fillStyle = '#8a90a3';
      ctx.fillRect(-3, -11, 6, 5);
      ctx.fillRect(2, -11, 9, 3);
      circle(ctx, -7, -8, 3, null, '#c8cde6', 1.5);
    } else if (it.type === 'medkit') {
      ctx.fillStyle = '#c8cde6'; ctx.fillRect(-4, -12, 8, 4);
      ctx.fillStyle = '#fff'; ctx.strokeStyle = '#0d0f1a'; ctx.lineWidth = 1.2;
      ctx.fillRect(-12, -9, 24, 18); ctx.strokeRect(-12, -9, 24, 18);
      ctx.fillStyle = '#2eb85c'; ctx.fillRect(-2.5, -6, 5, 12); ctx.fillRect(-6, -2.5, 12, 5);
    } else {
      ctx.fillStyle = '#a1887f'; ctx.fillRect(-3.5, -15, 7, 4);
      ctx.fillStyle = '#d6ecff'; ctx.fillRect(-3, -11, 6, 6);
      circle(ctx, 0, 3, 9, '#3d8bff', '#0d0f1a', 1.2);
      circle(ctx, -3, 0, 2.2, '#ffffffcc');
    }
    ctx.restore();
  }
  function drawAny(ctx, it, x, y, s) { if (it.kind === 'gun') drawGun(ctx, it, x, y, 0, s * 0.75, true); else drawItem(ctx, it, x, y, s); }
  function tint(it) { return it.kind === 'gun' || it.type === 'grenade' ? G.RARITY[it.rarity].color : it.type === 'medkit' ? '#4cd97b' : '#4da3ff'; }

  function text(ctx, t, x, y, color, font, align, base) {
    ctx.font = font;
    ctx.textAlign = align || 'center';
    ctx.textBaseline = base || 'top';
    ctx.fillStyle = '#0d0f1acc';
    ctx.fillText(t, x + 1.5, y + 1.5);
    ctx.fillStyle = color;
    ctx.fillText(t, x, y);
  }

  function mapPicture(w, size) {
    const pic = document.createElement('canvas'), k = size / N;
    pic.width = pic.height = size;
    const g = pic.getContext('2d');
    g.fillStyle = '#6dbb55';
    g.fillRect(0, 0, size, size);
    const col = {};
    col[G.WALL] = '#7a4f35'; col[G.TREE] = '#3c8a3a'; col[G.ROCK] = '#8a8f9e'; col[G.FLOOR] = '#d9bd8f'; col[G.ROAD] = '#b9a878'; col[G.WINDOW] = '#9fd8ff';
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const c = col[w.at(x, y)]; if (c) { g.fillStyle = c; g.fillRect(x * k, y * k, Math.ceil(k), Math.ceil(k)); } }
    return pic;
  }

  function drawFlag(ctx, x, y, color, now) {
    const wave = Math.sin(now * 6) * 3;
    ctx.strokeStyle = '#eef0fa'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - 44); ctx.stroke();
    ctx.fillStyle = color; ctx.strokeStyle = '#14162a'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(x, y - 44); ctx.quadraticCurveTo(x + 14, y - 42 + wave, x + 30, y - 35); ctx.quadraticCurveTo(x + 14, y - 28 - wave, x, y - 24); ctx.closePath();
    ctx.fill(); ctx.stroke();
  }

  // Ring round a player: team colour in capture the flag, blue for your own team in duo and squad.
  function ring(c, m) {
    if (m.flags) return G.TEAMS[c.team].color;
    if (m.teamSize > 1 && c.team === m.human.team) return '#4da3ff';
    return c.human ? '#fff' : '#14162a';
  }

  function drawKnocked(ctx, c, m, now) {
    const mine = c.team === m.human.team;
    circle(ctx, c.x + 2, c.y + 4, R, '#00000030');
    ctx.save();
    ctx.globalAlpha = 0.85;
    circle(ctx, c.x, c.y, R, '#9aa0b4', mine ? '#4da3ff' : '#14162a', 3);
    ctx.restore();
    text(ctx, c.human ? c.avatar || '' : '✚', c.x, c.y + 1, '#ff5d5d', '700 14px system-ui', 'center', 'middle');
    ctx.fillStyle = '#0d0f1a'; ctx.fillRect(c.x - 24, c.y - 32, 48, 6);
    ctx.fillStyle = '#ff5d5d'; ctx.fillRect(c.x - 24, c.y - 32, 48 * c.downHp / G.KNOCK_HP, 6);
    text(ctx, 'KNOCKED', c.x, c.y - 46, '#ff8a80', '900 11px system-ui');
    m.mates(c).concat([]).forEach(function (o) {
      if (o.reviving !== c) return;
      ctx.strokeStyle = '#4cd97b'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(c.x, c.y, R + 9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - o.reviveT / G.REVIVE_TIME)); ctx.stroke();
    });
    if (mine && !c.human) text(ctx, c.name, c.x, c.y + 20, '#cfe5ff', '600 10px system-ui');
  }

  function drawChar(ctx, c, m, now) {
    if (c.down) { drawKnocked(ctx, c, m, now); return; }
    const it = c.inv[c.slot], ax = Math.cos(c.aim), ay = Math.sin(c.aim);
    ctx.save();
    if (c.protectT > 0 && Math.sin(now * 20) > 0) ctx.globalAlpha = 0.5;
    circle(ctx, c.x + 2, c.y + 4, R, '#00000030');
    const punch = c.swingT > 0 ? Math.sin(c.swingT / 0.18 * Math.PI) * 14 : 0;
    const hand = function (f, side, more) { circle(ctx, c.x + ax * (f + more) - ay * side, c.y + ay * (f + more) + ax * side, 5, '#f3cfa8', '#14162a', 1.5); };
    if (!it) { hand(13, 9, punch); hand(13, -9, 0); }
    else if (it.kind === 'gun') { drawGun(ctx, it, c.x + ax * 12, c.y + ay * 12, c.aim, 0.75, false); hand(13, 4, 0); hand(24, -3, 0); }
    else { hand(15, 5, 0); drawItem(ctx, it, c.x + ax * 20, c.y + ay * 20, 0.7); }
    circle(ctx, c.x, c.y, R, c.color, ring(c, m), c.team ? 4 : 2.5);
    if (c.human) text(ctx, c.avatar || '', c.x, c.y + 1, '#fff', '15px system-ui', 'center', 'middle');
    else [-0.5, 0.5].forEach(function (o) { circle(ctx, c.x + Math.cos(c.aim + o) * 7, c.y + Math.sin(c.aim + o) * 7, 3, '#fff'); });
    if (c.useT > 0 && it && it.kind === 'item') {
      ctx.strokeStyle = tint(it); ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(c.x, c.y, R + 8, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - c.useT / G.ITEMS[it.type].use)); ctx.stroke();
    }
    if (!c.human && c.hurtT > 0) {
      ctx.fillStyle = '#0d0f1a'; ctx.fillRect(c.x - 20, c.y - 34, 40, 10);
      ctx.fillStyle = '#4da3ff'; ctx.fillRect(c.x - 20, c.y - 34, 40 * c.shield / 100, 4);
      ctx.fillStyle = '#4cd97b'; ctx.fillRect(c.x - 20, c.y - 29, 40 * c.hp / 100, 5);
    }
    if (c.team && c.team === m.human.team && !c.human) text(ctx, c.name, c.x, c.y + 20, '#cfe5ff', '600 10px system-ui');
    ctx.restore();
  }

  function drawChute(ctx, c) {
    const k = c.dropT / G.DROP_TIME, y = c.y - k * 70, s = 1 + k * 0.5;
    circle(ctx, c.x, c.y, R * 0.8, '#00000040');
    ctx.strokeStyle = '#eef0fa'; ctx.lineWidth = 1.5;
    ctx.beginPath();
    [-34, -12, 12, 34].forEach(function (o) { ctx.moveTo(c.x + o * s, y - 34 * s); ctx.lineTo(c.x, y); });
    ctx.stroke();
    ctx.fillStyle = c.color; ctx.strokeStyle = '#14162a';
    ctx.beginPath(); ctx.arc(c.x, y - 32 * s, 36 * s, Math.PI, 0); ctx.quadraticCurveTo(c.x, y - 46 * s, c.x - 36 * s, y - 32 * s); ctx.fill(); ctx.stroke();
    circle(ctx, c.x, y, R * s, c.color, c.human ? '#fff' : '#14162a', 2.5);
    if (c.human) text(ctx, c.avatar || '', c.x, y + 1, '#fff', '17px system-ui', 'center', 'middle');
  }

  function drawPlane(ctx, p, now) {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.angle);
    ctx.lineWidth = 3; ctx.strokeStyle = '#14162a';
    ctx.fillStyle = '#c8cde6';
    [1, -1].forEach(function (s) {
      ctx.beginPath(); ctx.moveTo(18, 12 * s); ctx.lineTo(-14, 96 * s); ctx.lineTo(-34, 96 * s); ctx.lineTo(-18, 12 * s); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-68, 6 * s); ctx.lineTo(-86, 36 * s); ctx.lineTo(-96, 36 * s); ctx.lineTo(-90, 4 * s); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillRect(-6, 44 * s - 6, 26, 12); ctx.strokeRect(-6, 44 * s - 6, 26, 12);
      ctx.beginPath(); const w = Math.sin(now * 40) * 16; ctx.moveTo(22, 44 * s - w); ctx.lineTo(22, 44 * s + w); ctx.stroke();
    });
    ctx.beginPath(); ctx.ellipse(-6, 0, 94, 20, 0, 0, 7); ctx.fillStyle = '#eef0fa'; ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#3d8bff'; ctx.fillRect(56, -10, 16, 20);
    ctx.restore();
  }

  function gasFill(ctx, g, k, ox, oy, x, y, w, h) {
    ctx.fillStyle = 'rgba(74, 84, 0, 0.6)';
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.arc(ox + g.x * k, oy + g.y * k, Math.max(0, g.r * k), 0, Math.PI * 2);
    ctx.fill('evenodd');
  }

  // view = { x, y, w, h } in map units, z = zoom
  function drawWorld(ctx, m, view, z, now) {
    const w = m.world, me = m.human;
    ctx.fillStyle = '#2f7fb5';
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.scale(z, z);
    ctx.translate(-view.x, -view.y);
    ctx.fillStyle = '#6dbb55';
    ctx.fillRect(0, 0, MAP, MAP);
    const sees = function (o, pad) { return o.x > view.x - pad && o.x < view.x + view.w + pad && o.y > view.y - pad && o.y < view.y + view.h + pad; };
    const x0 = Math.max(0, Math.floor(view.x / T)), x1 = Math.min(N - 1, Math.floor((view.x + view.w) / T));
    const y0 = Math.max(0, Math.floor(view.y / T)), y1 = Math.min(N - 1, Math.floor((view.y + view.h) / T));
    const tops = [];
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const t = w.at(x, y), px = x * T, py = y * T;
        if (t === 0) { if ((x * 7 + y * 13) % 11 === 0) { ctx.fillStyle = '#64b04d'; ctx.fillRect(px + 8, py + 12, 14, 5); } continue; }
        if (t === G.ROAD) { ctx.fillStyle = '#c2b184'; ctx.fillRect(px, py, T + 0.5, T + 0.5); }
        else if (t === G.FLOOR) { ctx.fillStyle = (x + y) % 2 ? '#d9bd8f' : '#d2b586'; ctx.fillRect(px, py, T + 0.5, T + 0.5); }
        else if (t === G.WALL) { ctx.fillStyle = '#7a4f35'; ctx.fillRect(px, py, T + 0.5, T + 0.5); ctx.fillStyle = '#94633f'; ctx.fillRect(px, py, T, 6); }
        else if (t === G.WINDOW) {
          ctx.fillStyle = '#7a4f35'; ctx.fillRect(px, py, T + 0.5, T + 0.5);
          ctx.fillStyle = '#9fd8ffcc'; ctx.fillRect(px + 5, py + 5, T - 10, T - 10);
          ctx.fillStyle = '#ffffffaa'; ctx.fillRect(px + 8, py + 8, 4, T - 16);
        }
        else tops.push([t, px + T / 2, py + T / 2]);
      }
    }
    if (m.flags) {
      ctx.strokeStyle = '#ffffff66'; ctx.lineWidth = 6; ctx.setLineDash([30, 20]);
      ctx.beginPath(); ctx.moveTo(MAP / 2, 0); ctx.lineTo(MAP / 2, MAP); ctx.stroke(); ctx.setLineDash([]);
      ['blue', 'red'].forEach(function (t) {
        const b = m.flags[t].base;
        circle(ctx, b.x, b.y, 48, G.TEAMS[t].color + '44', G.TEAMS[t].color, 3);
        text(ctx, G.TEAMS[t].name.toUpperCase() + ' BASE', b.x, b.y + 54, G.TEAMS[t].color, '900 20px system-ui');
      });
    }
    w.chests.forEach(function (ch) {
      if (!sees(ch, 40)) return;
      if (!ch.open) circle(ctx, ch.x, ch.y, 24 + Math.sin(now * 4) * 2, '#ffd93d55');
      ctx.fillStyle = ch.open ? '#6e5a3a' : '#c78a2c'; ctx.fillRect(ch.x - 15, ch.y - 10, 30, 20);
      ctx.fillStyle = ch.open ? '#4a3c27' : '#ffd93d'; ctx.fillRect(ch.x - 15, ch.y - 3, 30, 4); ctx.fillRect(ch.x - 3, ch.y - 6, 6, 9);
    });
    w.loot.forEach(function (l) {
      if (!sees(l, 30)) return;
      circle(ctx, l.x, l.y, 17, tint(l.item) + '55', tint(l.item), 2);
      drawAny(ctx, l.item, l.x, l.y + Math.sin(now * 3 + l.x) * 2, 0.8);
      if (l.item.count > 1) text(ctx, '×' + l.item.count, l.x + 13, l.y + 7, '#fff', '700 10px system-ui');
    });
    m.chars.forEach(function (c) { if (c.alive && c.state === 'ground' && sees(c, 60)) drawChar(ctx, c, m, now); });
    tops.forEach(function (o) {
      if (o[0] === G.TREE) { circle(ctx, o[1] + 3, o[2] + 4, 20, '#00000022'); circle(ctx, o[1], o[2], 20, '#358a3a', '#2a6d2e', 2); circle(ctx, o[1] - 5, o[2] - 5, 10, '#46a349'); }
      else { circle(ctx, o[1], o[2], 17, '#8a8f9e', '#666b7a', 2); circle(ctx, o[1] - 4, o[2] - 4, 6, '#a9aebc'); }
    });
    if (m.flags) ['blue', 'red'].forEach(function (t) { const f = m.flags[t]; drawFlag(ctx, f.x + 4, f.y + (f.carrier ? -8 : 10), G.TEAMS[t].color, now); });
    m.bullets.forEach(function (b) {
      const len = 0.018;
      ctx.strokeStyle = b.color; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - b.vx * len, b.y - b.vy * len); ctx.stroke();
    });
    // A house hides what is inside until you step in.
    w.houses.forEach(function (o) {
      const x = o.x * T, y = o.y * T, ww = o.w * T, hh = o.h * T;
      if (x > view.x + view.w || y > view.y + view.h || x + ww < view.x || y + hh < view.y) return;
      const eye = m.focus || me;   // the player the camera follows
      const inside = eye.state !== 'plane' && eye.state !== 'drop' && eye.x > x && eye.x < x + ww && eye.y > y && eye.y < y + hh;
      if (inside) return;
      ctx.fillStyle = o.roof;
      ctx.fillRect(x + T, y + T, ww - T * 2, hh - T * 2);
      ctx.fillStyle = '#00000018';
      for (let yy = y + T; yy < y + hh - T; yy += 16) ctx.fillRect(x + T, yy, ww - T * 2, 3);
      ctx.fillStyle = '#00000030';
      ctx.fillRect(x + T, y + hh / 2 - 3, ww - T * 2, 6);
    });
    m.grenades.forEach(function (g) {
      const k = Math.min(1, g.t / G.GRENADE.flight), lift = Math.sin(k * Math.PI) * 40;
      circle(ctx, g.x, g.y, 6, '#00000040');
      drawItem(ctx, { type: 'grenade', rarity: g.rarity }, g.x, g.y - lift, 0.9);
      if (k === 1) circle(ctx, g.x, g.y, G.GRENADE.radius, '#ff5d5d18', '#ff5d5d', 1.5);
    });
    m.chars.forEach(function (c) { if (c.state === 'drop' && sees(c, 150)) drawChute(ctx, c); });
    if (m.plane && !m.plane.gone) drawPlane(ctx, m.plane, now);
    m.blasts.forEach(function (b) { const k = 1 - b.t / 0.4; circle(ctx, b.x, b.y, G.GRENADE.radius * (0.4 + 0.6 * k), 'rgba(255,' + Math.round(190 - 110 * k) + ',50,' + 0.75 * (1 - k) + ')'); });
    m.puffs.forEach(function (p) {
      const k = 1 - p.t / 0.6;
      ctx.globalAlpha = 1 - k;
      for (let i = 0; i < 7; i++) circle(ctx, p.x + Math.cos(i * 0.9) * k * 34, p.y + Math.sin(i * 0.9) * k * 34, 9 * (1 - k * 0.5), i % 2 ? '#fff' : p.color);
      ctx.globalAlpha = 1;
    });
    m.floats.forEach(function (f) { ctx.globalAlpha = Math.min(1, f.t * 2); text(ctx, f.text, f.x, f.y, f.blue ? '#9ad0ff' : '#fff', '800 16px system-ui'); ctx.globalAlpha = 1; });
    gasFill(ctx, m.gas, 1, 0, 0, view.x, view.y, view.w, view.h);
    circle(ctx, m.gas.x, m.gas.y, m.gas.r, null, '#c6f03c', 4);
    if (m.gas.mode === 'wait') { ctx.setLineDash([12, 9]); circle(ctx, m.gas.next.x, m.gas.next.y, m.gas.next.r, null, '#ffffffaa', 3); ctx.setLineDash([]); }
    ctx.restore();
  }

  // ---------- On-screen display ----------

  const SLOT = 60, GAP = 6, SX = W / 2 - (SLOT * 5 + GAP * 4) / 2, SY = H - SLOT - 12;
  function slotAt(x, y) {
    if (y < SY || y > SY + SLOT) return -1;
    const i = Math.floor((x - SX) / (SLOT + GAP));
    return i >= 0 && i < 5 && x - SX - i * (SLOT + GAP) <= SLOT ? i : -1;
  }
  function overBar(x, y) { return x > SX - 12 && x < SX + SLOT * 5 + GAP * 4 + 12 && y > SY - 12; }

  function drawMap(ctx, m, pic, x, y, size, big) {
    const k = size / MAP, me = m.human, g = m.gas;
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, size, size); ctx.clip();
    ctx.drawImage(pic, x, y, size, size);
    gasFill(ctx, g, k, x, y, x, y, size, size);
    if (g.mode !== 'done') circle(ctx, x + g.next.x * k, y + g.next.y * k, g.next.r * k, null, '#fff', 1.5);
    if (m.plane && !m.plane.gone) {
      ctx.strokeStyle = '#ffd93d'; ctx.lineWidth = 2; ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.moveTo(x + m.plane.sx * k, y + m.plane.sy * k); ctx.lineTo(x + m.plane.ex * k, y + m.plane.ey * k); ctx.stroke(); ctx.setLineDash([]);
    }
    if (me.team) m.chars.forEach(function (c) { if (c.team === me.team && !c.human && c.alive) circle(ctx, x + c.x * k, y + c.y * k, big ? 4 : 2.5, c.down ? '#ff5d5d' : '#4da3ff', '#14162a', 1); });
    if (m.flags) {
      ['blue', 'red'].forEach(function (t) { const f = m.flags[t]; ctx.fillStyle = G.TEAMS[t].color; ctx.fillRect(x + f.x * k - 1, y + f.y * k - 9, 2, 9); ctx.fillRect(x + f.x * k + 1, y + f.y * k - 9, 7, 5); });
    }
    if (big) m.world.towns.forEach(function (t) { text(ctx, t.name, x + t.x / N * size, y + t.y / N * size, '#fff', '800 13px system-ui', 'center', 'middle'); });
    circle(ctx, x + me.x * k, y + me.y * k, big ? 6 : 4, '#ffd93d', '#14162a', 1.5);
    ctx.restore();
    ctx.strokeStyle = '#eef0fa'; ctx.lineWidth = 1.5; ctx.strokeRect(x, y, size, size);
  }

  function pointer(ctx, x, y, color, label) {
    if (x > 40 && x < W - 40 && y > 40 && y < H - 40) return;
    const dx = x - W / 2, dy = y - H / 2, k = Math.min((W / 2 - 44) / Math.abs(dx || 1), (H / 2 - 100) / Math.abs(dy || 1)), px = W / 2 + dx * k, py = H / 2 + dy * k;
    ctx.save(); ctx.translate(px, py); ctx.rotate(Math.atan2(dy, dx));
    ctx.fillStyle = color; ctx.strokeStyle = '#14162a'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(-8, -11); ctx.lineTo(-8, 11); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
    text(ctx, label, Math.min(W - 60, Math.max(60, px)), py + 14, color, '800 12px system-ui');
  }

  function clockText(s) { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }

  function drawHud(ctx, m, pics, keys, view, z, drag, showMap) {
    const me = m.human, g = m.gas, bold = '800 15px system-ui';
    if (me.state === 'plane') {
      text(ctx, 'Press ' + keyName(keys.jump).toUpperCase() + ' to jump!', W / 2, 110, '#ffd93d', '900 34px system-ui');
      text(ctx, keyName(keys.map) + ' opens the big map', W / 2, 152, '#fff', '700 14px system-ui');
    } else if (me.state === 'drop') text(ctx, 'Steer your parachute · landing in ' + Math.ceil(me.dropT), W / 2, 110, '#fff', '800 22px system-ui');
    else if (!me.alive && m.mode === 'ctf') {
      text(ctx, 'Eliminated by ' + me.beatenBy, W / 2, 170, '#ff8a80', '900 28px system-ui');
      text(ctx, 'Back at your flag in ' + Math.max(1, Math.ceil(me.respawnT)), W / 2, 208, '#fff', '800 18px system-ui');
    } else if (!me.alive && m.focus && m.focus !== me) {
      text(ctx, 'You are out · watching ' + m.focus.name, W / 2, 110, '#fff', '800 20px system-ui');
      text(ctx, 'Your team is still in it! Esc to leave.', W / 2, 136, '#c8cde6', '700 14px system-ui');
    } else if (me.down) {
      text(ctx, 'Knocked! Crawl to a teammate', W / 2, 104, '#ff8a80', '900 26px system-ui');
      const helper = m.mates(me).filter(function (o) { return o.reviving === me; })[0];
      text(ctx, helper ? helper.name + ' is reviving you… ' + Math.ceil(helper.reviveT) : 'They can revive you by pressing ' + keyName(keys.interact), W / 2, 136, '#fff', '700 15px system-ui');
      const near = m.mates(me).filter(function (o) { return o.alive && !o.down; }).sort(function (a, b) { return Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y); })[0];
      if (near) pointer(ctx, (near.x - view.x) * z, (near.y - view.y) * z, '#4da3ff', near.name);
    }
    if (me.reviving) text(ctx, 'Reviving ' + me.reviving.name + '… ' + Math.ceil(me.reviveT) + ' (moving stops it)', W / 2, 104, '#4cd97b', '900 20px system-ui');

    const bar = function (y, v, color, label) {
      ctx.fillStyle = '#0d0f1acc'; ctx.fillRect(16, y, 230, 22);
      ctx.fillStyle = color; ctx.fillRect(16, y, 230 * v / 100, 22);
      text(ctx, label + ' ' + Math.ceil(v), 24, y + 11, '#fff', '800 13px system-ui', 'left', 'middle');
    };
    if (me.down) {
      ctx.fillStyle = '#0d0f1acc'; ctx.fillRect(16, H - 38, 230, 22);
      ctx.fillStyle = '#ff5d5d'; ctx.fillRect(16, H - 38, 230 * me.downHp / G.KNOCK_HP, 22);
      text(ctx, 'Knocked ' + Math.ceil(me.downHp) + ' / ' + G.KNOCK_HP, 24, H - 27, '#fff', '800 13px system-ui', 'left', 'middle');
    } else {
      bar(H - 64, me.shield, '#3d8bff', 'Shield');
      bar(H - 38, me.hp, '#2eb85c', 'Health');
    }

    const hover = drag ? slotAt(drag.x, drag.y) : -1;
    me.inv.forEach(function (it, i) {
      const x = SX + i * (SLOT + GAP);
      ctx.fillStyle = '#0d0f1acc'; ctx.fillRect(x, SY, SLOT, SLOT);
      if (it) { ctx.fillStyle = tint(it) + '33'; ctx.fillRect(x, SY, SLOT, SLOT); }
      ctx.strokeStyle = hover === i && i !== drag.from ? '#ffd93d' : i === me.slot ? '#fff' : it ? tint(it) : '#4a5170';
      ctx.lineWidth = i === me.slot || hover === i ? 3 : 2;
      ctx.strokeRect(x + 1, SY + 1, SLOT - 2, SLOT - 2);
      text(ctx, keyName(keys['slot' + (i + 1)]), x + 5, SY + 4, '#c8cde6', '700 10px system-ui', 'left');
      if (!it || (drag && drag.from === i)) return;
      drawAny(ctx, it, x + SLOT / 2, SY + 27, it.kind === 'gun' ? 1 : 1.1);
      text(ctx, it.kind === 'gun' ? it.mag + '/' + G.GUNS[it.type].mag : it.count + '/' + G.STACK, x + SLOT / 2, SY + 45, '#fff', '700 11px system-ui');
    });
    const held = me.inv[me.slot];
    if (me.state === 'ground') {
      const label = me.reloadT > 0 ? 'Reloading…' : me.useT > 0 ? 'Using ' + G.ITEMS[held.type].name + '…' : held ? G.itemName(held) : 'Fists';
      text(ctx, label, W / 2, SY - 8, held ? tint(held) : '#fff', bold, 'center', 'bottom');
      const hurt = me.down || me.reviving ? null : m.knockedMate(me), ch = hurt || me.down ? null : m.nearChest(me), l = ch || hurt || me.down ? null : m.nearLoot(me);
      if (hurt || ch || l) text(ctx, keyName(keys.interact) + ': ' + (hurt ? 'revive ' + hurt.name + ' (5 seconds, stand still)' : ch ? 'open chest' : 'pick up ' + G.itemName(l.item)), W / 2, SY - 32, '#ffd93d', bold, 'center', 'bottom');
      if (m.inGas(me)) text(ctx, 'You are in the gas! Get inside the circle.', W / 2, 112, '#d7ff57', '900 20px system-ui');
    }

    const gasText = g.mode === 'wait' ? 'Gas moves in ' + clockText(g.t) : g.mode === 'close' ? 'Gas closing: ' + clockText(g.t) : 'Gas has stopped';
    if (m.mode !== 'ctf') {
      text(ctx, m.left() + (m.teamSize > 1 ? ' teams left' : ' left') + ' · ' + me.kills + ' eliminated', W - 16, 12, '#fff', '800 16px system-ui', 'right');
      text(ctx, gasText, W - 16, 35, '#d7ff57', '700 14px system-ui', 'right');
      if (m.only) text(ctx, 'Mystery round: ' + G.GUNS[m.only].name + 's only', W - 16, 56, '#ffd93d', '800 14px system-ui', 'right');
      if (m.only && m.time < 6 && me.state !== 'ground') text(ctx, 'Mystery round: ' + G.GUNS[m.only].name + 's only!', W / 2, 190, '#ffd93d', '900 30px system-ui');
    } else {
      const mine = m.flags.blue, theirs = m.flags.red;
      text(ctx, clockText(m.clock), W / 2, 8, m.clock < 30 ? '#ff8a80' : '#fff', '900 24px system-ui');
      text(ctx, 'BLUE ' + m.score.blue, W / 2 - 14, 36, '#7fc0ff', '900 20px system-ui', 'right');
      text(ctx, m.score.red + ' RED', W / 2 + 14, 36, '#ff8a80', '900 20px system-ui', 'left');
      text(ctx, 'Your flag: ' + (mine.home ? 'safe' : mine.carrier ? mine.carrier.name + ' has it!' : 'dropped') + ' · Red flag: ' +
        (theirs.carrier === me ? 'YOU have it!' : theirs.carrier ? theirs.carrier.name + ' has it' : theirs.home ? 'at its base' : 'dropped'), W / 2, 64, '#fff', '700 13px system-ui');
      if (theirs.carrier === me) text(ctx, 'Run back to your base!', W / 2, 84, '#ffd93d', '900 22px system-ui');
      text(ctx, gasText, W - 16, 12, '#d7ff57', '700 14px system-ui', 'right');
      const at = function (o, c, l) { pointer(ctx, (o.x - view.x) * z, (o.y - view.y) * z, c, l); };
      if (theirs.carrier === me) at(mine.base, '#4da3ff', 'Your base'); else at(theirs, '#ff5d5d', 'Red flag');
      if (!mine.home) at(mine, '#4da3ff', 'Your flag');
    }
    m.feed.forEach(function (f, i) { ctx.globalAlpha = Math.min(1, f.t); text(ctx, f.text, 14, 12 + i * 19, '#fff', '600 13px system-ui', 'left'); ctx.globalAlpha = 1; });
    drawMap(ctx, m, pics, W - 164, H - 164, 150, false);
    if (showMap) { ctx.fillStyle = '#0d0f1ab0'; ctx.fillRect(0, 0, W, H); drawMap(ctx, m, pics, W / 2 - 250, 20, 500, true); }
  }

  // ---------- The game ----------

  function start(root, session) {
    const h = KG.h, store = KG.store, me = session.p1;
    const stage = KG.stage(root, 'Gas Rush', session.exit), ctx = stage.ctx, canvas = stage.canvas;
    const prefs = cleanPrefs(store.prefs(me.id, 'gasrush'));
    let mode = 'lobby';        // lobby | play | done
    let match = null, pic = null, clock = 0, z = 0.9, showMap = false;
    let view = { x: 0, y: 0, w: W, h: H };
    let held = {}, hits = {}, wheel = 0, mouse = { x: W / 2 + 100, y: H / 2 }, drag = null, pending = {}, binding = null;
    let eatClick = false;      // the click that set a control must not also press the button under it
    // Playing together: the other laptop's player (session.p2) joins the match, with their own view.
    const net = KG.net && KG.net.role === 'host' ? KG.net : null;
    let z2 = 0.9, view2 = { x: 0, y: 0, w: W, h: H }, showMap2 = false;
    if (net) {
      net.ownSounds = true;
      net.show(drawMate);
      net.onstatus = function () { if (mode === 'lobby') lobby(); };
    }

    function remember() { store.setPrefs(me.id, 'gasrush', prefs); }
    function release() { held = {}; hits = {}; wheel = 0; drag = null; pending = {}; }

    function choose(list, key, after) {
      const row = h('div', { class: 'row' });
      (function paint() {
        row.replaceChildren.apply(row, list.map(function (o) {
          return h('button', { class: 'btn' + (prefs[key] === o[0] ? ' picked' : ''), onclick: function () { prefs[key] = o[0]; remember(); paint(); if (after) after(); } }, o[1]);
        }));
      })();
      return row;
    }

    function lobby() {
      mode = 'lobby';
      match = null;
      release();
      stage.hint.textContent = '';
      canvas.style.cursor = 'default';
      const about = h('p', { class: 'muted' }), count = h('strong', null), teams = h('span', { class: 'muted' });
      const slider = h('input', { type: 'range', min: '1', max: String(MAX_BOTS), value: String(prefs.bots), oninput: function () { prefs.bots = Number(slider.value); remember(); explain(); } });
      function explain() {
        about.textContent = MODE_ABOUT[prefs.mode];
        const blue = Math.floor((prefs.bots + 1) / 2), size = G.MODES[prefs.mode], everyone = prefs.bots + 1;
        count.textContent = prefs.bots + (prefs.bots === 1 ? ' bot' : ' bots');
        teams.textContent = (prefs.mode === 'ctf' ? ' · ' + blue + ' Blue vs ' + (everyone - blue) + ' Red'
          : size > 1 ? ' · ' + Math.ceil(everyone / size) + ' teams of ' + size + (everyone % size ? ' (one smaller)' : '') : '') +
          (prefs.bots < FULL_MATCH ? ' · practice (no rivalry points)' : '');
      }
      explain();
      const panel = KG.panel('Gas Rush lobby',
        h('div', { class: 'lobby-cols' },
          h('div', null, h('h3', null, 'Game mode'), choose(Object.keys(MODE_NAMES).map(function (k) { return [k, MODE_NAMES[k]]; }), 'mode', explain), about),
          h('div', null,
            h('h3', null, 'Bots'), h('div', null, count, teams), slider,
            h('h3', null, 'How good they play'), choose(Object.keys(G.SKILLS).map(function (k) { return [k, G.SKILLS[k].name]; }), 'skill'))),
        net ? h('p', null, net.connected ? session.p2.name + ' plays too, from their laptop' + (prefs.mode === 'solo' || prefs.mode === 'mystery' ? '.' : ', on your team.')
          : 'Waiting for ' + net.mate + ' to connect. Start now to play alone.') : null,
        h('div', { class: 'row' },
          h('button', { class: 'btn primary', onclick: begin }, 'Start match'),
          h('button', { class: 'btn', onclick: function () { controls(lobby); } }, 'Controls')),
        careerTable());
      panel.classList.add('lobby');
      stage.show(panel);
    }

    // The lobby's stats board: everything this player has done in Gas Rush, by mode.
    function careerTable() {
      const career = cleanCareer(store.prefs(me.id, 'gasrush-career')), rows = Object.keys(MODE_NAMES);
      const total = { played: 0, wins: 0, kills: 0 };
      rows.forEach(function (k) { total.played += career[k].played; total.wins += career[k].wins; total.kills += career[k].kills; });
      const cell = function (v) { return h('td', null, v); };
      return h('div', null,
        h('h3', null, me.name + '’s stats'),
        h('table', { class: 'career' },
          h('thead', null, h('tr', null, ['Mode', 'Played', 'Wins', 'Eliminations', 'Best'].map(function (t) { return h('th', null, t); }))),
          h('tbody', null, rows.map(function (k) {
            const r = career[k];
            const best = k === 'ctf' ? r.captures + ' captures' : r.best ? '#' + r.best : '–';
            return h('tr', null, cell(MODE_NAMES[k]), cell(r.played), cell(r.wins), cell(r.kills), cell(best + (r.revives ? ' · ' + r.revives + (r.revives === 1 ? ' revive' : ' revives') : '')));
          }), h('tr', { class: 'total' }, cell('All modes'), cell(total.played), cell(total.wins), cell(total.kills), cell('')))));
    }

    function controls(back) {
      binding = null;
      const grid = h('div', { class: 'keys-grid' }), note = h('p', { class: 'muted' }, 'Click a control, then press the key or mouse button you want. Esc cancels.');
      function paint() {
        grid.replaceChildren.apply(grid, ACTIONS.map(function (a) {
          const wait = binding && binding.action === a[0];
          return h('div', { class: 'control-row' }, h('span', { class: 'grow' }, a[1]),
            h('button', { class: 'btn key' + (wait ? ' waiting' : ''), onclick: function () {
              binding = { action: a[0], done: function (code) {
                binding = null;
                if (code && RESERVED.test(code)) note.textContent = 'That key is used by the browser or the pause menu. Pick another.';
                else if (code) {
                  const old = prefs.controls[a[0]], clash = ACTIONS.filter(function (o) { return o[0] !== a[0] && prefs.controls[o[0]] === code; })[0];
                  if (clash) prefs.controls[clash[0]] = old;
                  prefs.controls[a[0]] = code;
                  note.textContent = clash ? 'Swapped with "' + clash[1] + '".' : 'Saved.';
                  remember();
                }
                paint();
              } };
              paint();
            } }, wait ? 'Press…' : keyName(prefs.controls[a[0]])));
        }));
      }
      paint();
      const panel = KG.panel('Controls for ' + me.name, note, grid, h('div', { class: 'row' },
        h('button', { class: 'btn primary', onclick: function () { binding = null; back(); } }, 'Done'),
        h('button', { class: 'btn', onclick: function () { binding = null; prefs.controls = defaults(); remember(); note.textContent = 'Back to the default controls.'; paint(); } }, 'Reset')));
      panel.classList.add('lobby');
      stage.show(panel);
    }

    function begin() {
      const mate = net && net.connected && session.p2 ? session.p2 : null;
      match = new G.Match({ mode: prefs.mode, bots: prefs.bots, skill: prefs.skill, name: me.name, color: me.color,
        mate: mate ? { name: mate.name, color: mate.color } : null });
      match.settings = { bots: prefs.bots, skill: prefs.skill };
      match.human.avatar = me.avatar;
      if (mate) match.mate.avatar = mate.avatar;
      showMap2 = false;
      pic = mapPicture(match.world, 600);
      showMap = false;
      release();
      mode = 'play';
      resume();
      KG.sound('go');
    }

    function resume() {
      release();
      stage.hide();
      canvas.style.cursor = 'crosshair';
      stage.hint.textContent = 'Esc: pause · drag an item out of your slots to drop it';
    }

    function pause() {
      release();
      stage.show(KG.panel('Paused',
        h('button', { class: 'btn primary', onclick: resume }, 'Keep playing'),
        h('button', { class: 'btn', onclick: function () { controls(pause); } }, 'Controls'),
        h('button', { class: 'btn', onclick: function () { if (!match.human.alive && match.teamSize > 1) finish(); else lobby(); } }, 'Leave match')));
    }

    function finish() {
      mode = 'done';
      release();
      canvas.style.cursor = 'default';
      const you = match.human, ctf = match.mode === 'ctf', teamPlay = match.teamSize > 1, set = match.settings, full = set.bots >= FULL_MATCH;
      const won = ctf ? match.winnerTeam === 'blue' : teamPlay ? match.winnerTeam === you.team : match.winner === you, skill = G.SKILLS[set.skill];
      if (teamPlay && !match.over) you.place = match.left();   // left while your team was still in
      const career = cleanCareer(store.prefs(me.id, 'gasrush-career')), row = career[match.mode];
      row.played++;
      if (won) row.wins++;
      row.kills += you.kills;
      row.captures = Math.max(row.captures, you.captures);
      row.revives += you.revives;
      if (!ctf && you.place && (!row.best || you.place < row.best)) row.best = you.place;
      store.setPrefs(me.id, 'gasrush-career', career);
      const notes = [], points = {};
      points[me.id] = full && won ? skill.points : 0;
      const best = function (key, v, low) { return full && v > 0 && store.setBest(me.id, 'gasrush', key, v, low); };
      if (!ctf && !teamPlay && best('place', you.place, true)) notes.push('Best finish yet!');
      if (best('elims', you.kills, false)) notes.push('Most eliminations yet!');
      if (ctf && best('captures', you.captures, false)) notes.push('Most captures yet!');
      if (points[me.id]) notes.push('+' + points[me.id] + ' rivalry point' + (points[me.id] > 1 ? 's' : ''));
      const sc = match.score;
      if (full) {
        store.recordResult({
          game: 'gasrush', players: [me.id], winner: won ? me.id : null, points: points,
          note: MODE_NAMES[match.mode] + ': ' + (ctf ? 'Blue ' + sc.blue + ' – ' + sc.red + ' Red' : teamPlay ? 'team #' + you.place + ' of ' + match.teams() : '#' + you.place + ' of ' + (set.bots + 1)) +
            ' · ' + you.kills + ' eliminated (' + skill.name + ' bots)'
        });
      }
      KG.sound(won ? 'win' : 'lose');
      const title = ctf ? (won ? '🏆 Blue wins ' + sc.blue + '–' + sc.red + '!' : match.winnerTeam ? 'Red wins ' + sc.red + '–' + sc.blue : 'Draw ' + sc.blue + '–' + sc.red)
        : teamPlay ? (won ? '🏆 Your ' + (match.teamSize === 2 ? 'duo' : 'squad') + ' wins!' : 'Your team finished #' + you.place + ' of ' + match.teams())
          : won ? '🏆 Last one standing!' : 'You finished #' + you.place + ' of ' + (set.bots + 1);
      stage.show(KG.panel(title,
        h('p', null, you.kills + ' eliminated' + (ctf ? ' · ' + you.captures + ' captured · out ' + you.deaths + ' times'
          : (you.revives ? ' · ' + you.revives + (you.revives === 1 ? ' revive' : ' revives') : '') + (match.only ? ' · ' + G.GUNS[match.only].name + ' round' : '') + ' · ' + KG.fmtTime(match.time) + (won || !you.beatenBy ? '' : ' · out by ' + you.beatenBy))),
        mateLine(),
        notes.length ? h('p', { class: 'big-medal' }, notes.join(' ')) : null,
        h('button', { class: 'btn primary', onclick: begin }, 'Play again'),
        h('button', { class: 'btn', onclick: lobby }, 'Back to lobby')));
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();   // so a held key can't press Play again
    }

    // How the other laptop's player did, for the results box (both laptops see it).
    function mateLine() {
      const m = match.mate;
      if (!m) return null;
      return h('p', null, m.name + ': ' + (match.mode === 'ctf' ? m.captures + ' captured · ' : match.winner === m ? '🏆 last one standing · ' : m.place && match.teamSize === 1 ? '#' + m.place + ' · ' : '') +
        m.kills + ' eliminated' + (m.revives ? ' · ' + m.revives + (m.revives === 1 ? ' revive' : ' revives') : ''));
    }

    // ----- Input -----

    function press(code) { if (!held[code]) hits[code] = true; held[code] = true; }
    function playing() { return mode === 'play' && !stage.open; }
    function onKeyDown(e) {
      if (binding) { e.preventDefault(); e.stopPropagation(); binding.done(e.code === 'Escape' ? null : e.code); return; }
      if (e.code === 'Escape' && mode === 'play' && !e.repeat) {
        if (!stage.open) pause(); else resume();
        return;
      }
      if (!playing() || e.metaKey || e.ctrlKey || e.altKey) return;
      if (ACTIONS.some(function (a) { return prefs.controls[a[0]] === e.code; })) e.preventDefault();
      press(e.code);
    }
    function onKeyUp(e) { held[e.code] = false; }
    function point(e) {
      const box = canvas.getBoundingClientRect();
      mouse.x = (e.clientX - box.left) / box.width * W;
      mouse.y = (e.clientY - box.top) / box.height * H;
      if (drag) { drag.x = mouse.x; drag.y = mouse.y; }
    }
    function onMouseDown(e) {
      if (binding) { e.preventDefault(); e.stopPropagation(); eatClick = e.button === 0; binding.done('Mouse' + e.button); return; }
      if (!playing() || e.target !== canvas) return;
      e.preventDefault();
      point(e);
      const i = e.button === 0 && match.human.state === 'ground' ? slotAt(mouse.x, mouse.y) : -1;
      if (i >= 0) { if (match.human.inv[i]) drag = { from: i, x: mouse.x, y: mouse.y }; else pending.slot = i; return; }
      press('Mouse' + e.button);
    }
    function onMouseUp(e) {
      held['Mouse' + e.button] = false;
      if (!drag || e.button !== 0) return;
      point(e);
      const to = slotAt(drag.x, drag.y);
      if (to === drag.from) pending.slot = to;
      else if (to >= 0) pending.swap = [drag.from, to];
      else if (!overBar(drag.x, drag.y)) pending.drop = drag.from;
      drag = null;
    }
    function onClick(e) { if (eatClick) { eatClick = false; e.preventDefault(); e.stopPropagation(); } }
    function onMove(e) { if (playing()) point(e); }
    function onWheel(e) { if (playing()) { e.preventDefault(); if (e.deltaY) wheel = e.deltaY > 0 ? 1 : -1; } }
    function onMenu(e) { if (playing() || binding || e.target === canvas) e.preventDefault(); }
    const listeners = [
      [window, 'keydown', onKeyDown, true], [window, 'keyup', onKeyUp, true], [window, 'mousedown', onMouseDown, true], [window, 'mouseup', onMouseUp, true],
      [window, 'click', onClick, true], [window, 'mousemove', onMove, false], [window, 'contextmenu', onMenu, true], [window, 'blur', release, false],
      [canvas, 'wheel', onWheel, { passive: false }]
    ];
    listeners.forEach(function (l) { l[0].addEventListener(l[1], l[2], l[3]); });

    function read() {
      const inp = G.blankInput(), k = prefs.controls;
      inp.mx = (held[k.right] ? 1 : 0) - (held[k.left] ? 1 : 0);
      inp.my = (held[k.down] ? 1 : 0) - (held[k.up] ? 1 : 0);
      inp.fire = !!held[k.fire] || !!hits[k.fire];
      inp.hit = !!hits[k.fire];
      inp.interact = !!hits[k.interact];
      inp.jump = !!hits[k.jump];
      inp.reload = !!hits[k.reload];
      inp.cycle = (hits[k.next] ? 1 : 0) + wheel;
      for (let i = 0; i < 5; i++) if (hits[k['slot' + (i + 1)]]) inp.slot = i;
      if (hits[k.drop]) inp.drop = match.human.slot;
      if (pending.slot != null) inp.slot = pending.slot;
      if (pending.swap) inp.swap = pending.swap;
      if (pending.drop != null) inp.drop = pending.drop;
      if (hits[k.map]) showMap = !showMap;
      inp.aimX = view.x + mouse.x / z;
      inp.aimY = view.y + mouse.y / z;
      hits = {}; pending = {}; wheel = 0;
      return inp;
    }

    // The other laptop's keys and mouse (js/net.js), with the default controls (arrow keys move too).
    function readMate() {
      const r = net.remote, inp = G.blankInput(), k = defaults(), m = match.mate;
      const on = function (c) { return !!r.down[c]; }, hit = function (c) { return !!r.hits[c]; };
      inp.mx = (on(k.right) || on('ArrowRight') ? 1 : 0) - (on(k.left) || on('ArrowLeft') ? 1 : 0);
      inp.my = (on(k.down) || on('ArrowDown') ? 1 : 0) - (on(k.up) || on('ArrowUp') ? 1 : 0);
      const bar = m.state === 'ground' ? slotAt(r.mouse.x, r.mouse.y) : -1;   // clicking the slot bar picks a slot, never fires
      if (hit('Mouse0') && bar >= 0) inp.slot = bar;
      const barClick = k.fire === 'Mouse0' && bar >= 0;
      inp.fire = (on(k.fire) || hit(k.fire)) && !barClick;
      inp.hit = hit(k.fire) && !barClick;
      inp.interact = hit(k.interact);
      inp.jump = hit(k.jump);
      inp.reload = hit(k.reload);
      inp.cycle = (hit(k.next) ? 1 : 0) + Math.sign(r.wheel);
      r.wheel = 0;
      for (let i = 0; i < 5; i++) if (hit(k['slot' + (i + 1)])) inp.slot = i;
      if (hit(k.drop)) inp.drop = m.slot;
      if (hit(k.map)) showMap2 = !showMap2;
      inp.aimX = view2.x + r.mouse.x / z2;
      inp.aimY = view2.y + r.mouse.y / z2;
      return inp;
    }

    // The camera for the other laptop's player (or whoever they watch once they are out).
    function look2(dt) {
      const m = match.mate;
      let eye = m;
      if (!m.alive) eye = (match.teamSize > 1 ? match.mates(m).filter(function (o) { return o.alive; })[0] : null) || (match.human.alive ? match.human : m);
      const it = eye.inv[eye.slot];
      const want = eye.state === 'plane' ? 0.6 : eye.state === 'drop' ? 0.75 : it && it.type === 'sniper' ? 0.65 : 0.95;
      z2 += (want - z2) * Math.min(1, dt * 5);
      view2 = { x: eye.x - W / z2 / 2, y: eye.y - H / z2 / 2, w: W / z2, h: H / z2 };
      return eye;
    }

    // The other laptop's own view of the match, drawn here and sent as its picture.
    function drawMate(g) {
      if (!match || !match.mate) { g.drawImage(canvas, 0, 0, W, H); return; }
      const eye = look2(1 / 30), real = match.human, realFocus = match.focus;
      match.human = match.mate;   // the drawing code shows "you" as match.human
      match.focus = eye;
      try {
        drawWorld(g, match, view2, z2, clock);
        drawHud(g, match, pic, defaults(), view2, z2, null, showMap2);
      } finally { match.human = real; match.focus = realFocus; }
    }

    function look(dt) {
      let you = match.human;
      if (!you.alive && match.teamSize > 1) you = match.mates(you).filter(function (o) { return o.alive; })[0] || you;   // watch a teammate
      else if (!you.alive && match.mate && match.mate.alive) you = match.mate;   // or the other laptop's player
      match.focus = you;
      const it = you.inv[you.slot];
      const want = you.state === 'plane' ? 0.6 : you.state === 'drop' ? 0.75 : it && it.type === 'sniper' ? 0.65 : 0.95;
      z += (want - z) * Math.min(1, dt * 5);
      view = { x: you.x - W / z / 2, y: you.y - H / z / 2, w: W / z, h: H / z };
    }

    function update(dt) {
      clock += dt;
      if (!playing()) return;
      look(dt);
      match.step(dt, read(), match.mate && net ? readMate() : null);
      const you = match.human, played = {}, heard = {};
      match.events.forEach(function (e) {
        const name = { ouch: 'guard', capture: 'win' }[e.name] || e.name, everywhere = e.name === 'capture' || e.name === 'special';
        // Each laptop hears what happens near its own player.
        if (match.mate && net && !heard[e.name] && (everywhere || dist(e, match.mate) <= 750)) { heard[e.name] = true; net.soundTo(name); }
        if (played[e.name] || (!everywhere && dist(e, you) > 750)) return;
        played[e.name] = true;
        KG.sound(name);
      });
      if (you.state !== 'ground') drag = null;
      if (match.over) finish();
    }
    function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

    function draw() {
      if (!match) { ctx.fillStyle = '#6dbb55'; ctx.fillRect(0, 0, W, H); return; }
      look(0);
      drawWorld(ctx, match, view, z, clock);
      drawHud(ctx, match, pic, prefs.controls, view, z, drag, showMap);
      if (drag && match.human.inv[drag.from]) {
        drawAny(ctx, match.human.inv[drag.from], drag.x, drag.y, 1.2);
        if (!overBar(drag.x, drag.y)) text(ctx, 'Let go to drop', drag.x, drag.y - 24, '#ffd93d', '800 14px system-ui', 'center', 'bottom');
      }
    }

    const stopLoop = KG.loop(update, draw);
    lobby();
    return function () {
      if (net) { net.ownSounds = false; net.onstatus = null; }
      stopLoop();
      listeners.forEach(function (l) { l[0].removeEventListener(l[1], l[2], l[3]); });
    };
  }

  KG.game('gasrush').start = start;
  G.cleanPrefs = cleanPrefs;
  G.draw = { world: drawWorld, hud: drawHud };
})();
