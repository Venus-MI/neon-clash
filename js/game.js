/* NÉON CLASH — orchestrator: fixed 60 Hz loop, screen state machine, round flow,
 * hit/projectile/super resolution, camera, and the `world` facade that fighters call into.
 * Depends on (all guarded so the game still runs if a module is a stub):
 *   NC.Input  .init(canvas) .getPlayerInput(i) .consumePause() .setTouchVisible(b)
 *   NC.AI     .create(diff) -> { getInput(self, opp, world, projectiles) }
 *   NC.Render .drawBackground(ctx,stage,t) .drawFloor(ctx,stage,t)
 *             .drawFighter(ctx,fighter,t) .drawProjectile(ctx,p,t)
 *   NC.FX     .reset() .update(dt) .draw(ctx) .drawFlash(ctx,w,h) .getShake()
 *             .hitSpark(x,y,color,big) .ring(x,y,color) .trail(x,y,color)
 *             .flash(color,alpha) .shake(amt) .emit(type,x,y,dir)
 *   NC.Audio  .init() .unlock() .sfx(name) .music(name|null) .setMusicVol(v) .setSfxVol(v)
 *   NC.Net    .isActive() .isHost() .getRemoteInput() .sendInput(i) .sendState(s) .getState()
 *   NC.UI     .init(game) .showScreen(name) .drawHUD(ctx,game) .setNetStatus(t,cls) */
(function () {
  'use strict';
  const NC = window.NC;
  const C = NC.CONFIG;
  const STEP_MS = 1000 / C.FPS;

  const Game = {
    ctx: null, canvas: null,
    app: 'menu',            // menu | fight | pause | result (DOM screen names mirror this)
    mode: 'solo',           // solo | local | online
    difficulty: 1,
    stage: NC.STAGES[0],
    fighters: [],
    projectiles: [],
    ai: null,
    round: 1, scores: [0, 0],
    roundsToWin: C.roundsToWin, roundTime: C.roundTime, timer: C.roundTime,
    phase: 'intro',         // intro | fight | roundEnd | matchEnd
    phaseTimer: 0,
    hitstop: 0, slowmo: 0, _slowParity: false,
    camera: { x: 640, zoom: 1, shakeX: 0, shakeY: 0 },
    announce: { text: '', sub: '', t: 0, life: 0 },
    paused: false,
    settings: { shake: true, musicVol: 0.55, sfxVol: 0.8 },
    world: null,

    init() {
      this.canvas = document.getElementById('game');
      this.ctx = this.canvas.getContext('2d');
      this._buildWorld();
      if (NC.Input) NC.Input.init(this.canvas);
      if (NC.Audio) NC.Audio.init();
      if (NC.UI) NC.UI.init(this);
      if (NC.FX) NC.FX.reset();
      this.app = 'menu';
      if (NC.UI) NC.UI.showScreen('menu');
      if (NC.Audio) NC.Audio.music('menu');
      this._last = performance.now();
      requestAnimationFrame(this._frame.bind(this));
    },

    /* ---------- world facade fighters call into ---------- */
    _buildWorld() {
      const g = this;
      this.world = {
        spawnProjectile(cfg) { g.projectiles.push(g._mkProjectile(cfg)); },
        shock(cfg) { g._resolveShock(cfg); },
        flash(color, alpha) { if (NC.FX) NC.FX.flash(color, alpha); },
        shake(amt) { if (g.settings.shake && NC.FX) NC.FX.shake(amt); },
        sfx(name) { if (NC.Audio) NC.Audio.sfx(name); },
        hitstop(frames) { g.hitstop = Math.max(g.hitstop, frames | 0); },
        emit(type, x, y, dir) { if (NC.FX) NC.FX.emit(type, x, y, dir); }
      };
    },

    _mkProjectile(cfg) {
      return {
        owner: cfg.owner, side: cfg.side, x: cfg.x, y: cfg.y, dir: cfg.dir,
        speed: cfg.speed, w: cfg.w, h: cfg.h, damage: cfg.damage, life: cfg.life,
        color: cfg.color, hits: cfg.hits || 1, knockback: cfg.knockback, lift: cfg.lift || 0,
        hitstun: cfg.hitstun, blockstun: cfg.blockstun, type: cfg.type, kind: cfg.kind || 'normal',
        delay: cfg.delay || 0, dead: false, age: 0
      };
    },

    /* ---------- menu-driven entry points (called by NC.UI) ---------- */
    beginMode(mode) { this.mode = mode; },
    setDifficulty(d) { this.difficulty = d; },

    // Gate every fresh match (solo/local) behind a quick controls tutorial.
    // Skipped for rematches (opts.skipTutorial) and online (timing must stay in sync).
    startMatch(opts) {
      const mode = opts.mode || this.mode;
      if (!opts.skipTutorial && mode !== 'online' && NC.UI && NC.UI.showTutorial) {
        this._pendingStart = opts;
        this.app = 'tutorial'; this.paused = false;
        this.fighters = []; this.projectiles = [];
        document.body.classList.add('in-fight');
        NC.UI.showTutorial(mode);
        return;
      }
      this._doStartMatch(opts);
    },

    dismissTutorial() {
      if (this.app !== 'tutorial') return;
      const opts = this._pendingStart; this._pendingStart = null;
      if (opts) this._doStartMatch(opts); else this.quitToMenu();
    },

    _doStartMatch(opts) {
      this.mode = opts.mode || this.mode;
      this.difficulty = (opts.difficulty != null) ? opts.difficulty : this.difficulty;
      this.stage = opts.stage || NC.pick(NC.STAGES);
      const p1 = opts.chars[0], p2 = opts.chars[1];
      this.fighters = [new NC.Fighter(p1, 'left', 0), new NC.Fighter(p2, 'right', 1)];
      this.ai = (this.mode === 'solo') ? (NC.AI && NC.AI.create(this.difficulty)) : null;
      this.projectiles = [];
      this.scores = [0, 0]; this.round = 1;
      this.roundsToWin = opts.roundsToWin || C.roundsToWin;
      this.roundTime = opts.roundTime || C.roundTime;
      this.app = 'fight'; this.paused = false;
      document.body.classList.add('in-fight');
      if (NC.Input) NC.Input.setTouchVisible(true);
      if (NC.UI) NC.UI.showScreen(null);
      if (NC.Audio) { NC.Audio.unlock(); NC.Audio.music('fight'); }
      this._newRound(true);
    },

    // Guest side of an online match: build the same fighters, then render host snapshots.
    startOnlineGuest(opts) {
      this.mode = 'online';
      this.stage = opts.stage || NC.STAGES[0];
      this.fighters = [new NC.Fighter(opts.chars[0], 'left', 0), new NC.Fighter(opts.chars[1], 'right', 1)];
      this.ai = null; this.projectiles = [];
      this.scores = [0, 0]; this.round = 1;
      this.roundsToWin = opts.roundsToWin || C.roundsToWin;
      this.roundTime = opts.roundTime || C.roundTime;
      this.timer = this.roundTime;
      this.phase = 'intro'; this.phaseTimer = C.introFrames;
      this.app = 'fight'; this.paused = false;
      document.body.classList.add('in-fight');
      if (NC.Input) NC.Input.setTouchVisible(true);
      if (NC.UI) NC.UI.showScreen(null);
      if (NC.Audio) { NC.Audio.unlock(); NC.Audio.music('fight'); }
    },

    _newRound(first) {
      const f0 = this.fighters[0], f1 = this.fighters[1];
      f0.reset(460, 1); f1.reset(820, -1);
      this.projectiles = [];
      this.timer = this.roundTime;
      this.phase = 'intro'; this.phaseTimer = C.introFrames;
      this.hitstop = 0; this.slowmo = 0;
      this.camera.x = 640; this.camera.zoom = 1;
      this._announce('MANCHE ' + this.round, 'PRÊT ?');
      if (NC.Audio) NC.Audio.sfx('round');
    },

    _announce(text, sub) { this.announce = { text: text, sub: sub || '', t: 0, life: 90 }; },

    /* ---------- main loop ---------- */
    _frame(now) {
      let acc = now - this._last; this._last = now;
      if (acc > 250) acc = 250;                  // avoid spiral after tab-out
      this._acc = (this._acc || 0) + acc;
      let steps = 0;
      while (this._acc >= STEP_MS && steps < 6) { this.step(); this._acc -= STEP_MS; steps++; }
      this.render();
      requestAnimationFrame(this._frame.bind(this));
    },

    step() {
      if (NC.FX) NC.FX.update(1);
      if (this.app !== 'fight') return;
      // Drain the pause edge every frame so Escape toggles both ways and the flag can't leak.
      if (NC.Input && NC.Input.consumePause()) { this.togglePause(); return; }
      if (this.paused) return;

      if (this.announce.life > 0) { this.announce.t++; this.announce.life--; }

      // online guest just applies host state
      if (this.mode === 'online' && NC.Net && NC.Net.isActive() && !NC.Net.isHost()) {
        const s = NC.Net.getState(); if (s) this._applySnapshot(s);
        const li = this._inputFor(1);
        NC.Net.sendInput(li);
        this._updateCamera();
        return;
      }

      if (this.slowmo > 0) {
        this.slowmo--; this._slowParity = !this._slowParity;
        if (this._slowParity) { this._updateCamera(); return; }
      }
      if (this.hitstop > 0) { this.hitstop--; this._updateCamera(); return; }

      this.simulate(1);
      this._updateCamera();

      if (this.mode === 'online' && NC.Net && NC.Net.isActive() && NC.Net.isHost()) {
        NC.Net.sendState(this._snapshot());
      }
    },

    simulate(dt) {
      const f0 = this.fighters[0], f1 = this.fighters[1];

      if (this.phase === 'intro') {
        if (this.phaseTimer <= 0) {
          this.phase = 'fight'; f0.state = 'idle'; f1.state = 'idle';
          this._announce('COMBAT !', ''); if (NC.Audio) NC.Audio.sfx('fight');
        } else { this.phaseTimer -= dt; }
        return;
      }

      if (this.phase === 'roundEnd' || this.phase === 'matchEnd') {
        const in0 = NC.emptyInput(), in1 = NC.emptyInput();
        f0.update(dt, in0, f1, this.world); f1.update(dt, in1, f0, this.world);
        this._updateProjectiles(dt);
        this.phaseTimer -= dt;
        if (this.phase === 'roundEnd' && this.phaseTimer <= 0) this._afterRound();
        return;
      }

      // ---- live fight ----
      this.timer -= dt / C.FPS;
      const i0 = this._inputFor(0), i1 = this._inputFor(1);
      f0.update(dt, i0, f1, this.world);
      f1.update(dt, i1, f0, this.world);

      this._separate(f0, f1);
      this._resolveHits();
      this._updateProjectiles(dt);

      if (f0.health <= 0 || f1.health <= 0) {
        const w = f1.health <= 0 && f0.health > 0 ? 0 : (f0.health <= 0 && f1.health > 0 ? 1 : -1);
        this._endRound(w, 'ko');
      } else if (this.timer <= 0) {
        this.timer = 0;
        const w = f0.health > f1.health ? 0 : (f1.health > f0.health ? 1 : -1);
        this._endRound(w, 'time');
      }
    },

    _inputFor(seat) {
      // seat 0 = left fighter, seat 1 = right fighter
      if (this.mode === 'solo' && seat === 1) {
        if (this.ai) return this.ai.getInput(this.fighters[1], this.fighters[0], this.world, this.projectiles);
        return NC.emptyInput();
      }
      if (this.mode === 'online' && NC.Net && NC.Net.isActive()) {
        // host: seat0 local, seat1 from remote guest
        if (NC.Net.isHost()) {
          return seat === 0 ? this._inputFor_local(0) : (NC.Net.getRemoteInput() || NC.emptyInput());
        }
      }
      return this._inputFor_local(seat);
    },
    _inputFor_local(seat) {
      return (NC.Input && NC.Input.getPlayerInput(seat)) || NC.emptyInput();
    },

    _separate(a, b) {
      const minDist = C.bodyWidth * 0.86;
      const d = b.x - a.x;
      const overlap = minDist - Math.abs(d);
      if (overlap > 0) {
        const push = (overlap / 2) * 0.6 + C.pushSpeed * 0.0;
        const dir = d >= 0 ? 1 : -1;
        a.x -= dir * (overlap / 2); b.x += dir * (overlap / 2);
        a.x = NC.clamp(a.x, C.leftBound, C.rightBound);
        b.x = NC.clamp(b.x, C.leftBound, C.rightBound);
      }
    },

    /* ---------- combat resolution ---------- */
    _resolveHits() {
      this._tryHit(this.fighters[0], this.fighters[1]);
      this._tryHit(this.fighters[1], this.fighters[0]);
    },
    _tryHit(att, def) {
      const hb = att.getActiveHitbox(); if (!hb) return;
      const hurt = def.getHurtbox();
      if (!NC.aabb(hb, hurt)) return;
      const cx = (Math.max(hb.x, hurt.x) + Math.min(hb.x + hb.w, hurt.x + hurt.w)) / 2;
      const cy = (Math.max(hb.y, hurt.y) + Math.min(hb.y + hb.h, hurt.y + hurt.h)) / 2;
      this._applyDamage(att, def, hb.move, cx, cy, false);
      att.attackConnected = true;
    },

    // shared by normals, dash, projectiles, shock
    _applyDamage(att, def, move, cx, cy, fromProjectile) {
      const fromDir = (def.x >= att.x) ? 1 : -1;
      const combo = att.combo.count;
      const prorate = Math.max(0.5, 1 - 0.08 * combo);
      const hit = {
        damage: Math.max(1, Math.round((move.damage || 0) * prorate)),
        chip: move.chip || 1, knockback: move.knockback || 5, lift: move.lift || 0,
        hitstun: move.hitstun || 16, blockstun: move.blockstun || 10,
        type: move.type || NC.HIT.HIGH, fromDir: fromDir, unblockable: !!move.unblockable
      };
      const res = def.takeHit(hit, this.world);
      if (!res.hit) return res;

      if (res.armored) {
        if (NC.FX) NC.FX.hitSpark(cx, cy, '#fff', false);
        if (NC.Audio) NC.Audio.sfx('clash');
        att.addMeter((move.meterGain || 6) * 0.4);
        return res;
      }
      if (res.blocked) {
        if (NC.FX) { NC.FX.hitSpark(cx, cy, '#bfeaff', false); if (this.settings.shake) NC.FX.shake(2); }
        if (NC.Audio) NC.Audio.sfx('block');
        att.addMeter((move.meterGain || 6) * 0.5);
        def.addMeter((move.meterGain || 6) * 0.6);
        att.combo.count = 0;
        return res;
      }
      // clean hit
      att.combo.count++; att.combo.timer = C.comboDecay;
      const heavy = hit.damage >= 10;
      if (NC.FX) { NC.FX.hitSpark(cx, cy, att.char.glow, heavy); if (this.settings.shake) NC.FX.shake(heavy ? 7 : 4); }
      if (NC.Audio) NC.Audio.sfx(heavy ? 'hitHeavy' : 'hit');
      this.hitstop = Math.max(this.hitstop, move.hitstop || 5);
      att.addMeter(move.meterGain || 8); def.addMeter((move.meterGain || 8) * 0.4);
      if (res.ko) this._onKO(att, def);
      return res;
    },

    _updateProjectiles(dt) {
      const list = this.projectiles;
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        if (p.delay > 0) { p.delay -= dt; continue; }
        p.age += dt;
        p.x += p.dir * p.speed * dt; p.life -= dt;
        if (NC.FX) NC.FX.trail(p.x, p.y, p.color);
        if (p.life <= 0 || p.x < -60 || p.x > C.VIEW_W + 60) { p.dead = true; continue; }

        const def = this.fighters.find(f => f.side !== p.side);
        const att = this.fighters.find(f => f.side === p.side);
        if (!def || !att) continue;
        const pbox = { x: p.x - p.w / 2, y: p.y - p.h / 2, w: p.w, h: p.h };
        if (def.state !== 'ko' && NC.aabb(pbox, def.getHurtbox())) {
          this._applyDamage(att, def, p, p.x, p.y, true);
          p.hits -= 1;
          if (p.hits <= 0) p.dead = true;
        }
      }
      // opposing projectiles cancel on contact
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const a = list[i], b = list[j];
          if (a.dead || b.dead || a.side === b.side || a.delay > 0 || b.delay > 0) continue;
          if (NC.aabb({ x: a.x - a.w / 2, y: a.y - a.h / 2, w: a.w, h: a.h },
            { x: b.x - b.w / 2, y: b.y - b.h / 2, w: b.w, h: b.h })) {
            if (a.kind !== 'super') a.dead = true;
            if (b.kind !== 'super') b.dead = true;
            if (NC.FX) NC.FX.hitSpark((a.x + b.x) / 2, (a.y + b.y) / 2, '#fff', true);
            if (NC.Audio) NC.Audio.sfx('clash');
          }
        }
      }
      this.projectiles = list.filter(p => !p.dead);
    },

    _resolveShock(cfg) {
      const att = this.fighters.find(f => f.side === cfg.side);
      const def = this.fighters.find(f => f.side !== cfg.side);
      if (NC.FX) NC.FX.ring(cfg.x, C.groundY - 30, cfg.color);
      if (!att || !def || def.state === 'ko') return;
      const dist = Math.abs(def.x - cfg.x);
      const ok = dist <= cfg.range && (!cfg.grounded || def.onGround);
      if (!ok) return;
      this._applyDamage(att, def, {
        damage: cfg.damage, chip: 4, knockback: cfg.knockback, lift: -6,
        hitstun: 28, blockstun: 16, type: NC.HIT.HIGH, meterGain: 0
      }, def.x, def.y - 80, false);
    },

    _onKO(winner, loser) {
      if (NC.Audio) NC.Audio.sfx('ko');
      if (NC.FX) { NC.FX.flash('#fff', 0.5); if (this.settings.shake) NC.FX.shake(12); }
      this.slowmo = C.koSlowmoFrames;
    },

    _endRound(winnerIdx, reason) {
      if (this.phase !== 'fight') return;
      this.phase = 'roundEnd'; this.phaseTimer = 150;
      if (winnerIdx >= 0) {
        this.scores[winnerIdx]++;
        const w = this.fighters[winnerIdx], l = this.fighters[1 - winnerIdx];
        if (l.state !== 'ko') { l.state = 'ko'; l.stun = 99999; l.vy = -6; l.onGround = false; l.vx = (l.x < w.x ? -1 : 1) * 7; }
        const perfect = w.health >= w.maxHealth;
        this._announce(reason === 'time' ? 'TEMPS' : (perfect ? 'PERFECT' : 'K.O.'),
          (reason === 'time' ? '' : w.char.name + ' gagne la manche'));
      } else {
        this._announce('ÉGALITÉ', 'Manche rejouée');
      }
    },

    _afterRound() {
      if (this.scores[0] >= this.roundsToWin || this.scores[1] >= this.roundsToWin) {
        this._endMatch();
      } else {
        if (this.scores[0] === this.scores[1] && this.announce.text === 'ÉGALITÉ') { /* replay, no inc */ }
        else this.round++;
        this._newRound(false);
      }
    },

    _endMatch() {
      this.phase = 'matchEnd'; this.app = 'result';
      const wIdx = this.scores[0] > this.scores[1] ? 0 : 1;
      const w = this.fighters[wIdx];
      w.state = 'victory';
      document.body.classList.remove('in-fight');
      if (NC.Input) NC.Input.setTouchVisible(false);
      if (NC.Audio) NC.Audio.sfx('win');
      if (NC.UI) NC.UI.showResult(w.char.name, this.scores, wIdx, this.mode);
    },

    /* ---------- pause / flow control (called by UI) ---------- */
    togglePause() {
      if (this.app !== 'fight') return;
      this.paused = !this.paused;
      if (NC.UI) NC.UI.showScreen(this.paused ? 'pause' : null);
      if (NC.Audio) NC.Audio.music(this.paused ? 'menu' : 'fight');
    },
    resume() { if (this.paused) this.togglePause(); },
    rematch() {
      this.paused = false;
      if (NC.UI) NC.UI.showScreen(null);
      const chars = [this.fighters[0].char.id, this.fighters[1].char.id];
      this.startMatch({ mode: this.mode, difficulty: this.difficulty, stage: this.stage,
        chars: chars, roundsToWin: this.roundsToWin, roundTime: this.roundTime, skipTutorial: true });
    },
    quitToMenu() {
      this.paused = false; this.app = 'menu';
      document.body.classList.remove('in-fight');
      this.fighters = []; this.projectiles = [];
      if (NC.Input) NC.Input.setTouchVisible(false);
      if (NC.UI) NC.UI.showScreen('menu');
      if (NC.Audio) NC.Audio.music('menu');
    },

    /* ---------- camera ---------- */
    _updateCamera() {
      const f0 = this.fighters[0], f1 = this.fighters[1];
      const cam = this.camera;
      if (!f0 || !f1) return;
      const midX = (f0.x + f1.x) / 2;
      const dist = Math.abs(f0.x - f1.x);
      let zoom = NC.clamp(560 / (dist + 280), 1.0, 1.2);
      if (this.phase === 'roundEnd') zoom = Math.min(1.25, zoom * 1.12);
      cam.x = NC.lerp(cam.x, NC.clamp(midX, 480, 800), 0.12);
      cam.zoom = NC.lerp(cam.zoom, zoom, 0.07);
      const sh = (NC.FX && NC.FX.getShake) ? NC.FX.getShake() : { x: 0, y: 0 };
      cam.shakeX = sh.x; cam.shakeY = sh.y;
    },

    /* ---------- rendering ---------- */
    render() {
      const ctx = this.ctx; if (!ctx) return;
      const t = (this._tclock = (this._tclock || 0) + 1);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, C.VIEW_W, C.VIEW_H);

      const drawArena = this.fighters.length === 2 &&
        (this.app === 'fight' || this.app === 'result');

      if (NC.Render) NC.Render.drawBackground(ctx, this.stage, t);

      if (drawArena) {
        const cam = this.camera;
        ctx.save();
        ctx.translate(640 + cam.shakeX, 420 + cam.shakeY);
        ctx.scale(cam.zoom, cam.zoom);
        ctx.translate(-cam.x, -470);
        if (NC.Render) NC.Render.drawFloor(ctx, this.stage, t);
        this._drawShadows(ctx);
        // draw the further fighter first for a touch of depth
        const order = this.fighters[0].x <= this.fighters[1].x ? [1, 0] : [0, 1];
        if (NC.Render) {
          NC.Render.drawFighter(ctx, this.fighters[order[0]], t);
          NC.Render.drawFighter(ctx, this.fighters[order[1]], t);
          for (const p of this.projectiles) if (p.delay <= 0) NC.Render.drawProjectile(ctx, p, t);
        }
        if (NC.FX) NC.FX.draw(ctx);
        ctx.restore();
      }

      if (NC.FX) NC.FX.drawFlash(ctx, C.VIEW_W, C.VIEW_H);
      if (drawArena && NC.UI) NC.UI.drawHUD(ctx, this);
    },

    _drawShadows(ctx) {
      ctx.save();
      ctx.globalAlpha = 0.32; ctx.fillStyle = '#000';
      for (const f of this.fighters) {
        const air = NC.clamp((C.groundY - f.y) / 220, 0, 1);
        const w = (C.bodyWidth * 0.9) * (1 - air * 0.5);
        ctx.beginPath();
        ctx.ellipse(f.x, C.groundY + 4, w, 9 * (1 - air * 0.4), 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    },

    /* ---------- settings ---------- */
    applySettings(s) {
      Object.assign(this.settings, s);
      if (NC.Audio) { NC.Audio.setMusicVol(this.settings.musicVol); NC.Audio.setSfxVol(this.settings.sfxVol); }
    },

    /* ---------- online snapshot (best-effort, experimental) ---------- */
    _snapshot() {
      const sf = f => ({
        x: Math.round(f.x), y: Math.round(f.y), vx: f.vx, vy: f.vy, fa: f.facing,
        st: f.state, hp: f.health, mt: Math.round(f.meter), og: f.onGround ? 1 : 0,
        cr: f.crouching ? 1 : 0, bl: f.blocking ? 1 : 0, hf: f.hitFlash,
        mv: f.move ? { n: f.move.name || (f.move.kind), k: f.move.kind, f: f.moveFrame, ph: f.movePhase } : null,
        cc: f.combo.count
      });
      return {
        f: [sf(this.fighters[0]), sf(this.fighters[1])],
        p: this.projectiles.filter(p => p.delay <= 0).map(p => ({ x: p.x | 0, y: p.y | 0, w: p.w, h: p.h, c: p.color })),
        tm: this.timer, sc: this.scores, rd: this.round, ph: this.phase, pt: this.phaseTimer,
        an: this.announce
      };
    },
    _applySnapshot(s) {
      if (!s || !s.f || this.fighters.length !== 2) return;
      for (let i = 0; i < 2; i++) {
        const f = this.fighters[i], d = s.f[i];
        f.x = d.x; f.y = d.y; f.vx = d.vx; f.vy = d.vy; f.facing = d.fa;
        f.state = d.st; f.health = d.hp; f.meter = d.mt; f.onGround = !!d.og;
        f.crouching = !!d.cr; f.blocking = !!d.bl; f.hitFlash = d.hf; f.combo.count = d.cc;
        if (d.mv) {
          const base = NC.MOVES[d.mv.n] || {};
          f.move = Object.assign({}, base, { kind: d.mv.k, name: d.mv.n });
          f.moveFrame = d.mv.f; f.movePhase = d.mv.ph;
        } else { f.move = null; f.movePhase = ''; }
      }
      this.projectiles = (s.p || []).map(p => ({ x: p.x, y: p.y, w: p.w, h: p.h, color: p.c, delay: 0, dir: 1, age: 0 }));
      this.timer = s.tm; this.scores = s.sc; this.round = s.rd; this.phase = s.ph;
      this.phaseTimer = s.pt; if (s.an) this.announce = s.an;
    }
  };

  NC.Game = Game;
})();
