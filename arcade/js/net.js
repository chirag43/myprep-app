// Playing together, each on their own laptop. MyPrep opens the arcade as
//   index.html?allow=<game>&player=<my name>&net=host|guest&mate=<the other player's name>
// The page around the arcade passes a short hello between the two laptops (postMessage, then the
// family's live channel). After that the laptops talk directly to each other (WebRTC): the host runs
// the game and sends the guest a live picture of it; the guest sends back its keys and mouse.
// Nothing here is saved, and nothing but that hello goes through a server.
(function () {
  'use strict';

  const KG = window.KG = window.KG || {};
  const q = new URLSearchParams(location.search);
  const role = q.get('net');
  if (role !== 'host' && role !== 'guest') { KG.net = null; return; }

  const W = 960, H = 540;
  const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }, { urls: 'stun:stun.cloudflare.com:3478' }];
  const CODE_RE = /^[A-Za-z0-9]{1,24}$/;
  const mate = (q.get('mate') || 'Player 2').trim().slice(0, 16) || 'Player 2';

  let pc = null, dc = null, pendingIce = [], lastState = '';
  // For the message on screen when the laptops can't reach each other: which kinds of address each side found.
  let mineTypes = {}, theirTypes = {}, tries = 0, early = [];
  const kinds = function (o) { return Object.keys(o).sort().join('+') || 'none'; };
  const net = KG.net = {
    role: role,
    mate: mate,
    connected: false,
    // What the guest is doing right now (host only). Codes are KeyboardEvent.code, or Mouse0/Mouse1/Mouse2.
    remote: { down: {}, hits: {}, mouse: { x: W / 2, y: H / 2, at: 0 }, wheel: 0 },
    ownSounds: false,
    show: function () {}, frame: function () {}, overlay: function () {}, endStep: function () {}, soundTo: function () {}
  };

  // ---------- Talking to the MyPrep page ----------

  function toApp(msg) { window.parent.postMessage(Object.assign({ kgnet: 1, from: 'arcade' }, msg), '*'); }
  function signal(data) { toApp({ type: 'signal', data: data }); }
  toApp({ type: 'hello' });   // the page holds messages for this frame until it says hello
  window.addEventListener('message', function (e) {
    if (e.source !== window.parent || !e.data || e.data.kgnet !== 1 || e.data.from === 'arcade') return;
    if (e.data.type === 'signal' && e.data.data) onSignal(e.data.data);
  });

  function sendData(msg) {
    if (dc && dc.readyState === 'open') { try { dc.send(JSON.stringify(msg)); } catch (err) { /* closing */ } }
  }

  function setConnected(on) {
    if (on === net.connected) return;
    net.connected = on;
    if (!on) release();
    toApp({ type: on ? 'joined' : 'ended' });
    if (net.onstatus) net.onstatus(on);
    if (!on) say('lost');
  }

  function release() {
    net.remote.down = {}; net.remote.hits = {}; net.remote.wheel = 0;
  }

  function closePeer() {
    if (dc) { try { dc.close(); } catch (e) { /* already closed */ } }
    if (pc) { try { pc.close(); } catch (e) { /* already closed */ } }
    dc = pc = null;
    pendingIce = [];
    lastState = '';
  }

  // Where the connection is, for the guest's status line (and the host's page, if it fails).
  function say(stage) {
    if (net.onstage) net.onstage(stage);
    if (stage === 'failed') toApp({ type: 'failed', hint: hint(), info: 'mine ' + kinds(mineTypes) + ', theirs ' + kinds(theirTypes) });
  }
  // A laptop's own address on the Wi-Fi is a "host" address; Chrome usually hides it behind a made-up name
  // ending in .local ("hidden"), which the other laptop has to look up on the Wi-Fi. Some Wi-Fi networks block that lookup.
  const typeOf = function (cand) {
    const m = / typ ([a-z]+)/.exec(cand || '');
    if (!m) return 'other';
    if (m[1] === 'host' && /\S+\.local /.test(cand)) return 'hidden';
    return m[1];
  };
  // What to try, from the addresses each side found. Everything here works without any outside server.
  function hint() {
    const all = Object.assign({}, mineTypes, theirTypes);
    if (all.hidden) return 'Chrome is hiding the laptops\' addresses from each other. On BOTH laptops: open chrome://flags, ' +
      'search for "Anonymize local IPs exposed by WebRTC", set it to Disabled, and relaunch Chrome.';
    if (mineTypes.host && theirTypes.host) return 'The Wi-Fi is keeping the laptops apart. Use the main Wi-Fi (not a guest network), ' +
      'or turn off "client isolation" / "AP isolation" in the router, or put both laptops on one phone hotspot.';
    return 'Are both laptops on the same Wi-Fi?';
  }

  function newPeer() {
    closePeer();
    pc = new RTCPeerConnection({ iceServers: ICE });
    const me = pc;
    me.onicecandidate = function (e) {
      if (me !== pc || !e.candidate) return;
      mineTypes[typeOf(e.candidate.candidate)] = 1;
      signal({ kind: 'ice', id: offerId, c: e.candidate.toJSON() });
    };
    me.onconnectionstatechange = function () {
      if (me !== pc) return;
      const s = me.connectionState;
      if (s === lastState) return;
      lastState = s;
      if (s === 'connected') { tries = 0; setConnected(true); say('connected'); }
      else if (s === 'connecting') say('checking');
      else if (s === 'failed') { setConnected(false); say('failed'); }
      else if (s === 'closed' || s === 'disconnected') setConnected(false);
    };
    return me;
  }

  function wire(channel) {
    dc = channel;
    dc.onmessage = function (e) {
      let m = null;
      try { m = JSON.parse(e.data); } catch (err) { return; }
      if (!m || typeof m !== 'object') return;
      if (role === 'host') fromGuest(m); else fromHost(m);
    };
    dc.onopen = function () { if (role === 'host') { sendOverlay(); } };
    dc.onclose = function () { setConnected(false); };
  }

  function addIce(c) {
    if (!c || typeof c !== 'object') return;
    // Keep addresses that come before the other side's description.
    if (!pc || !pc.remoteDescription) { if (pendingIce.length < 60) pendingIce.push(c); return; }
    theirTypes[typeOf(c.candidate)] = 1;
    pc.addIceCandidate(c).catch(function () { /* a stale candidate */ });
  }
  function flushIce() { const list = pendingIce; pendingIce = []; list.forEach(addIce); }

  function onSignal(d) {
    if (typeof d !== 'object') return;
    if (role === 'host') {
      // The guest repeats its hello until connected; give each offer time to work
      // (longer while the laptops are still trying addresses, a fresh start once that has failed).
      if (d.kind === 'ready') {
        const since = performance.now() - offeredAt, st = pc ? pc.connectionState : 'new';
        if (!net.connected && (since > 20000 || (since > 8000 && st !== 'connecting') || (since > 2000 && st === 'failed'))) offer();
      } else if (d.id !== offerId) {
        // An answer or address from an older try: ignore it.
      } else if (d.kind === 'answer' && pc && d.sdp && !pc.remoteDescription) pc.setRemoteDescription(d.sdp).then(flushIce).catch(function () { /* try again on the next hello */ });
      else if (d.kind === 'ice' && d.c) addIce(d.c);
    } else {
      if (d.kind === 'offer' && d.sdp && typeof d.id === 'string') { offerId = d.id; answer(d.sdp); }
      else if (d.kind === 'ice' && d.c && d.id === offerId) addIce(d.c);
      else if (d.kind === 'ice' && d.c && typeof d.id === 'string' && early.length < 60) early.push({ id: d.id, c: d.c });   // came before its offer
    }
  }

  // ---------- Host: run the game, send its picture ----------

  const out = document.createElement('canvas');
  out.width = W; out.height = H;
  const octx = out.getContext('2d');
  let stream = null, source = null, lastPaint = 0, offeredAt = -1e9, offerId = '';

  function offer() {
    offeredAt = performance.now();
    tries++;
    const p = newPeer();
    offerId = Math.random().toString(36).slice(2, 10);
    mineTypes = {}; theirTypes = {};
    const id = offerId;
    if (tries === 3) say('failed');   // the host's page says it once
    wire(p.createDataChannel('play'));
    stream = stream || out.captureStream(30);
    stream.getVideoTracks().forEach(function (t) {
      t.contentHint = 'motion';
      const sender = p.addTrack(t, stream);
      p.addEventListener('connectionstatechange', function () {
        if (p.connectionState !== 'connected' || !sender.getParameters) return;
        const prm = sender.getParameters();
        if (!prm.encodings || !prm.encodings.length) return;
        prm.encodings[0].maxBitrate = 6000000;
        sender.setParameters(prm).catch(function () { /* the default is fine too */ });
      });
    });
    p.createOffer().then(function (o) { return p.setLocalDescription(o); })
      .then(function () { if (id === offerId) signal({ kind: 'offer', id: id, sdp: { type: p.localDescription.type, sdp: p.localDescription.sdp } }); })
      .catch(function () { /* the guest says hello again */ });
  }

  function waitingScreen() {
    octx.fillStyle = '#14162a';
    octx.fillRect(0, 0, W, H);
    octx.fillStyle = '#fff';
    octx.textAlign = 'center';
    octx.textBaseline = 'middle';
    octx.font = '700 30px system-ui, sans-serif';
    octx.fillText('Waiting for ' + (q.get('player') || 'the host') + ' to start a game…', W / 2, H / 2);
  }

  function paint() {
    lastPaint = performance.now();
    if (typeof source === 'function') { source(octx); return; }
    if (!source) { waitingScreen(); return; }
    octx.fillStyle = '#000';
    octx.fillRect(0, 0, W, H);
    source.forEach(function (c) { if (c.width && c.height) octx.drawImage(c, 0, 0, W, H); });
  }

  function fromGuest(m) {
    const r = net.remote;
    if (m.t === 'k' && typeof m.c === 'string' && CODE_RE.test(m.c)) {
      if (m.d) { if (!r.down[m.c]) r.hits[m.c] = true; r.down[m.c] = true; } else r.down[m.c] = false;
    } else if (m.t === 'm' && Number.isFinite(m.x) && Number.isFinite(m.y)) {
      r.mouse.x = Math.max(0, Math.min(W, m.x));
      r.mouse.y = Math.max(0, Math.min(H, m.y));
      r.mouse.at = performance.now();
    } else if (m.t === 'w' && Number.isFinite(m.d)) {
      r.wheel += m.d > 0 ? 1 : -1;
    } else if (m.t === 'up') release();
  }

  let overlayNode = null, overlayTimer = 0;
  function sendOverlay() {
    overlayTimer = 0;
    const text = overlayNode && !overlayNode.hidden ? (overlayNode.innerText || '').trim().slice(0, 1500) : '';
    sendData({ t: 'ov', s: text || null });
  }

  if (role === 'host') {
    // What to show the guest: a list of canvases drawn on top of each other (KG.stage sets its canvas;
    // Turbo Karts adds its 3D canvas under it), a function that draws the guest's own view, or null.
    net.show = function (src) { source = src || null; if (!source) paint(); };
    // Called by KG.loop after each frame is drawn (a 3D canvas can only be copied right then).
    net.frame = function () {
      if (!net.connected || performance.now() - lastPaint < 30) return;
      paint();
    };
    setInterval(function () { if (net.connected && performance.now() - lastPaint > 500 && !source) paint(); }, 500);
    // The menus are HTML on top of the canvas; the guest gets their text.
    net.overlay = function (node) {
      overlayNode = node;
      if (!overlayTimer) overlayTimer = setTimeout(sendOverlay, 80);
    };
    net.endStep = function () { net.remote.hits = {}; };
    waitingScreen();
  }

  // Sounds play on both laptops.
  if (typeof KG.sound === 'function') {
    const play = KG.sound;
    KG.sound = function (name) {
      play(name);
      // Storm Drop and Gas Rush pick the guest's sounds themselves (net.soundTo).
      if (role === 'host' && typeof name === 'string' && !net.ownSounds) sendData({ t: 'snd', n: name });
    };
    net.playSound = play;
    net.soundTo = function (name) { if (role === 'host' && typeof name === 'string') sendData({ t: 'snd', n: name }); };
  }

  // ---------- Guest: show the picture, send keys and mouse ----------

  let video = null, ovBox = null, ovText = null, status = null;

  function answer(sdp) {
    tries++;
    say('offer');   // (with what the last try found)
    const p = newPeer();
    mineTypes = {}; theirTypes = {};
    pendingIce = early.filter(function (e) { return e.id === offerId; }).map(function (e) { return e.c; });
    early = [];
    const id = offerId;
    p.ondatachannel = function (e) { wire(e.channel); };
    p.ontrack = function (e) { if (video) { video.srcObject = e.streams[0] || new MediaStream([e.track]); video.play().catch(function () {}); } };
    p.setRemoteDescription(sdp)
      .then(function () { flushIce(); return p.createAnswer(); })
      .then(function (a) { return p.setLocalDescription(a); })
      .then(function () { if (p === pc) signal({ kind: 'answer', id: id, sdp: { type: p.localDescription.type, sdp: p.localDescription.sdp } }); })
      .catch(function () { /* the host offers again */ });
  }

  function fromHost(m) {
    if (m.t === 'snd' && typeof m.n === 'string' && net.playSound) net.playSound(m.n);
    else if (m.t === 'ov' && ovBox) {
      ovBox.hidden = !m.s;
      ovText.textContent = typeof m.s === 'string' ? m.s : '';
    }
  }

  if (role === 'guest') {
    const held = {};
    let lastMove = 0;
    const key = function (code, isDown) {
      if (!CODE_RE.test(code)) return;
      if (isDown) { if (held[code]) return; held[code] = true; } else { if (!held[code]) return; delete held[code]; }
      sendData({ t: 'k', c: code, d: isDown ? 1 : 0 });
    };
    const releaseAll = function () { Object.keys(held).forEach(function (c) { key(c, false); }); sendData({ t: 'up' }); };
    const toStage = function (e) {
      const box = video.getBoundingClientRect();
      return { x: (e.clientX - box.left) / box.width * W, y: (e.clientY - box.top) / box.height * H };
    };

    net.guestView = function () {
      const h = KG.h;
      video = h('video', { autoplay: true, muted: true, playsInline: true, class: 'net-video', tabIndex: 0 });
      ovText = h('div', { class: 'net-ov-text' });
      ovBox = h('div', { class: 'overlay net-ov', hidden: true }, h('div', { class: 'panel' }, ovText));
      status = h('span', { class: 'muted grow' }, 'Connecting to ' + mate + '…');
      net.onstatus = function (on) {
        status.textContent = on ? 'Playing with ' + mate + '. ' + mate + ' starts the games and picks the settings.' : 'Lost the connection to ' + mate + '. Trying again…';
        if (!on) { ovBox.hidden = true; }
      };
      // Each step of connecting, so a stuck connection says where it is stuck.
      const started = performance.now();
      net.onstage = function (stage) {
        if (net.connected && stage !== 'lost') return;
        if (stage === 'waiting') {
          status.textContent = performance.now() - started > 12000
            ? 'Still waiting for ' + mate + '\'s laptop to answer. Is ' + mate + '\'s game still open?'
            : 'Connecting to ' + mate + '… (waiting for ' + mate + '\'s laptop)';
        } else if ((stage === 'offer' || stage === 'checking') && tries < 3) {
          status.textContent = 'Found ' + mate + '\'s laptop. Connecting…' + (tries > 1 ? ' (try ' + tries + ')' : '');
        } else if (stage === 'failed' || stage === 'offer' || stage === 'checking') {
          status.textContent = 'Can\'t reach ' + mate + '\'s laptop. ' + hint() + ' Trying again… ' +
            '[mine: ' + kinds(mineTypes) + ', theirs: ' + kinds(theirTypes) + ']';
        }
      };
      video.addEventListener('mousemove', function (e) {
        const now = performance.now();
        if (now - lastMove < 16) return;
        lastMove = now;
        const p = toStage(e);
        sendData({ t: 'm', x: Math.round(p.x), y: Math.round(p.y) });
      });
      video.addEventListener('mousedown', function (e) {
        e.preventDefault();
        video.focus();
        const p = toStage(e);
        sendData({ t: 'm', x: Math.round(p.x), y: Math.round(p.y) });
        key('Mouse' + e.button, true);
      });
      window.addEventListener('mouseup', function (e) { key('Mouse' + e.button, false); });
      video.addEventListener('contextmenu', function (e) { e.preventDefault(); });
      video.addEventListener('wheel', function (e) { e.preventDefault(); if (e.deltaY) sendData({ t: 'w', d: e.deltaY > 0 ? 1 : -1 }); }, { passive: false });
      return h('div', { class: 'play' },
        h('div', { class: 'stage-bar' }, h('strong', null, 'Playing together'), status),
        h('div', { class: 'stage' }, video, ovBox),
        h('p', { class: 'muted' }, 'Move with W A S D or the arrow keys. Actions: F and G (or K and L). ' +
          'In Storm Drop and Gas Rush, aim with the mouse and click to fire; E picks things up. In Grid Smash, drag shapes with the mouse. In Spin Tanks, your button is F, K, Space or a click.'));
    };

    window.addEventListener('keydown', function (e) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      e.preventDefault();
      key(e.code, true);
    }, true);
    window.addEventListener('keyup', function (e) { key(e.code, false); }, true);
    window.addEventListener('blur', releaseAll);

    // Say hello until the host answers (the host's page may still be loading).
    const hello = function () {
      if (net.connected) return;
      signal({ kind: 'ready' });
      if (!offerId && net.onstage) net.onstage('waiting');
    };
    hello();
    setInterval(hello, 2500);
  }
})();
