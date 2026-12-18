// Shared helpers for the portal and the games: element builder, keyboard
// input, game loop, sound effects and the game stage.
(function () {
  'use strict';

  const KG = window.KG = window.KG || {};

  // Builds an element. Text always goes in as text, never as HTML.
  KG.h = function h(tag, attrs) {
    const el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      const v = attrs[k];
      if (v == null || v === false) return;
      if (k === 'class') el.className = v;
      else if (k === 'tint') el.style.setProperty('--c', v);
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else if (k in el) el[k] = v;
      else el.setAttribute(k, v);
    });
    Array.prototype.slice.call(arguments, 2).forEach(function add(c) {
      if (Array.isArray(c)) c.forEach(add);
      else if (c != null && c !== false) el.append(c.nodeType ? c : String(c));
    });
    return el;
  };
  const h = KG.h;

  // ---------- Keyboard ----------

  let down = {};       // keys held right now
  let hits = {};       // keys pressed since the last game step
  let listening = false;

  function controls() { return KG.store.data.settings.controls; }

  function isGameKey(code) {
    const c = controls();
    return ['p1', 'p2'].some(function (slot) {
      return Object.keys(c[slot]).some(function (a) { return c[slot][a] === code; });
    });
  }

  window.addEventListener('keydown', function (e) {
    if (!listening || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    if (!down[e.code]) hits[e.code] = true;
    down[e.code] = true;
    if (isGameKey(e.code)) e.preventDefault();   // stops arrow keys scrolling the page
  });
  window.addEventListener('keyup', function (e) { down[e.code] = false; });
  window.addEventListener('blur', function () { down = {}; hits = {}; });

  // Playing together (js/net.js): on the host laptop, Player 2 is the other laptop (with either set of
  // keys there), and the host may use either set of keys here.
  function together() { return KG.net && KG.net.role === 'host'; }
  function either(map, slot, action) {
    const c = controls();
    return !!(map[c.p1[action]] || map[c.p2[action]]);
  }

  KG.input = {
    enable: function (on) { listening = on; down = {}; hits = {}; },
    held: function (slot, action) {
      if (together()) return slot === 'p2' ? either(KG.net.remote.down, slot, action) : either(down, slot, action);
      return !!down[controls()[slot][action]];
    },
    hit: function (slot, action) {
      if (together()) return slot === 'p2' ? either(KG.net.remote.hits, slot, action) : either(hits, slot, action);
      return !!hits[controls()[slot][action]];
    },
    // Keys on this laptop only, either set (for one-player games).
    localHeld: function (action) { return either(down, 'p1', action); },
    localHit: function (action) { return either(hits, 'p1', action); },
    keyHit: function (code) { return !!hits[code]; },
    endStep: function () { hits = {}; if (KG.net) KG.net.endStep(); }
  };

  // Runs update at a steady 60 steps a second and draw once per screen frame.
  // Returns a function that stops the loop.
  KG.loop = function (update, draw) {
    const STEP = 1 / 60;
    let last = performance.now(), acc = 0, raf = 0, alive = true;
    function frame(now) {
      if (!alive) return;
      acc += Math.min(0.1, (now - last) / 1000);
      last = now;
      while (acc >= STEP) {
        update(STEP);
        KG.input.endStep();
        acc -= STEP;
      }
      draw();
      if (KG.net) KG.net.frame();
      raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);
    return function () { alive = false; cancelAnimationFrame(raf); };
  };

  // ---------- Sound (made in code, no audio files) ----------

  let audio = null;

  function tone(freq, dur, type, vol, slideTo, delay) {
    const t = audio.currentTime + (delay || 0);
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = type || 'square';
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    gain.gain.setValueAtTime(vol || 0.05, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain).connect(audio.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  const SOUNDS = {
    jump: function () { tone(380, 0.12, 'square', 0.04, 640); },
    die: function () { tone(300, 0.3, 'sawtooth', 0.06, 70); },
    pickup: function () { tone(880, 0.08, 'square', 0.05); tone(1320, 0.12, 'square', 0.05, 0, 0.08); },
    door: function () { tone(180, 0.12, 'triangle', 0.08, 260); },
    crumble: function () { tone(140, 0.2, 'sawtooth', 0.05, 60); },
    swap: function () { tone(520, 0.06, 'triangle', 0.06, 780); },
    win: function () { [523, 659, 784, 1047].forEach(function (f, i) { tone(f, 0.16, 'square', 0.05, 0, i * 0.11); }); },
    lose: function () { [392, 330, 262].forEach(function (f, i) { tone(f, 0.22, 'triangle', 0.07, 0, i * 0.16); }); },
    move: function () { tone(300, 0.03, 'square', 0.025); },
    rotate: function () { tone(520, 0.04, 'square', 0.03); },
    drop: function () { tone(160, 0.08, 'triangle', 0.08, 90); },
    clear: function () { tone(660, 0.1, 'square', 0.05, 990); tone(990, 0.14, 'square', 0.05, 0, 0.09); },
    junk: function () { tone(110, 0.18, 'sawtooth', 0.06, 80); },
    hit: function () { tone(200, 0.09, 'sawtooth', 0.08, 90); },
    guard: function () { tone(420, 0.05, 'triangle', 0.07, 300); },
    swing: function () { tone(500, 0.05, 'triangle', 0.025, 250); },
    special: function () { tone(220, 0.3, 'sawtooth', 0.06, 880); },
    tick: function () { tone(700, 0.07, 'square', 0.04); },
    go: function () { tone(1050, 0.25, 'square', 0.05); },
    shot: function () { tone(900, 0.05, 'square', 0.025, 300); },
    boom: function () { tone(90, 0.45, 'sawtooth', 0.09, 40); },
    heal: function () { tone(600, 0.15, 'triangle', 0.05, 900); },
    open: function () { tone(523, 0.1, 'triangle', 0.06); tone(784, 0.18, 'triangle', 0.06, 0, 0.1); }
  };

  KG.sound = function (name) {
    if (!KG.store.data.settings.sound || !SOUNDS[name]) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume();
      SOUNDS[name]();
    } catch (e) { /* sound is optional */ }
  };

  // ---------- Stage ----------

  // Builds the game area: a title bar, a 960x540 canvas with a menu layer on
  // top of it, and a strip underneath for extra tools.
  KG.stage = function (root, title, onQuit) {
    const canvas = h('canvas', { width: 960, height: 540 });
    const layer = h('div', { class: 'overlay', hidden: true });
    const below = h('div', { class: 'below' });
    const hint = h('span', { class: 'muted grow' });
    root.append(
      h('div', { class: 'stage-bar' },
        h('strong', null, title), hint,
        h('button', { class: 'btn', onclick: onQuit }, 'Back to portal')),
      h('div', { class: 'stage' }, canvas, layer),
      below);
    if (KG.net) {
      KG.net.show([canvas]);
      new MutationObserver(function () { KG.net.overlay(layer); })
        .observe(layer, { childList: true, subtree: true, characterData: true, attributes: true });
    }
    return {
      canvas: canvas,
      ctx: canvas.getContext('2d'),
      below: below,
      hint: hint,
      show: function (node) {
        layer.replaceChildren(node);
        layer.hidden = false;
        const first = layer.querySelector('button.primary:not(:disabled)') || layer.querySelector('button:not(:disabled)');
        if (first) first.focus();
      },
      hide: function () {
        layer.hidden = true;
        layer.replaceChildren();
      },
      get open() { return !layer.hidden; }
    };
  };

  // A menu box for the stage. Up and down keys move between its buttons.
  KG.panel = function (title) {
    const box = h('div', {
      class: 'panel',
      onkeydown: function (e) {
        const step = e.code === 'ArrowDown' || e.code === 'KeyS' ? 1 : e.code === 'ArrowUp' || e.code === 'KeyW' ? -1 : 0;
        if (!step || /^(INPUT|SELECT)$/.test(e.target.tagName)) return;
        const buttons = Array.prototype.slice.call(box.querySelectorAll('button:not(:disabled)'));
        const i = buttons.indexOf(document.activeElement);
        const next = buttons[(i + step + buttons.length) % buttons.length];
        if (next) { next.focus(); e.preventDefault(); }
      }
    }, title && h('h2', null, title), Array.prototype.slice.call(arguments, 1));
    return box;
  };

  KG.fmtTime = function (sec) {
    const m = Math.floor(sec / 60);
    const s = sec - m * 60;
    return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
  };
})();
