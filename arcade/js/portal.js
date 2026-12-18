// Portal screens: home, players, stats, settings and data.
(function () {
  'use strict';

  const store = KG.store;
  const view = document.getElementById('view');
  const nav = document.getElementById('nav');
  const notice = document.getElementById('notice');
  const toastEl = document.getElementById('toast');

  const ROUTES = [
    ['home', 'Home'], ['players', 'Players'], ['stats', 'Stats'], ['settings', 'Settings'], ['data', 'Data']
  ];
  const ACTION_LABELS = { up: 'Up / jump', left: 'Left', down: 'Down', right: 'Right', a1: 'Action 1', a2: 'Action 2' };

  let binding = null;        // { slot, action } while waiting for a key press
  let pendingBackup = null;  // backup file chosen on the Data screen, not yet applied

  const h = KG.h;
  let stopGame = null;      // stops the running game, if any

  let toastTimer;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.hidden = true; }, 2600);
  }

  function avatar(p, big) {
    return h('span', { class: 'avatar' + (big ? ' big' : ''), tint: p.color }, p.avatar);
  }

  function fmtDate(ms) {
    return ms ? new Date(ms).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : 'never';
  }

  function keyLabel(code) {
    const arrows = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };
    if (arrows[code]) return arrows[code];
    if (/^Key[A-Z]$/.test(code)) return code.slice(3);
    if (/^Digit\d$/.test(code)) return code.slice(5);
    if (/^Numpad/.test(code)) return 'Num ' + code.slice(6);
    return code.replace(/(Left|Right)$/, ' $1');
  }

  function route() {
    const name = location.hash.replace('#', '');
    return ROUTES.some(function (r) { return r[0] === name; }) ? name : 'home';
  }

  function render() {
    const current = route();
    if (stopGame) { stopGame(); stopGame = null; }
    if (KG.net && KG.net.role === 'guest') {
      // The other laptop runs the game; this one shows it.
      if (!view.firstChild) { nav.replaceChildren(); view.classList.add('wide'); view.replaceChildren(KG.net.guestView()); }
      return;
    }
    binding = null;
    if (current !== 'data') pendingBackup = null;
    nav.replaceChildren.apply(nav, ROUTES.map(function (r) {
      const on = r[0] === current && location.hash.indexOf('#play/') !== 0;
      return h('a', { href: '#' + r[0], class: on ? 'on' : '' }, r[1]);
    }));
    notice.hidden = store.ok || !!KG.myprep;  // inside MyPrep a fresh start each time is expected
    notice.textContent = store.ok ? '' :
      'This browser is not letting Home Arcade save, so progress will be lost when the page closes.';
    const playing = location.hash.indexOf('#play/') === 0 && play(location.hash.slice(6));
    if (KG.net && !playing) KG.net.show(null);
    view.classList.toggle('wide', !!playing);
    view.replaceChildren(playing || SCREENS[current]());
    window.scrollTo(0, 0);
  }

  // ---------- Playing a game ----------

  function play(id) {
    const g = KG.games.find(function (x) { return x.id === id; }) || null;
    const p1 = store.profile(store.data.session.p1);
    if (!g || !g.start || !p1) return null;
    const root = h('div', { class: 'play' });
    stopGame = g.start(root, {
      p1: p1,
      p2: store.profile(store.data.session.p2),
      exit: function () { location.hash = '#home'; }
    });
    return root;
  }

  // ---------- Player form (used for both adding and editing) ----------

  function playerForm(existing, onDone) {
    const taken = store.data.profiles.length;
    let color = existing ? existing.color : store.COLORS[taken % store.COLORS.length];
    let pic = existing ? existing.avatar : store.AVATARS[taken % store.AVATARS.length];
    const error = h('p', { class: 'error', hidden: true });
    const name = h('input', {
      type: 'text', maxLength: store.MAX_NAME, placeholder: 'Name', value: existing ? existing.name : '',
      autocomplete: 'off'
    });
    const colors = h('div', { class: 'swatches' });
    const pics = h('div', { class: 'swatches' });

    function paint() {
      colors.replaceChildren.apply(colors, store.COLORS.map(function (c) {
        return h('button', {
          type: 'button', class: 'swatch' + (c === color ? ' on' : ''), tint: c, title: 'Colour',
          onclick: function () { color = c; paint(); }
        });
      }));
      pics.replaceChildren.apply(pics, store.AVATARS.map(function (a) {
        return h('button', {
          type: 'button', class: 'swatch pic' + (a === pic ? ' on' : ''), tint: color,
          onclick: function () { pic = a; paint(); }
        }, a);
      }));
    }
    paint();

    return h('form', {
      class: 'player-form',
      onsubmit: function (e) {
        e.preventDefault();
        const res = existing
          ? store.updateProfile(existing.id, { name: name.value, color: color, avatar: pic })
          : store.addProfile(name.value, color, pic);
        if (res.error) { error.textContent = res.error; error.hidden = false; return; }
        onDone(res.profile);
      }
    },
      h('label', null, 'Name', name),
      h('label', null, 'Colour'), colors,
      h('label', null, 'Avatar'), pics,
      error,
      h('div', { class: 'row' },
        h('button', { type: 'submit', class: 'btn primary' }, existing ? 'Save' : 'Add player'),
        existing && h('button', { type: 'button', class: 'btn', onclick: function () { onDone(null); } }, 'Cancel'))
    );
  }

  // ---------- Home ----------

  function slotPicker(slot, label) {
    const s = store.data.session;
    const other = slot === 'p1' ? s.p2 : s.p1;
    const sel = h('select', {
      onchange: function () { store.setSession(slot, sel.value || null); render(); }
    },
      slot === 'p2' && h('option', { value: '' }, 'Nobody (solo)'),
      store.data.profiles.filter(function (p) { return slot === 'p1' || p.id !== other; }).map(function (p) {
        return h('option', { value: p.id, selected: p.id === s[slot] }, p.name);
      })
    );
    const p = store.profile(s[slot]);
    const keys = store.data.settings.controls[slot];
    return h('div', { class: 'slot', tint: p ? p.color : '#4a5170' },
      p ? avatar(p, true) : h('span', { class: 'avatar big empty' }, '?'),
      h('div', null,
        h('div', { class: 'slot-label' }, label),
        sel,
        h('div', { class: 'keys' },
          ['up', 'left', 'down', 'right'].map(function (a) { return h('kbd', null, keyLabel(keys[a])); }),
          h('span', null, '+'),
          h('kbd', null, keyLabel(keys.a1)), h('kbd', null, keyLabel(keys.a2))))
    );
  }

  function scoreboard() {
    const d = store.data;
    const rows = d.profiles.map(function (p) {
      const s = d.stats[p.id] || { points: 0, games: {} };
      let wins = 0;
      Object.keys(s.games).forEach(function (g) { wins += s.games[g].wins; });
      return { p: p, points: s.points, wins: wins };
    }).sort(function (a, b) { return b.points - a.points || b.wins - a.wins; });

    const box = h('section', { class: 'card' }, h('h2', null, 'Rivalry scoreboard'));
    const p1 = store.profile(d.session.p1);
    const p2 = store.profile(d.session.p2);
    if (p1 && p2) {
      const score = store.headToHead(p1.id, p2.id);
      box.append(h('div', { class: 'h2h' },
        h('span', { class: 'h2h-side' }, avatar(p1), p1.name),
        h('span', { class: 'h2h-score' }, score[0] + ' – ' + score[1]),
        h('span', { class: 'h2h-side right' }, p2.name, avatar(p2))));
    }
    if (!d.recent.length) {
      box.append(h('p', { class: 'muted' }, 'No games played yet. Points from every game will add up here.'));
    }
    box.append(h('ol', { class: 'board' }, rows.map(function (r, i) {
      return h('li', null,
        h('span', { class: 'rank' }, i + 1),
        avatar(r.p), h('span', { class: 'grow' }, r.p.name),
        h('span', { class: 'muted' }, r.wins + (r.wins === 1 ? ' win' : ' wins')),
        h('strong', null, r.points + ' pts'));
    })));
    return box;
  }

  function home() {
    if (!store.data.profiles.length) {
      return h('div', { class: 'narrow' },
        h('section', { class: 'card' },
          h('h1', null, 'Welcome to Home Arcade'),
          h('p', { class: 'muted' }, 'Make a player to get started. Everything is saved on this laptop only.'),
          playerForm(null, function () { render(); })));
    }
    return h('div', null,
      h('section', { class: 'card' },
        h('h2', null, 'Who’s playing?'),
        h('div', { class: 'slots' }, slotPicker('p1', 'Player 1'), slotPicker('p2', 'Player 2'))),
      h('div', { class: 'tiles' }, KG.games.map(function (g) {
        return h('article', { class: 'tile' + (g.start ? '' : ' soon') },
          h('div', { class: 'tile-icon' }, g.icon),
          h('h3', null, g.title),
          h('div', { class: 'tile-kind' }, g.kind + ' · ' + g.players),
          h('p', null, g.blurb),
          h('button', {
            class: 'btn primary', disabled: !g.start || !store.data.session.p1,
            onclick: function () { location.hash = '#play/' + g.id; }
          }, g.start ? 'Play' : 'Coming soon'));
      })),
      scoreboard());
  }

  // ---------- Players ----------

  function players() {
    const d = store.data;
    const wrap = h('div', null, h('h1', null, 'Players'));
    const list = h('div', { class: 'grid' });

    d.profiles.forEach(function (p) {
      const card = h('section', { class: 'card player', tint: p.color });
      function show() {
        card.replaceChildren(
          h('div', { class: 'row' }, avatar(p, true),
            h('div', { class: 'grow' },
              h('h3', null, p.name),
              h('div', { class: 'muted' }, (d.stats[p.id] ? d.stats[p.id].points : 0) + ' points'))),
          h('div', { class: 'row' },
            h('button', { class: 'btn', onclick: edit }, 'Edit'),
            h('button', {
              class: 'btn danger',
              onclick: function () {
                if (!confirm('Delete ' + p.name + '? Their scores and progress will be removed from this laptop.')) return;
                store.deleteProfile(p.id);
                toast(p.name + ' was deleted.');
                render();
              }
            }, 'Delete')));
      }
      function edit() {
        card.replaceChildren(playerForm(p, function (saved) {
          if (saved) { toast('Saved.'); render(); } else show();
        }));
      }
      show();
      list.append(card);
    });
    wrap.append(list);

    if (d.profiles.length < store.MAX_PROFILES) {
      wrap.append(h('section', { class: 'card narrow-card' },
        h('h2', null, 'Add a player'),
        playerForm(null, function (p) { toast(p.name + ' joined.'); render(); })));
    } else {
      wrap.append(h('p', { class: 'muted' }, 'There is room for ' + store.MAX_PROFILES + ' players.'));
    }
    return wrap;
  }

  // ---------- Stats ----------

  function stats() {
    const d = store.data;
    const wrap = h('div', null, h('h1', null, 'Stats'));
    if (!d.profiles.length) {
      wrap.append(h('p', { class: 'muted' }, 'Add a player on the Players screen first.'));
      return wrap;
    }
    wrap.append(h('div', { class: 'grid' }, d.profiles.map(function (p) {
      const s = d.stats[p.id] || { points: 0, games: {} };
      return h('section', { class: 'card player', tint: p.color },
        h('div', { class: 'row' }, avatar(p, true),
          h('div', { class: 'grow' }, h('h3', null, p.name), h('div', { class: 'muted' }, s.points + ' points'))),
        h('table', null,
          h('thead', null, h('tr', null,
            h('th', null, 'Game'), h('th', null, 'Played'), h('th', null, 'Wins'), h('th', null, 'Losses'))),
          h('tbody', null, KG.games.map(function (g) {
            const gs = s.games[g.id] || { played: 0, wins: 0, losses: 0 };
            return h('tr', null,
              h('td', null, g.title), h('td', null, gs.played), h('td', null, gs.wins), h('td', null, gs.losses));
          }))));
    })));

    const recent = h('section', { class: 'card' }, h('h2', null, 'Recent results'));
    if (!d.recent.length) recent.append(h('p', { class: 'muted' }, 'Nothing yet.'));
    else {
      recent.append(h('ul', { class: 'recent' }, d.recent.slice(0, 15).map(function (r) {
        const g = KG.game(r.game);
        const names = r.players.map(function (id) { return store.profile(id).name; }).join(' vs ');
        const win = r.winner ? store.profile(r.winner).name + ' won' : r.note;
        return h('li', null,
          h('span', { class: 'grow' }, (g ? g.title : r.game) + ': ' + names + (win ? ' — ' + win : '')),
          h('span', { class: 'muted' }, fmtDate(r.at)));
      })));
    }
    wrap.append(recent);
    return wrap;
  }

  // ---------- Settings ----------

  function settings() {
    const c = store.data.settings.controls;
    function column(slot, label) {
      return h('div', { class: 'controls-col' },
        h('h3', null, label),
        store.ACTIONS.map(function (a) {
          const waiting = binding && binding.slot === slot && binding.action === a;
          return h('div', { class: 'control-row' },
            h('span', { class: 'grow' }, ACTION_LABELS[a]),
            h('button', {
              class: 'btn key' + (waiting ? ' waiting' : ''),
              onclick: function () {
                binding = waiting ? null : { slot: slot, action: a };
                view.replaceChildren(settings());
              }
            }, waiting ? 'Press a key…' : keyLabel(c[slot][a])));
        }));
    }
    const sound = h('input', {
      type: 'checkbox', checked: store.data.settings.sound,
      onchange: function () { store.setSound(sound.checked); }
    });
    return h('div', null,
      h('h1', null, 'Settings'),
      h('section', { class: 'card' },
        h('h2', null, 'Keyboard controls'),
        h('p', { class: 'muted' }, 'Click a key to change it, then press the new key. Esc cancels. ' +
          'If the new key is already used, the two actions trade keys.'),
        h('div', { class: 'controls' }, column('p1', 'Player 1'), column('p2', 'Player 2')),
        h('button', {
          class: 'btn',
          onclick: function () { store.resetControls(); binding = null; view.replaceChildren(settings()); toast('Controls reset.'); }
        }, 'Reset to default keys')),
      h('section', { class: 'card' },
        h('h2', null, 'Sound'),
        h('label', { class: 'check' }, sound, 'Play game sounds')));
  }

  document.addEventListener('keydown', function (e) {
    if (!binding) return;
    e.preventDefault();
    if (e.code !== 'Escape' && e.code) store.setControl(binding.slot, binding.action, e.code);
    binding = null;
    view.replaceChildren(settings());
  });

  // ---------- Data ----------

  function download(filename, text) {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const a = h('a', { href: url, download: filename });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function dataScreen() {
    const d = store.data;
    const day = new Date();
    const stamp = day.getFullYear() + '-' + String(day.getMonth() + 1).padStart(2, '0') + '-' +
      String(day.getDate()).padStart(2, '0');

    const importBox = h('div', null);
    function paintImport(message) {
      const file = h('input', {
        type: 'file', accept: '.json,application/json',
        onchange: function () {
          const f = file.files[0];
          if (!f) return;
          const reader = new FileReader();
          reader.onload = function () {
            const res = store.parseBackup(String(reader.result));
            pendingBackup = res.error ? null : res;
            paintImport(res.error);
          };
          reader.onerror = function () { pendingBackup = null; paintImport('That file could not be read.'); };
          reader.readAsText(f);
        }
      });
      importBox.replaceChildren(file);
      if (message) importBox.append(h('p', { class: 'error' }, message));
      if (!pendingBackup) return;
      const b = pendingBackup.backup;
      const names = b.profiles.map(function (p) { return p.name; }).join(', ') || 'no players';
      importBox.append(
        h('p', null, 'This backup has ' + b.profiles.length + (b.profiles.length === 1 ? ' player (' : ' players (') +
          names + ') and ' + b.levels.length + ' custom ' + (b.levels.length === 1 ? 'level' : 'levels') +
          (pendingBackup.exportedAt ? ', saved ' + fmtDate(Date.parse(pendingBackup.exportedAt)) : '') + '.'),
        h('div', { class: 'row' },
          h('button', {
            class: 'btn primary',
            onclick: function () {
              const added = store.importMerge(b);
              pendingBackup = null;
              toast('Added ' + added.profiles + ' player(s) and ' + added.levels + ' level(s).' +
                (added.skipped ? ' Skipped ' + added.skipped + ' already here.' : ''));
              render();
            }
          }, 'Merge'),
          h('button', {
            class: 'btn danger',
            onclick: function () {
              if (!confirm('Replace everything on this laptop with this backup? Current players and scores will be removed.')) return;
              store.importReplace(b);
              pendingBackup = null;
              toast('Backup restored.');
              render();
            }
          }, 'Replace everything')),
        h('p', { class: 'muted' }, 'Merge adds players and levels that are not here yet and leaves current players ' +
          'untouched. Replace swaps everything for the backup.'));
    }
    paintImport();

    return h('div', null,
      h('h1', null, 'Data'),
      h('p', { class: 'muted' }, 'Players, scores, progress and custom levels are saved in this browser on this laptop. ' +
        'Clearing the browser’s site data or using a different browser starts from empty, so save a backup now and then.'),
      h('section', { class: 'card' },
        h('h2', null, 'Save a backup'),
        h('p', null, d.profiles.length + (d.profiles.length === 1 ? ' player, ' : ' players, ') +
          d.levels.length + ' custom ' + (d.levels.length === 1 ? 'level' : 'levels') +
          '. Last backup: ' + fmtDate(d.meta.lastExportAt) + '.'),
        h('button', {
          class: 'btn primary',
          onclick: function () {
            download('kids-games-backup-' + stamp + '.json', store.exportText());
            toast('Backup saved to your downloads.');
            render();
          }
        }, 'Export backup file')),
      h('section', { class: 'card' },
        h('h2', null, 'Load a backup'),
        importBox),
      h('section', { class: 'card' },
        h('h2', null, 'Start over'),
        h('p', { class: 'muted' }, 'Removes every player, score and custom level from this laptop.'),
        h('button', {
          class: 'btn danger',
          onclick: function () {
            if (!confirm('Erase all Home Arcade data on this laptop? This cannot be undone.')) return;
            store.resetAll();
            toast('Everything was erased.');
            location.hash = '#home';
            render();
          }
        }, 'Erase everything')));
  }

  const SCREENS = { home: home, players: players, stats: stats, settings: settings, data: dataScreen };

  window.addEventListener('hashchange', render);
  render();
})();
