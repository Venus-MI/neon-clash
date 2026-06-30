/* NÉON CLASH — Render: neon vector drawing (Canvas2D, no images).
 * window.NC.Render exposes drawBackground / drawFloor / drawFighter / drawProjectile.
 * drawBackground is SCREEN-SPACE (no camera transform); the rest are WORLD-SPACE
 * (called inside game.js's camera transform). This module only READS fighter/projectile
 * fields — it never mutates simulation state. Synthwave palette: cyan + magenta. */
(function () {
  'use strict';
  const NC = (window.NC = window.NC || {});
  const C = NC.CONFIG || { VIEW_W: 1280, VIEW_H: 720, groundY: 612, standHeight: 152, crouchHeight: 96 };
  const clamp = NC.clamp || function (v, a, b) { return v < a ? a : (v > b ? b : v); };
  const TAU = Math.PI * 2;

  /* hex (#rgb or #rrggbb) -> rgba() string, NaN-safe. */
  function rgba(hex, a) {
    let r = 0, g = 0, b = 0;
    if (typeof hex === 'string' && hex.charAt(0) === '#') {
      let h = hex.slice(1);
      if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      if (h.length >= 6) {
        r = parseInt(h.slice(0, 2), 16) || 0;
        g = parseInt(h.slice(2, 4), 16) || 0;
        b = parseInt(h.slice(4, 6), 16) || 0;
      }
    }
    return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
  }

  /* ----------------------------------------------------------------- background */
  function drawBackground(ctx, stage, t) {
    const W = C.VIEW_W, H = C.VIEW_H;
    const sky = (stage && stage.sky) || ['#1a0b3d', '#3d1b6e', '#0a0820'];
    const accent = (stage && stage.accent) || '#ff2bd6';
    const horizon = H * 0.62;

    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, sky[0]);
    g.addColorStop(0.55, sky[1] || sky[0]);
    g.addColorStop(1, sky[2] || sky[1] || sky[0]);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // glowing sun halo
    const sunX = W * 0.5, sunY = horizon - 78, sunR = 132;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const halo = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, sunR);
    halo.addColorStop(0, rgba(accent, 0.85));
    halo.addColorStop(0.5, rgba(accent, 0.25));
    halo.addColorStop(1, rgba(accent, 0));
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(sunX, sunY, sunR, 0, TAU); ctx.fill();
    ctx.restore();

    // sun disc with horizontal slits
    const discR = 70;
    ctx.save();
    ctx.beginPath(); ctx.arc(sunX, sunY, discR, 0, TAU); ctx.clip();
    const disc = ctx.createLinearGradient(0, sunY - discR, 0, sunY + discR);
    disc.addColorStop(0, '#fff8d8');
    disc.addColorStop(1, accent);
    ctx.fillStyle = disc;
    ctx.fillRect(sunX - discR, sunY - discR, discR * 2, discR * 2);
    ctx.fillStyle = sky[1] || sky[0];
    for (let i = 0; i < 6; i++) {
      const yy = sunY + 6 + i * 12;
      ctx.fillRect(sunX - discR, yy, discR * 2, 4 + i);
    }
    ctx.restore();

    // parallax skyline silhouette near the horizon
    const drift = Math.sin(t * 0.01) * 7;
    ctx.save();
    ctx.shadowColor = accent;
    ctx.shadowBlur = 10;
    for (let i = -1; i < 16; i++) {
      const seed = i * 12.9898;
      const bw = 36 + (Math.sin(seed) * 0.5 + 0.5) * 46;
      const bh = 34 + (Math.sin(seed * 1.73) * 0.5 + 0.5) * 130;
      const bx = i * 86 + drift * ((i % 2) ? 1 : -1) - 30;
      ctx.fillStyle = sky[2] || '#0a0820';
      ctx.fillRect(bx, horizon - bh, bw, bh);
      ctx.strokeStyle = rgba(accent, 0.55);
      ctx.lineWidth = 1.5;
      ctx.strokeRect(bx + 0.5, horizon - bh + 0.5, bw - 1, bh);
    }
    ctx.restore();

    // faint drifting scanlines for atmosphere
    ctx.save();
    ctx.globalAlpha = 0.05;
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1;
    const off = (t * 0.4) % 18;
    for (let y = off; y < horizon - 60; y += 18) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }
    ctx.restore();

    // vignette
    const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.32, W / 2, H / 2, H * 0.82);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
  }

  /* --------------------------------------------------------------------- floor */
  function drawFloor(ctx, stage, t) {
    const gY = C.groundY;
    const floor = (stage && stage.floor) || '#120826';
    const accent = (stage && stage.accent) || '#ff2bd6';
    const left = -400, right = 1680, width = right - left;
    const depth = 360, bottom = gY + depth, vpX = 640;

    ctx.fillStyle = floor;
    ctx.fillRect(left, gY, width, depth);

    ctx.save();
    ctx.beginPath();
    ctx.rect(left, gY, width, depth);
    ctx.clip();

    ctx.shadowColor = accent;
    ctx.shadowBlur = 8;
    ctx.strokeStyle = rgba(accent, 0.5);
    ctx.lineWidth = 2;

    // converging verticals
    for (let i = -10; i <= 10; i++) {
      const xb = vpX + i * 150;
      ctx.beginPath();
      ctx.moveTo(vpX, gY);
      ctx.lineTo(xb, bottom);
      ctx.stroke();
    }
    // receding horizontals (denser near horizon), slow scroll
    const scroll = (t * 0.01) % 1;
    for (let k = 1; k <= 15; k++) {
      const d = (k + scroll) / 15;
      const yy = gY + d * d * depth;
      ctx.globalAlpha = clamp(1 - d * 0.7, 0, 1);
      ctx.beginPath();
      ctx.moveTo(left, yy);
      ctx.lineTo(right, yy);
      ctx.stroke();
    }
    ctx.restore();

    // neon horizon line at groundY
    ctx.save();
    ctx.shadowColor = accent;
    ctx.shadowBlur = 22;
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(left, gY);
    ctx.lineTo(right, gY);
    ctx.stroke();
    ctx.restore();
  }

  /* ------------------------------------------------------------------- fighter */
  // Pose is built in a forward-relative local frame: local x is "forward" (toward
  // facing), local y is canvas-down offset from the feet baseline (0 = feet, up is
  // negative). Mirroring + world placement happens once in W().
  function basePose() {
    return {
      headR: 14,
      head: { x: 3, y: -140 }, neck: { x: 2, y: -126 }, chest: { x: 0, y: -110 },
      hip: { x: 0, y: -66 }, shoulder: { x: 0, y: -120 },
      lElbow: { x: 13, y: -100 }, lHand: { x: 19, y: -88 },   // lead (forward) arm
      rElbow: { x: -12, y: -100 }, rHand: { x: -15, y: -88 }, // rear arm
      lKnee: { x: 11, y: -34 }, lFoot: { x: 16, y: 0 },        // lead leg
      rKnee: { x: -10, y: -34 }, rFoot: { x: -15, y: 0 }       // rear leg
    };
  }

  const CROUCH_KEYS = ['head', 'neck', 'chest', 'hip', 'shoulder',
    'lElbow', 'lHand', 'rElbow', 'rHand', 'lKnee', 'rKnee'];

  function crouchify(p) {
    const k = (C.crouchHeight / C.standHeight) || 0.63;
    for (let i = 0; i < CROUCH_KEYS.length; i++) p[CROUCH_KEYS[i]].y *= k;
    p.lKnee.x += 8; p.rKnee.x -= 8;
    p.lFoot.x = 15; p.rFoot.x = -16;
  }

  function reachK(phase, mf, su, ac, re) {
    if (phase === 'startup') return clamp(mf / Math.max(1, su), 0, 1) * 0.55;
    if (phase === 'active') return 1;
    return clamp(1 - (mf - su - ac) / Math.max(1, re), 0, 1);
  }

  function drawFighter(ctx, f, t) {
    if (!f || !f.char) return;
    const dir = (f.facing < 0) ? -1 : 1;
    const colA = f.char.colA || '#00e5ff';
    const colB = f.char.colB || '#ff2bd6';
    const glow = f.char.glow || '#00e5ff';
    const flash = f.hitFlash > 0;
    const st = f.state;

    const p = basePose();
    let rot = 0, aura = 0;

    const mv = f.move;
    const md = mv && NC.MOVES && NC.MOVES[mv.name];
    const su = (mv && mv.startup) || (md && md.startup) || 4;
    const ac = (mv && mv.active) || (md && md.active) || 4;
    const re = (mv && mv.recovery) || (md && md.recovery) || 10;
    const phase = f.movePhase || '';
    const mf = f.moveFrame || 0;
    const ft = f.t || 0;

    const crouch = !!f.crouching && st !== 'ko';

    if (st === 'ko') {
      // collapse: fall backward (away from facing). pivot at feet.
      rot = f.onGround ? -1.42 : -clamp(ft * 0.06, 0, 1) * 1.3;
      p.lKnee = { x: 10, y: -30 }; p.lFoot = { x: 18, y: -16 };
      p.rKnee = { x: -8, y: -30 }; p.rFoot = { x: -14, y: -10 };
      p.lHand = { x: 8, y: -118 }; p.rHand = { x: -10, y: -118 };
    } else {
      // ---- stance baseline ----
      if (!f.onGround) {
        // airborne tuck
        p.lKnee = { x: 12, y: -52 }; p.lFoot = { x: 8, y: -40 };
        p.rKnee = { x: -8, y: -50 }; p.rFoot = { x: -16, y: -38 };
        p.lHand = { x: 24, y: -112 }; p.rHand = { x: -22, y: -114 };
      } else if (crouch) {
        crouchify(p);
      }

      // ---- per-state shaping ----
      if (st === 'idle') {
        const b = Math.sin(ft * 0.07) * 2;
        p.head.y -= b; p.neck.y -= b; p.chest.y -= b * 0.6;
        p.shoulder.y -= b * 0.6; p.lHand.y -= b * 0.5; p.rHand.y -= b * 0.5;
        p.lHand.x = 17; p.rHand.x = -13;
      } else if (st === 'walk') {
        const c = Math.sin(ft * 0.28);
        const lean = (f.walkDir || 0) * 5;
        p.chest.x += lean; p.neck.x += lean; p.head.x += lean * 1.1;
        p.lFoot.x = 16 + c * 14; p.lKnee.x = 11 + c * 8;
        p.rFoot.x = -16 - c * 14; p.rKnee.x = -10 - c * 8;
        p.lFoot.y = -Math.max(0, c) * 8;
        p.rFoot.y = -Math.max(0, -c) * 8;
        p.lHand.x = 17 - c * 9; p.rHand.x = -13 + c * 9;
      } else if (st === 'block') {
        // forearms raised guarding; lean slightly backward
        if (!crouch) { p.chest.x -= 5; p.neck.x -= 6; p.head.x -= 7; }
        p.lElbow = { x: 9 * 1, y: p.shoulder.y + 14 };
        p.lHand = { x: 13, y: p.head.y + 6 };
        p.rElbow = { x: 2, y: p.shoulder.y + 16 };
        p.rHand = { x: 7, y: p.head.y + 4 };
      } else if (st === 'jump') {
        // pose already tucked above; nothing more
      } else if (st === 'attack') {
        attackPose(p, f, mv, phase, mf, su, ac, re);
      } else if (st === 'special') {
        aura = 0.55;
        const k = (phase === 'startup') ? clamp(mf / Math.max(1, su), 0, 1) : 1;
        p.lFoot.x = 22; p.rFoot.x = -20;
        p.chest.x += k * 4; p.head.x += k * 2;
        p.lHand = { x: 16 + k * 16, y: -104 }; p.lElbow = { x: 10 + k * 8, y: -106 };
        p.rHand = { x: 8 + k * 10, y: -110 }; p.rElbow = { x: -2, y: -108 };
      } else if (st === 'super') {
        aura = 1;
        p.lFoot.x = 24; p.rFoot.x = -22;
        p.head.y -= 4; p.neck.x -= 2;
        p.lHand = { x: -4, y: -130 }; p.lElbow = { x: 4, y: -116 };
        p.rHand = { x: -16, y: -130 }; p.rElbow = { x: -8, y: -116 };
      } else if (st === 'hitstun') {
        const j = Math.sin(ft * 0.6) * 2;
        p.chest.x -= 10; p.neck.x -= 13; p.head.x -= 17 + j; p.head.y -= 2;
        p.lHand = { x: 0, y: -96 }; p.lElbow = { x: -4, y: -104 };
        p.rHand = { x: -22, y: -92 }; p.rElbow = { x: -14, y: -100 };
        p.lFoot.x = 10; p.rFoot.x = -20;
      } else {
        // intro / victory / fallback: relaxed idle bob
        const b = Math.sin(ft * 0.08) * 2;
        p.head.y -= b; p.chest.y -= b * 0.6;
        if (st === 'victory') { p.lHand = { x: 8, y: -150 }; p.lElbow = { x: 8, y: -124 }; }
      }
    }

    // ---- map local -> world (with optional KO rotation) ----
    const cos = Math.cos(rot), sin = Math.sin(rot);
    function W(j) {
      let lx = j.x, ly = j.y;
      if (rot) { const nx = lx * cos - ly * sin, ny = lx * sin + ly * cos; lx = nx; ly = ny; }
      return { x: f.x + dir * lx, y: f.y + ly };
    }
    const head = W(p.head), neck = W(p.neck), chest = W(p.chest), hip = W(p.hip);
    const sh = W(p.shoulder);
    const lEl = W(p.lElbow), lHa = W(p.lHand), rEl = W(p.rElbow), rHa = W(p.rHand);
    const lKn = W(p.lKnee), lFt = W(p.lFoot), rKn = W(p.rKnee), rFt = W(p.rFoot);

    const limbCol = flash ? '#ffffff' : colB;
    const rearCol = flash ? '#ffffff' : colA;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = flash ? '#ffffff' : glow;
    ctx.shadowBlur = flash ? 26 : (13 + aura * 24 + (phase === 'active' ? 6 : 0));

    // aura ring for special / super
    if (aura > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const cx = (sh.x + hip.x) / 2, cy = (sh.y + hip.y) / 2;
      const R = 70 + aura * 40 + Math.sin(ft * 0.3) * 6;
      const ag = ctx.createRadialGradient(cx, cy, 6, cx, cy, R);
      ag.addColorStop(0, rgba(glow, 0.35 * aura));
      ag.addColorStop(1, rgba(glow, 0));
      ctx.fillStyle = ag;
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.fill();
      ctx.restore();
    }

    // rear limbs (drawn first, dimmer)
    limb(ctx, hip, rKn, rFt, 9, rearCol, 0.7);
    limb(ctx, sh, rEl, rHa, 8, rearCol, 0.7);

    // torso (vertical gradient colA bottom -> colB top)
    ctx.globalAlpha = 1;
    const tg = ctx.createLinearGradient(0, neck.y, 0, hip.y);
    tg.addColorStop(0, flash ? '#ffffff' : colB);
    tg.addColorStop(1, flash ? '#ffffff' : colA);
    ctx.strokeStyle = tg;
    ctx.lineWidth = 20;
    ctx.beginPath();
    ctx.moveTo(hip.x, hip.y);
    ctx.lineTo(chest.x, chest.y);
    ctx.lineTo(neck.x, neck.y);
    ctx.stroke();

    // front limbs (brighter)
    limb(ctx, hip, lKn, lFt, 11, limbCol, 1);
    limb(ctx, sh, lEl, lHa, 9, limbCol, 1);

    // neck + head
    ctx.strokeStyle = limbCol;
    ctx.lineWidth = 7;
    ctx.globalAlpha = 1;
    ctx.beginPath(); ctx.moveTo(neck.x, neck.y); ctx.lineTo(head.x, head.y + p.headR * 0.6); ctx.stroke();

    const hg = ctx.createRadialGradient(head.x - 3, head.y - 3, 2, head.x, head.y, p.headR);
    hg.addColorStop(0, flash ? '#ffffff' : colB);
    hg.addColorStop(1, flash ? '#ffffff' : colA);
    ctx.fillStyle = hg;
    ctx.beginPath(); ctx.arc(head.x, head.y, p.headR, 0, TAU); ctx.fill();

    // held weapon (drawn last so it reads on top), follows the lead forearm
    if (f.char.weapon && st !== 'ko') {
      drawWeapon(ctx, f.char.weapon, lEl, lHa, colA, colB, glow, flash, phase === 'active');
    }

    ctx.restore();
  }

  // Draw a weapon extending from the lead hand along the forearm direction.
  // lEl/lHa are world-space lead elbow/hand; the blade points hand-ward and beyond.
  function drawWeapon(ctx, type, lEl, lHa, colA, colB, glow, flash, hot) {
    let vx = lHa.x - lEl.x, vy = lHa.y - lEl.y;
    const len = Math.hypot(vx, vy) || 1;
    vx /= len; vy /= len;                 // forearm unit (forward)
    const px = -vy, py = vx;              // perpendicular
    const metal = flash ? '#ffffff' : '#eef4ff';
    const accent = flash ? '#ffffff' : colB;
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.shadowColor = flash ? '#ffffff' : glow;
    ctx.shadowBlur = hot ? 22 : 12;
    const tip = (L) => ({ x: lHa.x + vx * L, y: lHa.y + vy * L });

    if (type === 'katana') {
      const t = tip(66);
      ctx.strokeStyle = '#23304d'; ctx.lineWidth = 6;        // guard
      ctx.beginPath(); ctx.moveTo(lHa.x + px * 7, lHa.y + py * 7); ctx.lineTo(lHa.x - px * 7, lHa.y - py * 7); ctx.stroke();
      ctx.strokeStyle = metal; ctx.lineWidth = 6;            // blade
      ctx.beginPath(); ctx.moveTo(lHa.x, lHa.y); ctx.lineTo(t.x, t.y); ctx.stroke();
      ctx.strokeStyle = accent; ctx.lineWidth = 2;           // edge glow
      ctx.beginPath(); ctx.moveTo(lHa.x, lHa.y); ctx.lineTo(t.x, t.y); ctx.stroke();
    } else if (type === 'glaive') {
      const mid = tip(78), t = tip(104);
      ctx.strokeStyle = '#3a2f22'; ctx.lineWidth = 5;        // shaft
      ctx.beginPath(); ctx.moveTo(lHa.x - vx * 26, lHa.y - vy * 26); ctx.lineTo(mid.x, mid.y); ctx.stroke();
      ctx.fillStyle = metal;                                  // blade head
      ctx.beginPath();
      ctx.moveTo(mid.x + px * 9, mid.y + py * 9);
      ctx.lineTo(t.x, t.y);
      ctx.lineTo(mid.x - px * 4, mid.y - py * 4);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = accent; ctx.lineWidth = 2; ctx.stroke();
    } else if (type === 'gun') {
      const t = tip(28);
      ctx.strokeStyle = '#2b3344'; ctx.lineWidth = 9;        // body
      ctx.beginPath(); ctx.moveTo(lHa.x, lHa.y); ctx.lineTo(t.x, t.y); ctx.stroke();
      ctx.strokeStyle = metal; ctx.lineWidth = 4;            // barrel highlight
      ctx.beginPath(); ctx.moveTo(lHa.x, lHa.y); ctx.lineTo(t.x, t.y); ctx.stroke();
      ctx.fillStyle = hot ? '#fff' : accent;                 // muzzle
      ctx.beginPath(); ctx.arc(t.x, t.y, hot ? 6 : 3, 0, TAU); ctx.fill();
    } else if (type === 'hammer') {
      const h = tip(44);                                      // haft end
      ctx.strokeStyle = '#3a2f22'; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(lHa.x, lHa.y); ctx.lineTo(h.x, h.y); ctx.stroke();
      ctx.fillStyle = metal;                                  // square head
      const a = 14, b = 9;
      ctx.beginPath();
      ctx.moveTo(h.x + px * a + vx * b, h.y + py * a + vy * b);
      ctx.lineTo(h.x - px * a + vx * b, h.y - py * a + vy * b);
      ctx.lineTo(h.x - px * a - vx * b, h.y - py * a - vy * b);
      ctx.lineTo(h.x + px * a - vx * b, h.y + py * a - vy * b);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = accent; ctx.lineWidth = 2; ctx.stroke();
    }
    ctx.restore();
  }

  function attackPose(p, f, mv, phase, mf, su, ac, re) {
    const name = (mv && mv.name) || 'light';
    const k = reachK(phase, mf, su, ac, re);
    if (name === 'light') {
      // fast straight jab — lead arm extends in facing dir at chest height (dx~46)
      p.lElbow = { x: 8 + k * 22, y: -110 };
      p.lHand = { x: 14 + k * 32, y: -108 };
      p.rElbow = { x: -10, y: -104 }; p.rHand = { x: -12, y: -100 };
      p.chest.x += k * 3; p.neck.x += k * 2;
    } else if (name === 'heavy') {
      // big hook: wind-up on startup, full extension on active (dx~54)
      if (phase === 'startup') {
        const w = clamp(mf / Math.max(1, su), 0, 1);
        p.lElbow = { x: -2 - w * 8, y: -104 };
        p.lHand = { x: 6 - w * 18, y: -98 - w * 8 };
        p.chest.x -= w * 5; p.neck.x -= w * 4; p.head.x -= w * 3;
      } else {
        const e = (phase === 'active') ? 1 : clamp(1 - (mf - su - ac) / Math.max(1, re), 0, 1);
        p.lElbow = { x: 10 + e * 18, y: -112 };
        p.lHand = { x: 18 + e * 36, y: -110 - Math.sin(e * Math.PI) * 6 };
        p.chest.x += e * 6; p.neck.x += e * 4; p.head.x += e * 3;
      }
      p.rHand = { x: -14, y: -96 }; p.rElbow = { x: -8, y: -102 };
    } else if (name === 'kick') {
      // lead leg extends forward mid-height, full on active (dx~64, y mid -78)
      p.lKnee = { x: 14 + k * 24, y: -72 };
      p.lFoot = { x: 20 + k * 44, y: -78 };
      p.rKnee = { x: -8, y: -32 }; p.rFoot = { x: -16, y: 0 };
      p.chest.x -= k * 4; p.neck.x -= k * 5; p.head.x -= k * 5;
      p.lHand = { x: -2, y: -94 }; p.rHand = { x: -20, y: -98 };
    } else if (name === 'crouchKick') {
      crouchify(p);
      // low sweep (dx~58, low)
      p.lKnee = { x: 18 + k * 18, y: -22 };
      p.lFoot = { x: 24 + k * 34, y: -10 };
      p.rKnee = { x: -10, y: -20 }; p.rFoot = { x: -16, y: 0 };
      p.lHand = { x: 4, y: -58 }; p.rHand = { x: -14, y: -60 };
    } else if (name === 'jump') {
      // air normal: lead leg/arm strike down-forward (dx~36)
      p.lKnee = { x: 18 + k * 16, y: -56 };
      p.lFoot = { x: 24 + k * 18, y: -50 };
      p.lHand = { x: 26 + k * 12, y: -98 }; p.lElbow = { x: 16, y: -104 };
      p.rHand = { x: -20, y: -116 };
    } else {
      // unknown normal: generic jab
      p.lHand = { x: 14 + k * 30, y: -108 }; p.lElbow = { x: 10 + k * 18, y: -110 };
    }
  }

  function limb(ctx, a, b, c, w, col, alpha) {
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = col;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  /* ---------------------------------------------------------------- projectile */
  function drawProjectile(ctx, p, t) {
    if (!p) return;
    const col = p.color || '#00e5ff';
    const rx = (p.w || 24) / 2, ry = (p.h || 24) / 2;
    const d = (p.dir < 0) ? -1 : 1;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // additive halo
    const R = Math.max(rx, ry) * 2.4;
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, R);
    g.addColorStop(0, rgba(col, 0.9));
    g.addColorStop(0.4, rgba(col, 0.45));
    g.addColorStop(1, rgba(col, 0));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(p.x, p.y, R, 0, TAU); ctx.fill();

    // trailing streak opposite travel direction
    for (let i = 1; i <= 4; i++) {
      const s = 1 - i * 0.18;
      if (s <= 0) break;
      ctx.globalAlpha = 0.28 * (1 - i / 5);
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.ellipse(p.x - d * i * rx * 0.85, p.y, rx * s, ry * s, 0, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // body + bright core
    ctx.shadowColor = col;
    ctx.shadowBlur = 20;
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.ellipse(p.x, p.y, rx, ry, 0, 0, TAU); ctx.fill();

    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.ellipse(p.x, p.y, rx * 0.45, ry * 0.45, 0, 0, TAU); ctx.fill();

    ctx.restore();
  }

  NC.Render = {
    drawBackground: drawBackground,
    drawFloor: drawFloor,
    drawFighter: drawFighter,
    drawProjectile: drawProjectile
  };
})();
