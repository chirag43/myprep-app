// Ring Rivals: a cartoon one-on-one fighter, best of three rounds.
(function () {
  'use strict';

  const KG = window.KG;
  const W = 960, H = 540, FLOOR = 450, GRAVITY = 2400, JUMP = 820;
  const ROUND_TIME = 60, WINS_NEEDED = 2, MAX_HP = 100;
  const BODY_W = 44, TALL = 96, GUARD_TALL = 72;

  const FIGHTERS = [
    { id: 'blaze', name: 'Blaze', color: '#ff7043', speed: 250, power: 1, reach: 1, special: 'fireball', about: 'All-rounder. Special: fireball.' },
    { id: 'volt', name: 'Volt', color: '#ffd93d', speed: 320, power: 0.85, reach: 0.9, special: 'dash', about: 'Fastest. Special: lightning dash.' },
    { id: 'boulder', name: 'Boulder', color: '#9aa7c7', speed: 195, power: 1.3, reach: 1.05, special: 'quake', about: 'Hits hardest. Special: ground quake.' },
    { id: 'zephyr', name: 'Zephyr', color: '#4dd0c4', speed: 265, power: 0.95, reach: 1.25, special: 'uppercut', about: 'Longest reach. Special: rising uppercut.' }
  ];

  // Times are in seconds. top and bottom are heights above the feet.
  const MOVES = {
    punch: { startup: 0.07, active: 0.09, recover: 0.14, damage: 6, range: 64, top: 92, bottom: 40, push: 170, stun: 0.2 },
    kick: { startup: 0.14, active: 0.1, recover: 0.24, damage: 10, range: 84, top: 64, bottom: 8, push: 300, stun: 0.3 },
    fireball: { startup: 0.25, active: 0.05, recover: 0.3, damage: 18, push: 260, stun: 0.4 },
    dash: { startup: 0.15, active: 0.3, recover: 0.25, damage: 16, range: 50, top: 96, bottom: 0, push: 420, stun: 0.4 },
    quake: { startup: 0.4, active: 0.08, recover: 0.45, damage: 20, range: 330, push: 120, stun: 0.5, lift: 480 },
    uppercut: { startup: 0.1, active: 0.35, recover: 0.3, damage: 16, range: 66, top: 130, bottom: 10, push: 150, stun: 0.5, lift: 620 }
  };
  const CPU = {
    easy: { react: 0.42, attack: 0.35, guard: 0.15 },
    medium: { react: 0.26, attack: 0.6, guard: 0.45 },
    hard: { react: 0.14, attack: 0.85, guard: 0.75 }
  };

  function approach(v, target, step) {
    return v < target ? Math.min(v + step, target) : Math.max(v - step, target);
  }

  // ---------- The match: all rules, no drawing ----------

  function Match(defA, defB) {
    this.fighters = [defA, defB].map(function (def, i) {
      return { def: def, index: i, wins: 0, meter: 0 };
    });
    this.round = 0;
    this.winner = null;        // fighter index once the match is over, -1 for a draw
    this.events = [];
    this.newRound();
  }

  Match.prototype.newRound = function () {
    this.round++;
    this.timer = ROUND_TIME;
    this.phase = 'intro';      // intro | fight | ko | over
    this.phaseT = 1.6;
    this.shots = [];
    this.sparks = [];
    this.shake = 0;
    this.roundWinner = null;
    this.fighters.forEach(function (f, i) {
      f.x = i === 0 ? 300 : 660;
      f.y = FLOOR;
      f.vx = f.vy = f.kx = 0;
      f.face = i === 0 ? 1 : -1;
      f.hp = MAX_HP;
      f.move = null;
      f.moveT = 0;
      f.moveHit = false;
      f.stun = 0;
      f.guard = false;
      f.walkT = 0;
      f.flash = 0;
    });
  };

  Match.prototype.startMove = function (f, name) {
    f.move = name;
    f.moveT = 0;
    f.moveHit = false;
    f.guard = false;
    this.events.push(MOVES[name].startup > 0.2 || name === 'dash' || name === 'uppercut' ? 'special' : 'swing');
  };

  Match.prototype.land = function (attacker, target, m, dir) {
    const guarded = target.guard && target.stun <= 0 && !target.move && target.face === -dir;
    const damage = m.damage * attacker.def.power * (guarded ? 0.2 : 1);
    target.hp = Math.max(0, target.hp - damage);
    target.kx = dir * m.push * (guarded ? 0.4 : 1);
    attacker.meter = Math.min(100, attacker.meter + damage * 2.2);
    target.meter = Math.min(100, target.meter + damage * 1.1);
    if (!guarded) {
      target.stun = m.stun;
      target.move = null;
      target.flash = 0.12;
      if (m.lift) target.vy = -m.lift;
    }
    this.sparks.push({ x: target.x - dir * 12, y: target.y - 60, t: 0.25, guarded: guarded });
    this.events.push(guarded ? 'guard' : 'hit');
  };

  Match.prototype.strike = function (f, o, m) {
    const reach = m.range * f.def.reach;
    const x0 = Math.min(f.x, f.x + f.face * reach), x1 = Math.max(f.x, f.x + f.face * reach);
    const tall = o.guard ? GUARD_TALL : TALL;
    const hits = x1 > o.x - BODY_W / 2 && x0 < o.x + BODY_W / 2 && f.y - m.top < o.y && f.y - m.bottom > o.y - tall;
    if (hits) { f.moveHit = true; this.land(f, o, m, f.face); }
  };

  Match.prototype.stepMove = function (f, o, dt) {
    const m = MOVES[f.move], name = f.move;
    const was = f.moveT;
    f.moveT += dt;
    const begins = was < m.startup && f.moveT >= m.startup;       // the step the move turns active
    const active = f.moveT >= m.startup && f.moveT < m.startup + m.active;

    if (name === 'fireball') {
      if (begins) this.shots.push({ x: f.x + f.face * 40, y: f.y - 60, vx: f.face * 540, owner: f.index });
    } else if (name === 'quake') {
      if (begins) {
        this.shake = 0.35;
        if (o.y >= FLOOR - 1 && Math.abs(o.x - f.x) < m.range) this.land(f, o, m, o.x >= f.x ? 1 : -1);
      }
    } else {
      if (name === 'dash' && active) f.vx = f.face * 880;
      if (name === 'uppercut' && begins) { f.vy = -780; f.vx = f.face * 120; }
      if (active && !f.moveHit) this.strike(f, o, m);
    }
    if (f.moveT >= m.startup + m.active + m.recover) f.move = null;
  };

  // inp = { left, right, down (held), up, punch, kick, special (pressed this step) }
  Match.prototype.stepFighter = function (f, o, inp, dt) {
    const grounded = f.y >= FLOOR;
    f.flash = Math.max(0, f.flash - dt);

    if (f.stun > 0) {
      f.stun -= dt;
      f.guard = false;
      if (grounded) f.vx = approach(f.vx, 0, 1800 * dt);
    } else if (f.move) {
      // A special pressed just after a punch or kick started replaces it.
      if (inp.special && f.meter >= 100 && f.moveT < 0.08 && (f.move === 'punch' || f.move === 'kick')) {
        f.meter = 0;
        this.startMove(f, f.def.special);
      }
      if (grounded && f.move !== 'dash') f.vx = approach(f.vx, 0, 2400 * dt);
      this.stepMove(f, o, dt);
    } else {
      if (grounded) f.face = o.x >= f.x ? 1 : -1;
      f.guard = grounded && inp.down;
      if (inp.special && f.meter >= 100) {
        f.meter = 0;
        this.startMove(f, f.def.special);
      } else if (inp.punch && !f.guard) {
        this.startMove(f, 'punch');
      } else if (inp.kick && !f.guard) {
        this.startMove(f, 'kick');
      } else {
        const dir = f.guard ? 0 : (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
        if (grounded) {
          f.vx = dir * f.def.speed * (dir === -f.face ? 0.8 : 1);   // backing away is slower
          if (inp.up && !f.guard) { f.vy = -JUMP; this.events.push('jump'); }
        } else if (dir) {
          f.vx = approach(f.vx, dir * f.def.speed, 900 * dt);
        }
      }
    }

    f.walkT += Math.abs(f.vx) * dt;
    f.vy += GRAVITY * dt;
    f.x += (f.vx + f.kx) * dt;
    f.y += f.vy * dt;
    f.kx = approach(f.kx, 0, 1400 * dt);
    if (f.y >= FLOOR) { f.y = FLOOR; f.vy = 0; }
    f.x = Math.max(40, Math.min(W - 40, f.x));
  };

  Match.prototype.endRound = function (winnerIndex) {
    this.phase = 'ko';
    this.phaseT = 2.4;
    this.roundWinner = winnerIndex;
    if (winnerIndex >= 0) this.fighters[winnerIndex].wins++;
    this.events.push('ko');
  };

  Match.prototype.step = function (dt, inputs) {
    this.events.length = 0;
    this.shake = Math.max(0, this.shake - dt);
    this.sparks = this.sparks.filter(function (s) { return (s.t -= dt) > 0; });
    const a = this.fighters[0], b = this.fighters[1];
    const idle = {};

    if (this.phase === 'over') return;
    if (this.phase === 'intro') {
      this.phaseT -= dt;
      if (this.phaseT <= 0) { this.phase = 'fight'; this.events.push('go'); }
      return;
    }
    if (this.phase === 'ko') {
      // Fighters keep falling and sliding, but nobody can act.
      this.stepFighter(a, b, idle, dt);
      this.stepFighter(b, a, idle, dt);
      this.phaseT -= dt;
      if (this.phaseT <= 0) {
        const champ = this.fighters.filter(function (f) { return f.wins >= WINS_NEEDED; })[0];
        if (champ) { this.phase = 'over'; this.winner = champ.index; }
        else if (this.round >= 5) { this.phase = 'over'; this.winner = a.wins === b.wins ? -1 : a.wins > b.wins ? 0 : 1; }
        else this.newRound();
      }
      return;
    }

    this.timer -= dt;
    this.stepFighter(a, b, inputs[0], dt);
    this.stepFighter(b, a, inputs[1], dt);

    // Fighters cannot walk through each other.
    const gap = b.x - a.x, need = BODY_W + 2;
    if (Math.abs(gap) < need && Math.abs(a.y - b.y) < TALL * 0.8) {
      const fix = (need - Math.abs(gap)) / 2 * (gap >= 0 ? 1 : -1);
      a.x = Math.max(40, Math.min(W - 40, a.x - fix));
      b.x = Math.max(40, Math.min(W - 40, b.x + fix));
    }

    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i], target = this.fighters[1 - s.owner];
      s.x += s.vx * dt;
      const tall = target.guard ? GUARD_TALL : TALL;
      if (Math.abs(s.x - target.x) < BODY_W / 2 + 12 && s.y > target.y - tall && s.y < target.y) {
        this.land(this.fighters[s.owner], target, MOVES.fireball, s.vx > 0 ? 1 : -1);
        this.shots.splice(i, 1);
      } else if (s.x < -40 || s.x > W + 40) {
        this.shots.splice(i, 1);
      }
    }

    if (a.hp <= 0 || b.hp <= 0 || this.timer <= 0) {
      this.timer = Math.max(0, this.timer);
      this.endRound(a.hp === b.hp ? -1 : a.hp > b.hp ? 0 : 1);
    }
  };

  // ---------- Computer opponent ----------

  // Returns the inputs for fighter `me`. `brain` keeps its plan between steps.
  function think(match, me, level, brain, dt) {
    const cfg = CPU[level], f = match.fighters[me], o = match.fighters[1 - me];
    const inp = { left: false, right: false, down: false, up: false, punch: false, kick: false, special: false };
    brain.t = (brain.t || 0) - dt;
    if (brain.t <= 0) {
      brain.t = cfg.react * (0.6 + Math.random() * 0.8);
      const dist = Math.abs(o.x - f.x);
      const incoming = match.shots.some(function (s) {
        return s.owner !== me && Math.abs(s.x - f.x) < 240 && (s.vx > 0) === (f.x > s.x);
      });
      const threat = incoming || (o.move && dist < 160);
      const inRange = dist < MOVES.kick.range * f.def.reach + 14;
      const sp = f.def.special;
      const specialOk = f.meter >= 100 && (sp === 'fireball' ? dist > 120 : sp === 'dash' ? dist < 420 : sp === 'quake' ? dist < 300 && o.y >= FLOOR - 1 : dist < 90);
      brain.plan = { walk: 0, guard: false };

      if (threat && Math.random() < cfg.guard) brain.plan.guard = true;
      else if (specialOk && Math.random() < cfg.attack) inp.special = true;
      else if (inRange) {
        if (Math.random() < cfg.attack) {
          if (dist < MOVES.punch.range * f.def.reach + 14 && Math.random() < 0.6) inp.punch = true; else inp.kick = true;
        } else if (Math.random() < 0.35) brain.plan.walk = -1;
      } else {
        brain.plan.walk = 1;
        if (Math.random() < 0.07) inp.up = true;
      }
    }
    const toward = o.x >= f.x ? 1 : -1, walk = brain.plan.walk * toward;
    inp.left = walk < 0;
    inp.right = walk > 0;
    inp.down = brain.plan.guard;
    return inp;
  }

  // ---------- Drawing ----------

  function limb(ctx, a, b, width, color) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
  }

  function blob(ctx, at, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(at[0], at[1], r, 0, 7);
    ctx.fill();
  }

  function drawFighter(ctx, f, o, clock, markColor) {
    const d = f.face, x = f.x, y = f.y;
    const m = f.move && MOVES[f.move];
    const active = m && f.moveT >= m.startup && f.moveT < m.startup + m.active;
    const windup = m && f.moveT < m.startup;
    const down = f.hp <= 0 && f.y >= FLOOR;
    const crouch = f.guard ? 22 : f.move === 'quake' && !windup ? 16 : 0;
    const air = y < FLOOR;
    let lean = f.stun > 0 ? -d * 10 : f.move === 'dash' && active ? d * 14 : 0;

    ctx.save();
    if (down) {
      // Knocked out: the whole figure lies on its back.
      ctx.translate(x, y - 8);
      ctx.rotate(-d * Math.PI / 2);
      ctx.translate(-x, -(y - 8));
      lean = 0;
    }

    const bob = !m && !air && Math.abs(f.vx) < 5 ? Math.sin(clock * 5 + f.index) * 1.5 : 0;
    const hip = [x, y - 44 + crouch];
    const sh = [x + lean, hip[1] - 34 + crouch * 0.3 + bob];
    const head = [sh[0] + lean * 0.4 + d * 2, sh[1] - 17];
    let footF = [x + d * 14, y], footB = [x - d * 13, y];
    let handF = [sh[0] + d * 24, sh[1] + 10], handB = [sh[0] + d * 9, sh[1] + 16];

    if (air) { footF = [x + d * 10, y - 4]; footB = [x - d * 9, y - 12]; }
    else if (!m && Math.abs(f.vx) > 5) {
      const swing = Math.sin(f.walkT * 0.09) * 13;
      footF[0] += swing; footB[0] -= swing;
    }
    if (f.guard) { handF = [sh[0] + d * 20, sh[1] - 8]; handB = [sh[0] + d * 17, sh[1] + 6]; }
    if (f.stun > 0) { handF = [sh[0] - d * 4, sh[1] + 26]; handB = [sh[0] - d * 16, sh[1] + 22]; }

    const reach = m && m.range ? m.range * f.def.reach : 0;
    if (f.move === 'punch') {
      handF = windup ? [sh[0] - d * 2, sh[1] + 8] : active ? [x + d * reach, sh[1] + 4] : [sh[0] + d * 30, sh[1] + 8];
    } else if (f.move === 'kick') {
      footF = windup ? [x + d * 12, y - 22] : active ? [x + d * reach, y - 40] : [x + d * 26, y - 14];
    } else if (f.move === 'fireball') {
      handF = windup ? [sh[0] - d * 8, sh[1] + 8] : [sh[0] + d * 34, sh[1] + 4];
      handB = windup ? [sh[0] - d * 12, sh[1] + 14] : [sh[0] + d * 30, sh[1] + 12];
    } else if (f.move === 'dash') {
      handF = [sh[0] + d * 34, sh[1] + 6]; handB = [sh[0] - d * 20, sh[1] + 10];
    } else if (f.move === 'quake') {
      handF = windup ? [sh[0] + d * 8, sh[1] - 34] : [sh[0] + d * 18, y - 6];
      handB = windup ? [sh[0] - d * 8, sh[1] - 34] : [sh[0] + d * 6, y - 6];
    } else if (f.move === 'uppercut') {
      handF = windup ? [sh[0] + d * 10, sh[1] + 24] : [sh[0] + d * 14, sh[1] - 40];
    }

    const skin = f.flash > 0 ? '#ffffff' : f.def.color;
    const dark = '#14162a';
    ctx.lineCap = 'round';
    limb(ctx, hip, footB, 11, skin);
    limb(ctx, sh, handB, 9, skin);
    blob(ctx, handB, 7, '#eef0fa');
    limb(ctx, sh, hip, 26, skin);
    limb(ctx, hip, footF, 11, skin);
    blob(ctx, footF, 6, '#eef0fa');
    blob(ctx, footB, 6, '#c8cde6');
    blob(ctx, head, 14, skin);
    ctx.fillStyle = '#14162a';
    ctx.fillRect(head[0] + d * 5 - 2, head[1] - 4, 4, f.stun > 0 || down ? 2 : 6);
    limb(ctx, [head[0] - d * 13, head[1] - 7], [head[0] + d * 13, head[1] - 7], 4, dark);   // headband
    limb(ctx, sh, handF, 9, skin);
    blob(ctx, handF, 8, '#eef0fa');

    if (f.guard) {
      ctx.strokeStyle = '#ffffffaa';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x + d * 8, y - 50, 44, d > 0 ? -1.1 : Math.PI - 1.1, d > 0 ? 1.1 : Math.PI + 1.1);
      ctx.stroke();
    }
    ctx.restore();
    ctx.lineWidth = 1;

    if (!down) {
      ctx.fillStyle = markColor;
      ctx.beginPath();
      ctx.moveTo(x - 7, y - TALL - 34); ctx.lineTo(x + 7, y - TALL - 34); ctx.lineTo(x, y - TALL - 24);
      ctx.fill();
    }
  }

  function drawArena(ctx) {
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#1b1f3a');
    sky.addColorStop(1, '#3a2a55');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#ffffff10';
    for (let i = 0; i < 40; i++) ctx.fillRect((i * 97) % W, 150 + ((i * 53) % 110), 14, 14);   // crowd
    ctx.strokeStyle = '#eef0fa55';
    ctx.lineWidth = 3;
    [330, 370, 410].forEach(function (y) {
      ctx.beginPath(); ctx.moveTo(20, y); ctx.lineTo(W - 20, y); ctx.stroke();
    });
    ctx.fillStyle = '#c8cde6';
    ctx.fillRect(14, 310, 12, 150);
    ctx.fillRect(W - 26, 310, 12, 150);
    ctx.fillStyle = '#3d4470';
    ctx.fillRect(0, FLOOR + 6, W, H - FLOOR);
    ctx.fillStyle = '#565f99';
    ctx.fillRect(0, FLOOR + 6, W, 8);
    ctx.lineWidth = 1;
  }

  function drawHud(ctx, match, people) {
    ctx.textBaseline = 'top';
    match.fighters.forEach(function (f, i) {
      const left = i === 0, barW = 380, x = left ? 30 : W - 30 - barW;
      ctx.fillStyle = '#0d0f1a';
      ctx.fillRect(x, 28, barW, 22);
      const hpW = barW * f.hp / MAX_HP;
      ctx.fillStyle = f.hp > 30 ? '#4cd97b' : '#ff5d5d';
      ctx.fillRect(left ? x + barW - hpW : x, 28, hpW, 22);
      ctx.strokeStyle = '#eef0fa';
      ctx.strokeRect(x + 0.5, 28.5, barW, 22);

      const mW = 180, mx = left ? x : x + barW - mW;
      ctx.fillStyle = '#0d0f1a';
      ctx.fillRect(mx, 56, mW, 8);
      ctx.fillStyle = f.meter >= 100 ? '#ffd93d' : '#5b8cff';
      const fill = mW * f.meter / 100;
      ctx.fillRect(left ? mx : mx + mW - fill, 56, fill, 8);

      ctx.font = '700 15px system-ui, sans-serif';
      ctx.textAlign = left ? 'left' : 'right';
      ctx.fillStyle = people[i].color;
      ctx.fillText(people[i].name + ' · ' + f.def.name, left ? x : x + barW, 8);
      if (f.meter >= 100) {
        ctx.fillStyle = '#ffd93d';
        ctx.font = '700 12px system-ui, sans-serif';
        ctx.fillText('SPECIAL READY', left ? mx + mW + 8 : mx - 8, 53);
      }
      for (let w = 0; w < WINS_NEEDED; w++) {
        ctx.fillStyle = w < f.wins ? '#ffd93d' : '#0d0f1a';
        ctx.beginPath();
        ctx.arc(left ? x + barW - 10 - w * 20 : x + 10 + w * 20, 74, 6, 0, 7);
        ctx.fill();
      }
    });
    ctx.textAlign = 'center';
    ctx.fillStyle = '#eef0fa';
    ctx.font = '800 30px system-ui, sans-serif';
    ctx.fillText(Math.ceil(match.timer), W / 2, 22);
  }

  function drawMatch(ctx, match, people, clock) {
    ctx.save();
    if (match.shake > 0) ctx.translate((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12);
    drawArena(ctx);
    const a = match.fighters[0], b = match.fighters[1];
    drawFighter(ctx, a, b, clock, people[0].color);
    drawFighter(ctx, b, a, clock, people[1].color);

    match.shots.forEach(function (s) {
      blob(ctx, [s.x, s.y], 16, '#ff704366');
      blob(ctx, [s.x, s.y], 10, '#ffd93d');
    });
    match.sparks.forEach(function (s) {
      ctx.strokeStyle = s.guarded ? '#9ad0ff' : '#ffd93d';
      ctx.lineWidth = 3;
      const r = (0.25 - s.t) * 120 + 6;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const ang = i * Math.PI / 3;
        ctx.moveTo(s.x + Math.cos(ang) * r * 0.5, s.y + Math.sin(ang) * r * 0.5);
        ctx.lineTo(s.x + Math.cos(ang) * r, s.y + Math.sin(ang) * r);
      }
      ctx.stroke();
      ctx.lineWidth = 1;
    });
    if (match.shake > 0) {
      ctx.strokeStyle = '#eef0fa';
      ctx.lineWidth = 4;
      const q = match.fighters.filter(function (f) { return f.move === 'quake'; })[0];
      if (q) {
        const r = (0.35 - match.shake) * 900;
        ctx.beginPath(); ctx.moveTo(q.x - r, FLOOR + 4); ctx.lineTo(q.x + r, FLOOR + 4); ctx.stroke();
      }
      ctx.lineWidth = 1;
    }
    ctx.restore();
    drawHud(ctx, match, people);

    let banner = '';
    if (match.phase === 'intro') banner = match.phaseT > 0.6 ? 'Round ' + match.round : 'Fight!';
    else if (match.phase === 'ko') banner = match.timer <= 0 ? 'Time!' : 'K.O.';
    if (banner) {
      ctx.font = '900 84px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 8;
      ctx.strokeStyle = '#14162a';
      ctx.strokeText(banner, W / 2, 220);
      ctx.fillStyle = '#ffd93d';
      ctx.fillText(banner, W / 2, 220);
      ctx.lineWidth = 1;
    }
  }

  // ---------- The game ----------

  function start(root, session) {
    const h = KG.h, store = KG.store, input = KG.input;
    const stage = KG.stage(root, 'Ring Rivals', session.exit);
    const ctx = stage.ctx;
    const computer = { name: 'Computer', color: '#c8cde6', avatar: '🤖' };
    let mode = 'menu';         // menu | pick | fight | done
    let cpuLevel = null;       // null when two people play
    let people = [session.p1, session.p2 || computer];
    let picks = [0, 1], locked = [false, false];
    let match = new Match(FIGHTERS[0], FIGHTERS[1]);
    let brain = {};
    let clock = 0;

    function showMenu() {
      mode = 'menu';
      stage.hint.textContent = '';
      const p1 = session.p1, p2 = session.p2;
      function vsCpu(level, label) {
        return h('button', {
          class: 'btn' + (!p2 && level === 'easy' ? ' primary' : ''),
          onclick: function () { cpuLevel = level; people = [p1, computer]; showPick(); }
        }, p1.name + ' vs Computer: ' + label);
      }
      stage.show(KG.panel('Ring Rivals',
        p2 && h('button', {
          class: 'btn primary',
          onclick: function () { cpuLevel = null; people = [p1, p2]; showPick(); }
        }, p1.name + ' vs ' + p2.name),
        vsCpu('easy', 'Easy'), vsCpu('medium', 'Medium'), vsCpu('hard', 'Hard'),
        h('p', { class: 'muted' }, 'Left/Right walk · Up jumps · Hold Down to guard · Action 1 punch · Action 2 kick · ' +
          'Both actions together when your meter is full: special move.')));
    }

    function showPick() {
      mode = 'pick';
      locked = [false, !!cpuLevel];
      if (cpuLevel) picks[1] = Math.floor(Math.random() * FIGHTERS.length);
      paintPick();
    }

    function paintPick() {
      stage.show(KG.panel('Choose your fighter',
        h('div', { class: 'fighter-grid' }, FIGHTERS.map(function (def, i) {
          return h('div', { class: 'fighter-card', tint: def.color },
            h('strong', null, def.name),
            h('span', { class: 'muted' }, def.about),
            h('div', { class: 'pickers' }, [0, 1].map(function (who) {
              if (picks[who] !== i || (who === 1 && cpuLevel && !locked[0])) return null;
              return h('span', { class: 'picker' + (locked[who] ? ' locked' : ''), tint: people[who].color },
                people[who].name + (locked[who] ? ' ✓' : ''));
            })));
        })),
        h('p', { class: 'muted' }, 'Move with Left/Right, lock in with Action 1.'),
        h('button', { class: 'btn', onclick: showMenu }, 'Back')));
    }

    function beginMatch() {
      match = new Match(FIGHTERS[picks[0]], FIGHTERS[picks[1]]);
      brain = {};
      mode = 'fight';
      stage.hide();
      stage.hint.textContent = 'Down guards · Action 1 punch · Action 2 kick · both together: special · Esc: menu';
      KG.sound('tick');
    }

    function showPause() {
      stage.show(KG.panel('Paused',
        h('button', { class: 'btn primary', onclick: function () { stage.hide(); } }, 'Keep fighting'),
        h('button', { class: 'btn', onclick: beginMatch }, 'Restart match'),
        h('button', { class: 'btn', onclick: showPick }, 'Change fighters'),
        h('button', { class: 'btn', onclick: showMenu }, 'Change mode')));
    }

    function finish() {
      mode = 'done';
      const w = match.winner, p1 = session.p1;
      let title, detail = '';
      if (cpuLevel) {
        const won = w === 0, gain = won ? { easy: 0, medium: 1, hard: 2 }[cpuLevel] : 0;
        const points = {};
        points[p1.id] = gain;
        store.recordResult({
          game: 'fighter', players: [p1.id], winner: won ? p1.id : null, points: points,
          note: (won ? 'Beat' : w < 0 ? 'Drew with' : 'Lost to') + ' the computer (' + cpuLevel + ')'
        });
        title = won ? p1.name + ' wins!' : w < 0 ? 'It’s a draw!' : 'The computer wins';
        detail = gain ? '+' + gain + ' rivalry ' + (gain === 1 ? 'point' : 'points') : '';
        KG.sound(won ? 'win' : 'lose');
      } else {
        const winner = w >= 0 ? people[w] : null;
        const points = {};
        if (winner) points[winner.id] = 3;
        store.recordResult({
          game: 'fighter', players: [people[0].id, people[1].id], winner: winner && winner.id, points: points,
          note: winner ? '' : 'Draw'
        });
        title = winner ? winner.name + ' wins!' : 'It’s a draw!';
        detail = winner ? '+3 rivalry points' : '';
        KG.sound('win');
      }
      stage.show(KG.panel(title,
        h('p', null, match.fighters[0].wins + ' – ' + match.fighters[1].wins + (detail ? ' · ' + detail : '')),
        h('button', { class: 'btn primary', onclick: beginMatch }, 'Rematch'),
        h('button', { class: 'btn', onclick: showPick }, 'Change fighters'),
        h('button', { class: 'btn', onclick: showMenu }, 'Change mode')));
    }

    function read(slot) {
      const punch = input.hit(slot, 'a1'), kick = input.hit(slot, 'a2');
      const special = (punch && (kick || input.held(slot, 'a2'))) || (kick && input.held(slot, 'a1'));
      return {
        left: input.held(slot, 'left'), right: input.held(slot, 'right'), down: input.held(slot, 'down'),
        up: input.hit(slot, 'up'), punch: punch && !special, kick: kick && !special, special: special
      };
    }

    function updatePick() {
      ['p1', 'p2'].forEach(function (slot, who) {
        if (locked[who] || (who === 1 && cpuLevel)) return;
        const step = (input.hit(slot, 'right') ? 1 : 0) - (input.hit(slot, 'left') ? 1 : 0);
        if (step) {
          picks[who] = (picks[who] + step + FIGHTERS.length) % FIGHTERS.length;
          KG.sound('move');
          paintPick();
        }
        if (input.hit(slot, 'a1')) {
          locked[who] = true;
          KG.sound('pickup');
          paintPick();
        }
      });
      if (locked[0] && locked[1]) beginMatch();
    }

    function update(dt) {
      clock += dt;
      if (mode === 'pick') { updatePick(); return; }
      if (mode !== 'fight') return;
      if (stage.open) {
        if (input.keyHit('Escape')) stage.hide();
        return;
      }
      if (input.keyHit('Escape')) { showPause(); return; }
      match.step(dt, [read('p1'), cpuLevel ? think(match, 1, cpuLevel, brain, dt) : read('p2')]);
      match.events.forEach(function (e) { KG.sound(e === 'ko' ? 'die' : e); });
      if (match.phase === 'over') finish();
    }

    function draw() {
      drawMatch(ctx, match, people, clock);
    }

    input.enable(true);
    const stopLoop = KG.loop(update, draw);
    showMenu();
    return function () {
      stopLoop();
      input.enable(false);
    };
  }

  KG.game('fighter').start = start;
  KG.fighter = { Match: Match, think: think, FIGHTERS: FIGHTERS };
})();
