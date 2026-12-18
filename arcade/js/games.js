// The list of games shown on the home screen. A game becomes playable once
// its own script sets `start` on its entry here.
(function () {
  'use strict';

  window.KG = window.KG || {};
  window.KG.games = [
    {
      id: 'course',
      title: 'Twin Trek',
      kind: 'Co-op obstacle course',
      blurb: 'Run, jump and work together to reach the exit. Build your own levels too.',
      players: '1–2 players',
      icon: '🏃',
      start: null
    },
    {
      id: 'fighter',
      title: 'Ring Rivals',
      kind: '2D fighter',
      blurb: 'Punch, kick, block and charge your special. Best of three rounds.',
      players: '1–2 players',
      icon: '🥊',
      start: null
    },
    {
      id: 'blocks',
      title: 'Block Clash',
      kind: 'Puzzle battle',
      blurb: 'Clear lines to bury your rival in junk rows, or chase a solo high score.',
      players: '1–2 players',
      icon: '🧩',
      start: null
    },
    {
      id: 'royale',
      title: 'Storm Drop',
      kind: 'Battle royale',
      blurb: 'Jump from the bus, loot chests for weapons and bombs, and outlast the bots, or rack up eliminations in respawn mode.',
      players: '1 player vs bots',
      icon: '🪂',
      start: null
    },
    {
      id: 'gasrush',
      title: 'Gas Rush',
      kind: 'Loot and shoot',
      blurb: 'Parachute onto a big map full of houses, loot rare weapons and beat the gas. Solo or capture the flag.',
      players: '1 player vs bots',
      icon: '☣️',
      start: null
    },
    {
      id: 'karts',
      title: 'Turbo Karts',
      kind: '3D karts',
      blurb: 'Kart battles with 12 weapons in 5 arenas, or obstacle races on 10 tracks. 1 or 2 players, split screen.',
      players: '1–2 players',
      icon: '🏎️',
      start: null
    },
    {
      id: 'grid',
      title: 'Grid Smash',
      kind: 'Block puzzle',
      blurb: 'Drag three shapes onto an 8x8 board. Fill a row or column to smash it, and clear the whole board for a big bonus.',
      players: '1–2 players',
      icon: '🟪',
      start: null
    },
    {
      id: 'tanks',
      title: 'Spin Tanks',
      kind: 'One-button tanks',
      blurb: 'Your tank never stops spinning: tap to fire, hold to drive. Battle bots in 5 arenas or race through 10 obstacle courses.',
      players: '1–2 players',
      icon: '💥',
      start: null
    }
  ];

  // In MyPrep the page is opened as index.html?allow=karts,blocks: only the games a parent turned on are shown.
  try {
    const allow = new URLSearchParams(location.search).get('allow');
    window.KG.allGames = window.KG.games;
    if (allow !== null) {
      const ok = allow.split(',');
      window.KG.games = window.KG.games.filter(function (g) { return ok.indexOf(g.id) !== -1; });
    }
    // MyPrep can't let the arcade keep saves yet, so it passes the kid's first name and a player is made for them.
    const player = new URLSearchParams(location.search).get('player');
    if (allow !== null) window.KG.myprep = true;
    if (player && window.KG.store && !window.KG.store.data.profiles.length) window.KG.store.addProfile(player);
    // Playing together: the host laptop makes the other laptop's player Player 2.
    const net = new URLSearchParams(location.search).get('net'), mate = new URLSearchParams(location.search).get('mate');
    if (allow !== null && net === 'host' && mate && window.KG.store && window.KG.store.data.profiles.length === 1) { const r = window.KG.store.addProfile(mate.slice(0, 16)); if (r.error) window.KG.store.addProfile(mate.slice(0, 13) + ' 2'); }
  } catch (e) { /* plain copy of the arcade: show everything */ }

  // Every game registers itself here (so this looks at all of them); portal.js only starts allowed ones.
  window.KG.game = function (id) {
    return (window.KG.allGames || window.KG.games).find(function (g) { return g.id === id; }) || null;
  };
})();
