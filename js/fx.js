/* NÉON CLASH — NC.FX particle & feedback system.
 * Classic script IIFE. World-space particles + screen-space flash + screenshake.
 * All positions in logical canvas pixels (1280x720). dt in frames (1.0 = one step). */
(function () {
  'use strict';
  const NC = (window.NC = window.NC || {});
  const C = NC.CONFIG || { groundY: 612 };

  const MAX = 500;          // hard cap on live particles
  const SHAKE_MAX = 22;

  // Particle kinds.
  const SPARK = 0, DUST = 1, RING = 2, TRAIL = 3;

  // Pool of reusable particle objects.
  const pool = [];
  const live = [];

  function obtain() {
    return pool.length ? pool.pop() : {
      kind: 0, x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1,
      size: 1, grav: 0, color: '#fff', drag: 1
    };
  }

  function release(p) {
    if (pool.length < MAX) pool.push(p);
  }

  function spawn(kind, x, y, vx, vy, life, size, color, grav, drag) {
    if (live.length >= MAX) {
      // recycle the oldest to keep budget bounded
      const old = live.shift();
      release(old);
    }
    const p = obtain();
    p.kind = kind; p.x = x; p.y = y; p.vx = vx; p.vy = vy;
    p.life = life; p.maxLife = life; p.size = size;
    p.color = color; p.grav = grav || 0; p.drag = drag == null ? 1 : drag;
    live.push(p);
    return p;
  }

  // Screenshake & flash state.
  let shakeMag = 0;
  const shakeOut = { x: 0, y: 0 };
  let flashColor = '#fff';
  let flashAlpha = 0;
  let flashDecay = 0.06;

  const FX = {
    reset() {
      while (live.length) release(live.pop());
      shakeMag = 0;
      shakeOut.x = 0; shakeOut.y = 0;
      flashAlpha = 0;
    },

    update(dt) {
      dt = dt || 1;
      for (let i = live.length - 1; i >= 0; i--) {
        const p = live[i];
        p.life -= dt;
        if (p.life <= 0) {
          live.splice(i, 1);
          release(p);
          continue;
        }
        p.vy += p.grav * dt;
        p.vx *= Math.pow(p.drag, dt);
        p.vy *= Math.pow(p.drag, dt);
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
      // Decay screenshake magnitude.
      if (shakeMag > 0.05) {
        shakeMag *= Math.pow(0.82, dt);
        if (shakeMag < 0.05) shakeMag = 0;
      } else {
        shakeMag = 0;
      }
      // Decay flash.
      if (flashAlpha > 0) {
        flashAlpha -= flashDecay * dt;
        if (flashAlpha < 0) flashAlpha = 0;
      }
    },

    draw(ctx) {
      if (!ctx || !live.length) return;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      for (let i = 0; i < live.length; i++) {
        const p = live[i];
        const t = p.life / p.maxLife;       // 1 -> 0
        const a = t < 0 ? 0 : (t > 1 ? 1 : t);
        ctx.globalAlpha = a;
        if (p.kind === RING) {
          const grow = 1 - t;               // expands as it fades
          const r = p.size + grow * p.size * 3.2;
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 2 + 3 * a;
          ctx.beginPath();
          ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
          ctx.stroke();
        } else if (p.kind === DUST) {
          const r = p.size * (0.6 + (1 - t) * 0.8);
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.kind === TRAIL) {
          const r = p.size * (0.5 + a * 0.7);
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
          ctx.fill();
        } else { // SPARK — streak in direction of travel
          const sp = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
          ctx.strokeStyle = p.color;
          ctx.lineWidth = p.size;
          if (sp > 0.3) {
            const k = (2 + p.size) / sp;
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(p.x - p.vx * k, p.y - p.vy * k);
            ctx.stroke();
          } else {
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size * 0.6, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      ctx.restore();
    },

    drawFlash(ctx, w, h) {
      if (!ctx || flashAlpha <= 0) return;
      ctx.save();
      ctx.globalAlpha = flashAlpha < 1 ? flashAlpha : 1;
      ctx.fillStyle = flashColor;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    },

    getShake() {
      if (shakeMag <= 0) { shakeOut.x = 0; shakeOut.y = 0; return shakeOut; }
      shakeOut.x = (Math.random() * 2 - 1) * shakeMag;
      shakeOut.y = (Math.random() * 2 - 1) * shakeMag;
      return shakeOut;
    },

    hitSpark(x, y, color, big) {
      const col = color || '#fff';
      const n = big ? 18 : 10;
      const spd = big ? 9 : 5.5;
      for (let i = 0; i < n; i++) {
        const ang = Math.random() * Math.PI * 2;
        const s = spd * (0.4 + Math.random() * 0.6);
        spawn(SPARK, x, y,
          Math.cos(ang) * s, Math.sin(ang) * s,
          (big ? 16 : 11) + Math.random() * 8,
          (big ? 2.6 : 1.8) + Math.random() * 1.2,
          col, 0.18, 0.9);
      }
      // bright core puff
      spawn(DUST, x, y, 0, 0, big ? 9 : 6, big ? 11 : 7, '#ffffff', 0, 0.85);
      if (big) this.ring(x, y, col);
    },

    ring(x, y, color) {
      spawn(RING, x, y, 0, 0, 24, 10, color || '#00e5ff', 0, 1);
    },

    trail(x, y, color) {
      spawn(TRAIL, x, y, 0, 0, 10, 5, color || '#00e5ff', 0, 1);
    },

    flash(color, alpha) {
      flashColor = color || '#fff';
      flashAlpha = alpha == null ? 0.5 : alpha;
      flashDecay = flashAlpha > 0 ? flashAlpha / 12 : 0.06;
    },

    shake(amt) {
      shakeMag = NC.clamp ? NC.clamp(shakeMag + amt, 0, SHAKE_MAX)
        : Math.min(shakeMag + amt, SHAKE_MAX);
    },

    emit(type, x, y, dir) {
      const d = dir || 1;
      if (type === 'dust') {
        const gy = C.groundY;
        for (let i = 0; i < 8; i++) {
          const s = NC.rand ? NC.rand(0.5, 3) : (0.5 + Math.random() * 2.5);
          spawn(DUST, x + (Math.random() * 2 - 1) * 14, gy,
            (Math.random() * 2 - 1) * 1.6, -s,
            16 + Math.random() * 10, 4 + Math.random() * 4,
            '#9fb8d8', 0.12, 0.92);
        }
      } else if (type === 'muzzle') {
        for (let i = 0; i < 9; i++) {
          const spread = (Math.random() * 2 - 1) * 0.5;
          const s = 4 + Math.random() * 6;
          spawn(SPARK, x, y,
            Math.cos(spread) * s * d, Math.sin(spread) * s,
            10 + Math.random() * 6, 1.8 + Math.random() * 1.4,
            '#bff6ff', 0.05, 0.9);
        }
        spawn(DUST, x, y, 0, 0, 7, 8, '#ffffff', 0, 0.85);
      } else if (type === 'teleport') {
        // implosion: particles fly inward, plus a void ring
        for (let i = 0; i < 16; i++) {
          const ang = (i / 16) * Math.PI * 2;
          const r = 60 + Math.random() * 30;
          const px = x + Math.cos(ang) * r;
          const py = y + Math.sin(ang) * r;
          const s = 5 + Math.random() * 3;
          spawn(SPARK, px, py,
            -Math.cos(ang) * s, -Math.sin(ang) * s,
            12 + Math.random() * 6, 1.8 + Math.random() * 1.2,
            '#c08bff', 0, 0.88);
        }
        spawn(RING, x, y, 0, 0, 18, 36, '#9b5cff', 0, 1);
      } else if (type === 'hit') {
        this.hitSpark(x, y, '#fff', false);
      }
    }
  };

  NC.FX = FX;
})();
