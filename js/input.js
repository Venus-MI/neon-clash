/* NÉON CLASH — Input layer: keyboard + gamepad + touch with edge detection.
 * Classic script IIFE -> window.NC.Input. Never throws; degrades gracefully. */
(function () {
  'use strict';
  const NC = (window.NC = window.NC || {});

  const ACTIONS = ['left', 'right', 'up', 'down', 'light', 'heavy', 'kick', 'special'];
  const EDGE = ['light', 'heavy', 'kick', 'special', 'up'];

  const pressed = new Set();        // currently-held KeyboardEvent.code values
  let pauseFlag = false;
  let touchEl = null;

  // SEAT 0 touch held-state (touch only feeds player 1).
  const touchHeld = {
    left: false, right: false, up: false, down: false,
    light: false, heavy: false, kick: false, special: false
  };

  // Per-seat previous held snapshot for edge detection (diffed in getPlayerInput).
  const wasHeld = [makeHeld(), makeHeld()];

  function makeHeld() {
    return {
      left: false, right: false, up: false, down: false,
      light: false, heavy: false, kick: false, special: false
    };
  }

  function codesFor(seat, action) {
    const map = seat === 0 ? NC.KEYS && NC.KEYS.p1 : NC.KEYS && NC.KEYS.p2;
    return (map && map[action]) || [];
  }

  function anyPressed(codes) {
    for (let i = 0; i < codes.length; i++) {
      if (pressed.has(codes[i])) return true;
    }
    return false;
  }

  /* ---------------- Keyboard ---------------- */
  function onKeyDown(e) {
    if (e.code === 'ArrowUp' || e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' || e.code === 'ArrowRight' || e.code === 'Space') {
      e.preventDefault();
    }
    pressed.add(e.code);
    const pauseCodes = (NC.KEYS && NC.KEYS.system && NC.KEYS.system.pause) || [];
    if (!e.repeat && pauseCodes.indexOf(e.code) !== -1) pauseFlag = true;
  }

  function onKeyUp(e) {
    pressed.delete(e.code);
  }

  function onBlur() {
    pressed.clear();
    for (const k in touchHeld) touchHeld[k] = false;
  }

  /* ---------------- Touch / pointer ---------------- */
  function bindTouch() {
    if (!touchEl) return;
    const nodes = touchEl.querySelectorAll('[data-touch]');
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      const action = el.getAttribute('data-touch');
      const set = function (v) {
        return function (ev) {
          if (ev && ev.preventDefault) ev.preventDefault();
          if (action === 'pause') {
            if (v) pauseFlag = true;
            return;
          }
          if (action in touchHeld) touchHeld[action] = v;
        };
      };
      const down = set(true);
      const up = set(false);
      el.addEventListener('touchstart', down, { passive: false });
      el.addEventListener('mousedown', down);
      el.addEventListener('touchend', up, { passive: false });
      el.addEventListener('touchcancel', up, { passive: false });
      el.addEventListener('mouseup', up);
      el.addEventListener('mouseleave', up);
    }
  }

  /* ---------------- Gamepad ---------------- */
  function readGamepad(seat, held) {
    let pads;
    try {
      pads = navigator.getGamepads ? navigator.getGamepads() : null;
    } catch (err) {
      pads = null;
    }
    if (!pads) return;
    const gp = pads[seat];
    if (!gp) return;

    const ax = gp.axes || [];
    const ax0 = ax.length > 0 ? ax[0] : 0;
    const ax1 = ax.length > 1 ? ax[1] : 0;
    const btn = gp.buttons || [];
    const down = function (i) { return !!(btn[i] && btn[i].pressed); };

    if (ax0 < -0.4 || down(14)) held.left = true;
    if (ax0 > 0.4 || down(15)) held.right = true;
    if (ax1 < -0.5 || down(12)) held.up = true;
    if (ax1 > 0.5 || down(13)) held.down = true;

    if (down(0)) held.light = true;
    if (down(2)) held.heavy = true;
    if (down(1)) held.kick = true;
    if (down(3) || down(6) || down(7)) held.special = true;
  }

  /* ---------------- Public API ---------------- */
  NC.Input = {
    init: function (canvas) {
      try {
        window.addEventListener('keydown', onKeyDown);
        window.addEventListener('keyup', onKeyUp);
        window.addEventListener('blur', onBlur);
        touchEl = document.getElementById('touch-controls');
        bindTouch();
      } catch (err) { /* degrade */ }
    },

    getPlayerInput: function (seat) {
      const out = NC.emptyInput();
      try {
        const s = seat === 1 ? 1 : 0;

        // Keyboard (OR across bound codes).
        for (let i = 0; i < ACTIONS.length; i++) {
          const a = ACTIONS[i];
          if (anyPressed(codesFor(s, a))) out[a] = true;
        }

        // Touch feeds seat 0 only.
        if (s === 0) {
          for (let i = 0; i < ACTIONS.length; i++) {
            const a = ACTIONS[i];
            if (touchHeld[a]) out[a] = true;
          }
        }

        // Gamepad pad index == seat.
        readGamepad(s, out);

        // Edge detection vs this seat's previous held snapshot.
        const prev = wasHeld[s];
        for (let i = 0; i < EDGE.length; i++) {
          const a = EDGE[i];
          out[a + '_p'] = out[a] && !prev[a];
        }
        for (let i = 0; i < ACTIONS.length; i++) {
          prev[ACTIONS[i]] = out[ACTIONS[i]];
        }
      } catch (err) { /* return clean snapshot */ }
      return out;
    },

    consumePause: function () {
      if (pauseFlag) { pauseFlag = false; return true; }
      return false;
    },

    setTouchVisible: function (b) {
      try {
        if (!touchEl) touchEl = document.getElementById('touch-controls');
        if (!touchEl) return;
        const supported = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
        touchEl.hidden = !(b && supported);
      } catch (err) { /* degrade */ }
    }
  };
})();
