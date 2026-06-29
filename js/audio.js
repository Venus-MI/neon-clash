/* NÉON CLASH — NC.Audio: fully procedural Web Audio (no audio files).
 * Classic script IIFE attaching to window.NC.Audio.
 * Public API: init() unlock() sfx(name) music(name|null) setMusicVol(v) setSfxVol(v).
 * Everything guards against a missing/suspended AudioContext and never throws. */
(function () {
  'use strict';
  const NC = (window.NC = window.NC || {});

  const A = {
    ctx: null,
    master: null,
    musicGain: null,
    sfxGain: null,
    noiseBuf: null,
    musicVol: 0.55,
    sfxVol: 0.8,

    // music scheduler state
    curMusic: null,         // 'menu' | 'fight' | null (what is actually playing)
    pendingMusic: undefined,// set when music() called pre-unlock; undefined = nothing pending
    schedTimer: null,
    nextNoteTime: 0,
    step: 0,
    track: null,            // active track definition
    musicVoices: 0,

    // voice limiting for sfx
    activeVoices: 0,
    MAX_VOICES: 18
  };

  function now() { return A.ctx ? A.ctx.currentTime : 0; }

  function makeNoiseBuffer(ctx) {
    try {
      const len = (ctx.sampleRate * 0.5) | 0;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      return buf;
    } catch (e) { return null; }
  }

  /* ---------------- lifecycle ---------------- */
  A.init = function () {
    if (A.ctx) return;
    try {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return;
      A.ctx = new Ctor();
      A.master = A.ctx.createGain();
      A.master.gain.value = 0.9;
      A.master.connect(A.ctx.destination);

      A.musicGain = A.ctx.createGain();
      A.musicGain.gain.value = A.musicVol;
      A.musicGain.connect(A.master);

      A.sfxGain = A.ctx.createGain();
      A.sfxGain.gain.value = A.sfxVol;
      A.sfxGain.connect(A.master);

      A.noiseBuf = makeNoiseBuffer(A.ctx);
    } catch (e) {
      A.ctx = null;
    }
  };

  A.unlock = function () {
    if (!A.ctx) A.init();
    if (!A.ctx) return;
    try {
      if (A.ctx.state === 'suspended' && A.ctx.resume) A.ctx.resume();
    } catch (e) { /* ignore */ }
    // start any music requested before the gesture
    if (A.pendingMusic !== undefined) {
      const want = A.pendingMusic;
      A.pendingMusic = undefined;
      A.music(want);
    }
  };

  A.setMusicVol = function (v) {
    A.musicVol = NC.clamp ? NC.clamp(v, 0, 1) : Math.max(0, Math.min(1, v));
    if (A.musicGain) {
      try { A.musicGain.gain.value = A.musicVol; } catch (e) { /* ignore */ }
    }
  };
  A.setSfxVol = function (v) {
    A.sfxVol = NC.clamp ? NC.clamp(v, 0, 1) : Math.max(0, Math.min(1, v));
    if (A.sfxGain) {
      try { A.sfxGain.gain.value = A.sfxVol; } catch (e) { /* ignore */ }
    }
  };

  /* ---------------- low-level voice helpers ---------------- */
  // Create an oscillator->gain voice; auto-cleans and decrements voice count.
  function osc(type, freq, t0, dur, peak, dest, detune) {
    if (!A.ctx || A.activeVoices >= A.MAX_VOICES) return null;
    try {
      const o = A.ctx.createOscillator();
      const g = A.ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(Math.max(1, freq), t0);
      if (detune) o.detune.setValueAtTime(detune, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak), t0 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(dest || A.sfxGain);
      A.activeVoices++;
      o.onended = function () { A.activeVoices--; try { g.disconnect(); } catch (e) {} };
      o.start(t0);
      o.stop(t0 + dur + 0.02);
      return { o: o, g: g };
    } catch (e) { return null; }
  }

  // Filtered noise burst.
  function noise(t0, dur, peak, filterType, filterFreq, dest) {
    if (!A.ctx || !A.noiseBuf || A.activeVoices >= A.MAX_VOICES) return null;
    try {
      const src = A.ctx.createBufferSource();
      src.buffer = A.noiseBuf;
      const g = A.ctx.createGain();
      g.gain.setValueAtTime(Math.max(0.0001, peak), t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      let node = src;
      if (filterType) {
        const f = A.ctx.createBiquadFilter();
        f.type = filterType;
        f.frequency.value = filterFreq || 1000;
        src.connect(f); node = f;
      }
      node.connect(g); g.connect(dest || A.sfxGain);
      A.activeVoices++;
      src.onended = function () { A.activeVoices--; try { g.disconnect(); } catch (e) {} };
      src.start(t0);
      src.stop(t0 + dur + 0.02);
      return { src: src, g: g };
    } catch (e) { return null; }
  }

  /* ---------------- SFX ---------------- */
  A.sfx = function (name) {
    if (!A.ctx) A.init();
    if (!A.ctx) return;
    if (A.ctx.state === 'suspended') {
      // try to resume opportunistically; if still suspended, sound just won't play
      try { if (A.ctx.resume) A.ctx.resume(); } catch (e) {}
    }
    const t = now() + 0.001;
    const d = A.sfxGain;
    switch (name) {
      case 'whoosh': {
        noise(t, 0.18, 0.25, 'bandpass', 900, d);
        const v = osc('sine', 320, t, 0.16, 0.08, d);
        if (v) try { v.o.frequency.exponentialRampToValueAtTime(140, t + 0.16); } catch (e) {}
        break;
      }
      case 'fire': {
        const v = osc('sawtooth', 680, t, 0.34, 0.32, d);
        if (v) try { v.o.frequency.exponentialRampToValueAtTime(120, t + 0.34); } catch (e) {}
        noise(t, 0.3, 0.14, 'lowpass', 1400, d);
        break;
      }
      case 'dash': {
        // fast swept-filter noise for a "whip" feel
        try {
          if (A.noiseBuf) {
            const src = A.ctx.createBufferSource();
            src.buffer = A.noiseBuf;
            const flt = A.ctx.createBiquadFilter();
            flt.type = 'bandpass'; flt.Q.value = 1.4;
            flt.frequency.setValueAtTime(400, t);
            flt.frequency.exponentialRampToValueAtTime(3600, t + 0.2);
            const g = A.ctx.createGain();
            g.gain.setValueAtTime(0.3, t);
            g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
            src.connect(flt); flt.connect(g); g.connect(d);
            if (A.activeVoices < A.MAX_VOICES) {
              A.activeVoices++;
              src.onended = function () { A.activeVoices--; try { g.disconnect(); } catch (e) {} };
              src.start(t); src.stop(t + 0.26);
            }
          }
        } catch (e) {}
        break;
      }
      case 'super':
      case 'superflash': {
        // rising power chord
        const base = name === 'superflash' ? 180 : 130;
        const dur = name === 'superflash' ? 0.5 : 0.7;
        [1, 1.5, 2, 3].forEach(function (m, i) {
          const v = osc('sawtooth', base * m, t + i * 0.01, dur, 0.18, d);
          if (v) try { v.o.frequency.exponentialRampToValueAtTime(base * m * 2, t + dur); } catch (e) {}
        });
        noise(t, 0.2, 0.18, 'highpass', 2000, d);
        break;
      }
      case 'hit': {
        noise(t, 0.09, 0.5, 'lowpass', 2600, d);
        const v = osc('sine', 180, t, 0.12, 0.5, d);
        if (v) try { v.o.frequency.exponentialRampToValueAtTime(70, t + 0.12); } catch (e) {}
        break;
      }
      case 'hitHeavy': {
        noise(t, 0.16, 0.6, 'lowpass', 1600, d);
        const v = osc('sine', 120, t, 0.22, 0.6, d);
        if (v) try { v.o.frequency.exponentialRampToValueAtTime(42, t + 0.22); } catch (e) {}
        const v2 = osc('triangle', 90, t, 0.2, 0.3, d);
        if (v2) try { v2.o.frequency.exponentialRampToValueAtTime(40, t + 0.2); } catch (e) {}
        break;
      }
      case 'block': {
        osc('square', 2400, t, 0.05, 0.16, d);
        osc('square', 3600, t, 0.04, 0.1, d);
        noise(t, 0.04, 0.12, 'highpass', 3000, d);
        break;
      }
      case 'clash': {
        osc('square', 1800, t, 0.12, 0.2, d, 7);
        osc('sawtooth', 2600, t, 0.1, 0.14, d);
        noise(t, 0.12, 0.3, 'bandpass', 2400, d);
        break;
      }
      case 'ko': {
        const v = osc('sawtooth', 440, t, 1.1, 0.4, d);
        if (v) try { v.o.frequency.exponentialRampToValueAtTime(55, t + 1.05); } catch (e) {}
        const v2 = osc('sine', 220, t, 1.2, 0.3, d);
        if (v2) try { v2.o.frequency.exponentialRampToValueAtTime(40, t + 1.15); } catch (e) {}
        noise(t, 0.5, 0.12, 'lowpass', 900, d);
        break;
      }
      case 'jump': {
        const v = osc('triangle', 260, t, 0.16, 0.24, d);
        if (v) try { v.o.frequency.exponentialRampToValueAtTime(560, t + 0.15); } catch (e) {}
        break;
      }
      case 'menu': {
        osc('sine', 660, t, 0.08, 0.18, d);
        break;
      }
      case 'select': {
        osc('square', 740, t, 0.07, 0.16, d);
        osc('square', 1110, t + 0.05, 0.07, 0.12, d);
        break;
      }
      case 'round': {
        [523, 659].forEach(function (f, i) { osc('square', f, t + i * 0.09, 0.12, 0.2, d); });
        break;
      }
      case 'fight': {
        [523, 659, 880].forEach(function (f, i) { osc('square', f, t + i * 0.07, 0.14, 0.22, d); });
        break;
      }
      case 'win': {
        [523, 659, 784, 1047].forEach(function (f, i) {
          osc('triangle', f, t + i * 0.1, 0.22, 0.2, d);
          osc('square', f, t + i * 0.1, 0.18, 0.1, d, 5);
        });
        break;
      }
      default:
        break;
    }
  };

  /* ---------------- Music (scheduled arpeggios) ---------------- */
  const SCALE_MENU = [0, 3, 5, 7, 10, 12, 15, 14]; // dreamy minor pentatonic-ish
  const SCALE_FIGHT = [0, 2, 3, 7, 8, 10, 12, 15]; // tense phrygian-ish

  const TRACKS = {
    menu: {
      bpm: 96, stepsPerBeat: 2, root: 196, // G3
      scale: SCALE_MENU, lead: 'triangle', bass: 'sine',
      leadGain: 0.16, bassGain: 0.18, padGain: 0.05,
      pattern: [0, 2, 4, 5, 4, 2, 3, 1]
    },
    fight: {
      bpm: 150, stepsPerBeat: 2, root: 147, // D3
      scale: SCALE_FIGHT, lead: 'sawtooth', bass: 'square',
      leadGain: 0.13, bassGain: 0.16, padGain: 0.04,
      pattern: [0, 3, 1, 4, 2, 5, 4, 6, 0, 4, 2, 5, 3, 6, 5, 7]
    }
  };

  function midiFreq(root, semis) {
    return root * Math.pow(2, semis / 12);
  }

  function scheduleNote(t) {
    if (!A.ctx || !A.track) return;
    const tr = A.track;
    const len = tr.pattern.length;
    const idx = A.step % len;
    const deg = tr.pattern[idx];
    const semis = tr.scale[deg % tr.scale.length] + 12 * Math.floor(deg / tr.scale.length);
    const stepDur = 60 / tr.bpm / tr.stepsPerBeat;

    // lead arp note (limit voices so music never overruns)
    if (A.musicVoices < 6) {
      const f = midiFreq(tr.root, semis + 12);
      const v = osc(tr.lead, f, t, stepDur * 1.6, tr.leadGain, A.musicGain);
      if (v) { A.musicVoices++; v.o.onended = function () { A.activeVoices--; A.musicVoices--; try { v.g.disconnect(); } catch (e) {} }; }
    }

    // bass on the beat
    if (idx % tr.stepsPerBeat === 0 && A.musicVoices < 6) {
      const bf = midiFreq(tr.root, tr.scale[(A.step / 2 | 0) % 3 === 0 ? 0 : 5] - 12);
      const bv = osc(tr.bass, bf, t, stepDur * 1.8, tr.bassGain, A.musicGain);
      if (bv) { A.musicVoices++; bv.o.onended = function () { A.activeVoices--; A.musicVoices--; try { bv.g.disconnect(); } catch (e) {} }; }
    }

    // soft pad every bar
    if (idx === 0 && A.musicVoices < 6) {
      const pv = osc('sine', midiFreq(tr.root, 0), t, stepDur * len * 0.9, tr.padGain, A.musicGain);
      if (pv) { A.musicVoices++; pv.o.onended = function () { A.activeVoices--; A.musicVoices--; try { pv.g.disconnect(); } catch (e) {} }; }
    }

    A.step++;
  }

  function scheduler() {
    if (!A.ctx || !A.track) return;
    const tr = A.track;
    const stepDur = 60 / tr.bpm / tr.stepsPerBeat;
    const lookahead = 0.1; // seconds to schedule ahead
    while (A.nextNoteTime < now() + lookahead) {
      scheduleNote(A.nextNoteTime);
      A.nextNoteTime += stepDur;
    }
  }

  function stopMusic() {
    if (A.schedTimer) { clearInterval(A.schedTimer); A.schedTimer = null; }
    A.track = null;
    A.curMusic = null;
    A.step = 0;
    A.musicVoices = 0;
  }

  A.music = function (name) {
    if (!A.ctx) A.init();
    // Before unlock (no ctx, or suspended): remember the request.
    if (!A.ctx || A.ctx.state === 'suspended') {
      A.pendingMusic = name;
      // still try to resume so a later gesture isn't required twice
      try { if (A.ctx && A.ctx.resume) A.ctx.resume(); } catch (e) {}
      if (!A.ctx) return;
    }

    if (name == null) { stopMusic(); A.pendingMusic = undefined; return; }
    if (name === A.curMusic) return; // already playing
    const tr = TRACKS[name];
    if (!tr) return;

    stopMusic();
    A.track = tr;
    A.curMusic = name;
    A.pendingMusic = undefined;
    A.step = 0;
    A.nextNoteTime = now() + 0.06;
    try {
      A.schedTimer = setInterval(scheduler, 25);
    } catch (e) {
      A.schedTimer = null;
    }
    // run once immediately so it starts promptly
    scheduler();
  };

  NC.Audio = A;
})();
