// Saved data for the whole portal. Everything lives in one localStorage record
// on this laptop; nothing is sent anywhere.
(function () {
  'use strict';

  const KEY = 'kidsGames.data';
  const APP = 'kids-games';
  const VERSION = 1;
  const MAX_PROFILES = 8;
  const MAX_NAME = 16;
  const MAX_RECENT = 50;
  const MAX_LEVELS = 40;
  const ID_RE = /^p[a-z0-9]{4,24}$/;

  const COLORS = ['#ff5d5d', '#ff9f43', '#ffd93d', '#4cd97b', '#35c9d6', '#5b8cff', '#a779ff', '#ff6fb5'];
  const AVATARS = ['🦊', '🐼', '🐯', '🦉', '🐙', '🦖', '🚀', '⚡', '🔥', '🌙', '🎧', '👾'];
  const ACTIONS = ['up', 'left', 'down', 'right', 'a1', 'a2'];
  const DEFAULT_CONTROLS = {
    p1: { up: 'KeyW', left: 'KeyA', down: 'KeyS', right: 'KeyD', a1: 'KeyF', a2: 'KeyG' },
    p2: { up: 'ArrowUp', left: 'ArrowLeft', down: 'ArrowDown', right: 'ArrowRight', a1: 'KeyK', a2: 'KeyL' }
  };

  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function num(x) { return Number.isFinite(Number(x)) ? Number(x) : 0; }

  function blank() {
    return {
      app: APP,
      version: VERSION,
      profiles: [],
      session: { p1: null, p2: null },
      stats: {},        // stats[profileId] = { points, games: { gameId: { played, wins, losses, best } } }
      h2h: {},          // h2h["idA|idB"] = { idA: wins, idB: wins }
      recent: [],       // latest results, newest first
      levels: [],       // custom obstacle-course levels
      settings: { controls: clone(DEFAULT_CONTROLS), sound: true },
      meta: { lastExportAt: null }
    };
  }

  // Rebuilds a clean record from anything (saved data or an imported file),
  // dropping whatever doesn't fit the expected shape.
  function normalize(raw) {
    const d = blank();
    if (!isObj(raw)) return d;

    (Array.isArray(raw.profiles) ? raw.profiles : []).forEach(function (p) {
      if (!isObj(p) || !ID_RE.test(p.id) || typeof p.name !== 'string') return;
      if (d.profiles.length >= MAX_PROFILES || d.profiles.some(function (q) { return q.id === p.id; })) return;
      const name = p.name.trim().slice(0, MAX_NAME);
      if (!name) return;
      d.profiles.push({
        id: p.id,
        name: name,
        color: COLORS.indexOf(p.color) >= 0 ? p.color : COLORS[0],
        avatar: AVATARS.indexOf(p.avatar) >= 0 ? p.avatar : AVATARS[0],
        createdAt: num(p.createdAt) || Date.now()
      });
    });
    const ids = d.profiles.map(function (p) { return p.id; });
    const known = function (id) { return ids.indexOf(id) >= 0; };

    ids.forEach(function (id) {
      const s = isObj(raw.stats) && isObj(raw.stats[id]) ? raw.stats[id] : {};
      const out = { points: num(s.points), games: {} };
      if (isObj(s.games)) {
        Object.keys(s.games).forEach(function (g) {
          const gs = s.games[g];
          if (!isObj(gs) || g === '__proto__') return;
          out.games[g] = {
            played: num(gs.played), wins: num(gs.wins), losses: num(gs.losses),
            best: isObj(gs.best) ? clone(gs.best) : {}
          };
        });
      }
      // Each game's own saved choices (such as controls). Games check these when they load them.
      if (isObj(s.prefs)) {
        Object.keys(s.prefs).forEach(function (g) {
          if (g === '__proto__' || !isObj(s.prefs[g]) || JSON.stringify(s.prefs[g]).length > 4000) return;
          out.prefs = out.prefs || {};
          out.prefs[g] = clone(s.prefs[g]);
        });
      }
      d.stats[id] = out;
    });

    if (isObj(raw.h2h)) {
      Object.keys(raw.h2h).forEach(function (k) {
        const pair = k.split('|');
        const v = raw.h2h[k];
        if (pair.length !== 2 || !known(pair[0]) || !known(pair[1]) || !isObj(v)) return;
        const rec = {};
        rec[pair[0]] = num(v[pair[0]]);
        rec[pair[1]] = num(v[pair[1]]);
        d.h2h[k] = rec;
      });
    }

    (Array.isArray(raw.recent) ? raw.recent : []).slice(0, MAX_RECENT).forEach(function (r) {
      if (!isObj(r) || typeof r.game !== 'string' || !Array.isArray(r.players)) return;
      const players = r.players.filter(known);
      if (!players.length) return;
      d.recent.push({
        game: r.game, at: num(r.at), players: players,
        winner: known(r.winner) ? r.winner : null,
        note: typeof r.note === 'string' ? r.note.slice(0, 80) : ''
      });
    });

    (Array.isArray(raw.levels) ? raw.levels : []).slice(0, MAX_LEVELS).forEach(function (l) {
      if (!isObj(l) || typeof l.id !== 'string' || !Array.isArray(l.rows)) return;
      if (d.levels.some(function (m) { return m.id === l.id; })) return;
      d.levels.push({
        id: l.id.slice(0, 32),
        name: String(l.name || 'My level').slice(0, 24),
        author: String(l.author || '').slice(0, MAX_NAME),
        rows: l.rows.slice(0, 18).map(function (r) { return String(r).slice(0, 32); }),
        updatedAt: num(l.updatedAt)
      });
    });

    if (isObj(raw.session)) {
      d.session.p1 = known(raw.session.p1) ? raw.session.p1 : null;
      d.session.p2 = known(raw.session.p2) && raw.session.p2 !== d.session.p1 ? raw.session.p2 : null;
    }

    if (isObj(raw.settings)) {
      d.settings.sound = raw.settings.sound !== false;
      const c = raw.settings.controls;
      ['p1', 'p2'].forEach(function (slot) {
        ACTIONS.forEach(function (a) {
          if (isObj(c) && isObj(c[slot]) && typeof c[slot][a] === 'string' && c[slot][a]) {
            d.settings.controls[slot][a] = c[slot][a].slice(0, 32);
          }
        });
      });
    }

    if (isObj(raw.meta) && raw.meta.lastExportAt) d.meta.lastExportAt = num(raw.meta.lastExportAt) || null;
    return d;
  }

  let ok = true;   // false when the browser refuses to save
  let data;

  function load() {
    try {
      const text = localStorage.getItem(KEY);
      data = normalize(text ? JSON.parse(text) : null);
    } catch (e) {
      data = blank();
      try { localStorage.getItem(KEY); } catch (e2) { ok = false; }
    }
  }

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(data));
      ok = true;
    } catch (e) {
      ok = false;
    }
    return ok;
  }

  function newId() {
    return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  function profile(id) {
    return data.profiles.find(function (p) { return p.id === id; }) || null;
  }

  function statsFor(id) {
    if (!data.stats[id]) data.stats[id] = { points: 0, games: {} };
    return data.stats[id];
  }

  function gameStats(id, game) {
    const s = statsFor(id);
    if (!s.games[game]) s.games[game] = { played: 0, wins: 0, losses: 0, best: {} };
    return s.games[game];
  }

  function pairKey(a, b) { return a < b ? a + '|' + b : b + '|' + a; }

  const store = {
    COLORS: COLORS,
    AVATARS: AVATARS,
    ACTIONS: ACTIONS,
    MAX_PROFILES: MAX_PROFILES,
    MAX_NAME: MAX_NAME,

    get data() { return data; },
    get ok() { return ok; },
    save: save,
    profile: profile,

    addProfile: function (name, color, avatar) {
      name = String(name || '').trim().slice(0, MAX_NAME);
      if (!name) return { error: 'Type a name first.' };
      if (data.profiles.length >= MAX_PROFILES) return { error: 'There is room for ' + MAX_PROFILES + ' players.' };
      if (data.profiles.some(function (p) { return p.name.toLowerCase() === name.toLowerCase(); })) {
        return { error: 'That name is taken.' };
      }
      const p = {
        id: newId(), name: name,
        color: COLORS.indexOf(color) >= 0 ? color : COLORS[data.profiles.length % COLORS.length],
        avatar: AVATARS.indexOf(avatar) >= 0 ? avatar : AVATARS[data.profiles.length % AVATARS.length],
        createdAt: Date.now()
      };
      data.profiles.push(p);
      statsFor(p.id);
      if (!data.session.p1) data.session.p1 = p.id;
      else if (!data.session.p2) data.session.p2 = p.id;
      save();
      return { profile: p };
    },

    updateProfile: function (id, changes) {
      const p = profile(id);
      if (!p) return { error: 'Player not found.' };
      if (changes.name != null) {
        const name = String(changes.name).trim().slice(0, MAX_NAME);
        if (!name) return { error: 'Type a name first.' };
        if (data.profiles.some(function (q) { return q.id !== id && q.name.toLowerCase() === name.toLowerCase(); })) {
          return { error: 'That name is taken.' };
        }
        p.name = name;
      }
      if (COLORS.indexOf(changes.color) >= 0) p.color = changes.color;
      if (AVATARS.indexOf(changes.avatar) >= 0) p.avatar = changes.avatar;
      save();
      return { profile: p };
    },

    deleteProfile: function (id) {
      data.profiles = data.profiles.filter(function (p) { return p.id !== id; });
      data = normalize(data);   // drops that player's stats, results and session slot
      save();
    },

    setSession: function (slot, id) {
      id = profile(id) ? id : null;
      data.session[slot] = id;
      if (id && data.session.p1 === data.session.p2) data.session[slot === 'p1' ? 'p2' : 'p1'] = null;
      save();
    },

    // Games call this when a match or level ends.
    //   result = { game, players: [id, ...], winner: id or null, points: { id: n }, note }
    recordResult: function (result) {
      const players = (result.players || []).filter(profile);
      if (!players.length) return;
      const winner = players.indexOf(result.winner) >= 0 ? result.winner : null;
      players.forEach(function (id) {
        const g = gameStats(id, result.game);
        g.played += 1;
        if (winner) { if (id === winner) g.wins += 1; else g.losses += 1; }
        statsFor(id).points += num(result.points && result.points[id]);
      });
      if (winner && players.length === 2) {
        const k = pairKey(players[0], players[1]);
        if (!data.h2h[k]) { data.h2h[k] = {}; data.h2h[k][players[0]] = 0; data.h2h[k][players[1]] = 0; }
        data.h2h[k][winner] += 1;
      }
      data.recent.unshift({
        game: result.game, at: Date.now(), players: players, winner: winner,
        note: String(result.note || '').slice(0, 80)
      });
      data.recent.length = Math.min(data.recent.length, MAX_RECENT);
      save();
    },

    // Keeps a personal best, e.g. setBest(id, 'course', 'level3', 41.2, true).
    setBest: function (id, game, key, value, lowerIsBetter) {
      if (!profile(id)) return false;
      const best = gameStats(id, game).best;
      const old = best[key];
      if (old == null || (lowerIsBetter ? value < old : value > old)) {
        best[key] = value;
        save();
        return true;
      }
      return false;
    },

    prefs: function (id, game) {
      const s = data.stats[id];
      return s && s.prefs && s.prefs[game] ? clone(s.prefs[game]) : null;
    },

    setPrefs: function (id, game, value) {
      if (!profile(id)) return;
      const s = statsFor(id);
      s.prefs = s.prefs || {};
      s.prefs[game] = clone(value);
      save();
    },

    headToHead: function (a, b) {
      const rec = data.h2h[pairKey(a, b)] || {};
      return [num(rec[a]), num(rec[b])];
    },

    // Adds a custom level, or updates it when the id already exists.
    saveLevel: function (level) {
      const i = data.levels.findIndex(function (l) { return l.id === level.id; });
      if (i < 0 && data.levels.length >= MAX_LEVELS) return { error: 'There is room for ' + MAX_LEVELS + ' custom levels.' };
      const saved = {
        id: level.id || 'L' + Date.now().toString(36),
        name: String(level.name || '').trim().slice(0, 24) || 'My level',
        author: String(level.author || '').slice(0, MAX_NAME),
        rows: level.rows.slice(),
        updatedAt: Date.now()
      };
      if (i < 0) data.levels.push(saved); else data.levels[i] = saved;
      save();
      return { level: saved };
    },

    deleteLevel: function (id) {
      data.levels = data.levels.filter(function (l) { return l.id !== id; });
      save();
    },

    setControl: function (slot, action, code) {
      const c = data.settings.controls;
      // If the key is already in use, the two actions trade keys.
      ['p1', 'p2'].forEach(function (s) {
        ACTIONS.forEach(function (a) {
          if (c[s][a] === code) c[s][a] = c[slot][action];
        });
      });
      c[slot][action] = code;
      save();
    },

    resetControls: function () {
      data.settings.controls = clone(DEFAULT_CONTROLS);
      save();
    },

    setSound: function (on) {
      data.settings.sound = !!on;
      save();
    },

    exportText: function () {
      data.meta.lastExportAt = Date.now();
      save();
      const out = clone(data);
      out.exportedAt = new Date().toISOString();
      return JSON.stringify(out, null, 2);
    },

    // Reads a backup file's text. Returns { backup, exportedAt } or { error }.
    parseBackup: function (text) {
      let raw;
      try { raw = JSON.parse(text); } catch (e) { return { error: 'That file is not a Home Arcade backup.' }; }
      if (!isObj(raw) || raw.app !== APP) return { error: 'That file is not a Home Arcade backup.' };
      if (num(raw.version) > VERSION) return { error: 'That backup was made by a newer version of Home Arcade.' };
      return { backup: normalize(raw), exportedAt: typeof raw.exportedAt === 'string' ? raw.exportedAt : null };
    },

    // Replaces everything on this laptop with the backup.
    importReplace: function (backup) {
      data = normalize(backup);
      return save();
    },

    // Adds players and levels from the backup that aren't here yet. Players
    // already on this laptop keep their current scores. Returns what was added.
    importMerge: function (backup) {
      const added = { profiles: 0, levels: 0, skipped: 0 };
      const merged = clone(data);
      backup.profiles.forEach(function (p) {
        const clash = merged.profiles.some(function (q) {
          return q.id === p.id || q.name.toLowerCase() === p.name.toLowerCase();
        });
        if (clash || merged.profiles.length >= MAX_PROFILES) { added.skipped += 1; return; }
        merged.profiles.push(p);
        merged.stats[p.id] = backup.stats[p.id];
        added.profiles += 1;
      });
      Object.keys(backup.h2h).forEach(function (k) {
        if (!merged.h2h[k]) merged.h2h[k] = backup.h2h[k];
      });
      backup.levels.forEach(function (l) {
        if (merged.levels.some(function (m) { return m.id === l.id; })) return;
        merged.levels.push(l);
        added.levels += 1;
      });
      data = normalize(merged);
      save();
      return added;
    },

    resetAll: function () {
      data = blank();
      return save();
    }
  };

  load();
  window.KG = window.KG || {};
  window.KG.store = store;
})();
