/* NÉON CLASH — NC.Net: WebRTC peer-to-peer with manual copy/paste signaling.
 * No signaling server: the offer/answer SDP blobs are base64'd into textareas
 * and the two players exchange them by hand. Best-effort / experimental.
 * HOST authoritative: sends state snapshots; GUEST sends inputs back. */
(function () {
  'use strict';
  const NC = (window.NC = window.NC || {});

  const ICE = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };

  let pc = null;          // RTCPeerConnection
  let channel = null;     // RTCDataChannel('game')
  let host = false;       // are we the host?
  let open = false;       // is the channel OPEN?
  let remoteInput = null; // HOST: latest input snapshot from guest
  let latestState = null; // GUEST: latest snapshot from host

  const available = typeof window.RTCPeerConnection !== 'undefined';

  function status(text, cls) {
    if (NC.UI && typeof NC.UI.setNetStatus === 'function') {
      try { NC.UI.setNetStatus(text, cls); } catch (e) { /* ignore */ }
    }
  }

  /* ---------------- unicode-safe base64 ---------------- */
  function enc(obj) {
    try { return btoa(unescape(encodeURIComponent(JSON.stringify(obj)))); }
    catch (e) { return ''; }
  }
  function dec(s) {
    try { return JSON.parse(decodeURIComponent(escape(atob((s || '').trim())))); }
    catch (e) { return null; }
  }

  function setText(id, value) {
    const el = document.getElementById(id);
    if (el) { el.value = value; try { el.select && el.select(); } catch (e) { /* ignore */ } }
  }

  /* Wait until ICE gathering has completed (or a null candidate is seen),
   * so the SDP we copy out already contains all candidates (no trickle). */
  function waitIce(conn) {
    return new Promise(function (resolve) {
      if (!conn) { resolve(); return; }
      if (conn.iceGatheringState === 'complete') { resolve(); return; }
      let done = false;
      const finish = function () {
        if (done) return;
        done = true;
        try { conn.removeEventListener('icegatheringstatechange', onChange); } catch (e) { /* ignore */ }
        try { conn.removeEventListener('icecandidate', onCand); } catch (e) { /* ignore */ }
        resolve();
      };
      function onChange() { if (conn.iceGatheringState === 'complete') finish(); }
      function onCand(ev) { if (!ev.candidate) finish(); }
      try { conn.addEventListener('icegatheringstatechange', onChange); } catch (e) { /* ignore */ }
      try { conn.addEventListener('icecandidate', onCand); } catch (e) { /* ignore */ }
      setTimeout(finish, 4000); // safety: never hang forever
    });
  }

  function wireChannel(ch) {
    if (!ch) return;
    channel = ch;
    ch.onopen = function () {
      open = true;
      status('Connecté !', 'ok');
      if (typeof NC.Net.onReady === 'function') {
        try { NC.Net.onReady(host); } catch (e) { /* ignore */ }
      }
    };
    ch.onclose = function () {
      open = false;
      if (typeof NC.Net.onClose === 'function') {
        try { NC.Net.onClose(); } catch (e) { /* ignore */ }
      }
    };
    ch.onerror = function () { /* swallow; degrade gracefully */ };
    ch.onmessage = function (ev) {
      let msg;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (!msg) return;
      if (msg.t === 'input') {
        remoteInput = msg.d || null;
      } else if (msg.t === 'state') {
        latestState = msg.d || null;
      } else if (msg.t === 'start') {
        if (typeof NC.Net.onStartMatch === 'function') {
          try { NC.Net.onStartMatch(msg.d); } catch (e) { /* ignore */ }
        }
      }
    };
  }

  function wireConnection(conn) {
    conn.onconnectionstatechange = function () {
      const st = conn.connectionState;
      if (st === 'failed' || st === 'disconnected' || st === 'closed') {
        if (open) {
          open = false;
          if (typeof NC.Net.onClose === 'function') {
            try { NC.Net.onClose(); } catch (e) { /* ignore */ }
          }
        }
        if (st === 'failed') status('Échec de la connexion', 'err');
      }
    };
  }

  function send(obj) {
    if (!open || !channel || channel.readyState !== 'open') return false;
    try { channel.send(JSON.stringify(obj)); return true; }
    catch (e) { return false; }
  }

  function reset() {
    open = false;
    remoteInput = null;
    latestState = null;
    try { if (channel) channel.close(); } catch (e) { /* ignore */ }
    try { if (pc) pc.close(); } catch (e) { /* ignore */ }
    channel = null;
    pc = null;
  }

  /* ---------------- public API ---------------- */
  NC.Net = {
    onReady: null,
    onStartMatch: null,
    onClose: null,

    isActive: function () { return available && open; },
    isHost: function () { return host; },

    createOffer: function () {
      if (!available) { status('WebRTC indisponible', 'err'); return; }
      reset();
      host = true;
      status('Création de l’offre…');
      try {
        pc = new RTCPeerConnection(ICE);
        wireConnection(pc);
        const ch = pc.createDataChannel('game', { ordered: true });
        wireChannel(ch);
        pc.createOffer()
          .then(function (offer) { return pc.setLocalDescription(offer); })
          .then(function () { return waitIce(pc); })
          .then(function () {
            setText('net-offer', enc(pc.localDescription));
            status('En attente… (colle la réponse de l’invité)');
          })
          .catch(function () { status('Erreur lors de la création de l’offre', 'err'); });
      } catch (e) {
        status('Erreur WebRTC', 'err');
      }
    },

    createAnswer: function (offerB64) {
      if (!available) { status('WebRTC indisponible', 'err'); return; }
      const offer = dec(offerB64);
      if (!offer) { status('Code d’invitation invalide', 'err'); return; }
      reset();
      host = false;
      status('Création de la réponse…');
      try {
        pc = new RTCPeerConnection(ICE);
        wireConnection(pc);
        pc.ondatachannel = function (ev) { wireChannel(ev.channel); };
        pc.setRemoteDescription(new RTCSessionDescription(offer))
          .then(function () { return pc.createAnswer(); })
          .then(function (answer) { return pc.setLocalDescription(answer); })
          .then(function () { return waitIce(pc); })
          .then(function () {
            setText('net-answer', enc(pc.localDescription));
            status('Réponse prête — envoie-la à l’hôte');
          })
          .catch(function () { status('Erreur lors de la création de la réponse', 'err'); });
      } catch (e) {
        status('Erreur WebRTC', 'err');
      }
    },

    acceptAnswer: function (answerB64) {
      if (!available) { status('WebRTC indisponible', 'err'); return; }
      if (!pc) { status('Crée d’abord une partie', 'err'); return; }
      const answer = dec(answerB64);
      if (!answer) { status('Code réponse invalide', 'err'); return; }
      status('Connexion…');
      try {
        pc.setRemoteDescription(new RTCSessionDescription(answer))
          .catch(function () { status('Erreur lors de la connexion', 'err'); });
      } catch (e) {
        status('Erreur lors de la connexion', 'err');
      }
    },

    getRemoteInput: function () {
      if (!remoteInput) return NC.emptyInput ? NC.emptyInput() : null;
      const base = NC.emptyInput ? NC.emptyInput() : {};
      for (const k in base) {
        if (Object.prototype.hasOwnProperty.call(remoteInput, k)) base[k] = remoteInput[k];
      }
      return base;
    },

    sendInput: function (input) {
      if (!available) return;
      send({ t: 'input', d: input });
    },

    sendState: function (snap) {
      if (!available) return;
      send({ t: 'state', d: snap });
    },

    getState: function () { return latestState; },

    sendStart: function (opts) {
      if (!available) return;
      send({ t: 'start', d: opts });
    }
  };

  if (!available) status('WebRTC indisponible', 'err');
})();
