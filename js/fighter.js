/* NÉON CLASH — Fighter: state machine, physics, hitboxes, blocking, specials & supers.
 * Pure simulation: no rendering. Side-effects go through the `world` object passed to update()
 * (provided by game.js): world.spawnProjectile, world.shock, world.flash, world.shake,
 * world.sfx, world.hitstop, world.emit. Hit RESOLUTION (hitbox vs hurtbox, meter, combos)
 * lives in game.js; this file only exposes getActiveHitbox/getHurtbox/takeHit. */
(function () {
  'use strict';
  const NC = window.NC;
  const C = NC.CONFIG;
  const HIT = NC.HIT;

  function Fighter(charId, side, playerIndex) {
    this.char = NC.getChar(charId);
    this.id = side;                 // 'left' | 'right' (unique within a match)
    this.side = side;
    this.playerIndex = playerIndex; // 0 | 1 (input source / net seat)
    this.maxHealth = this.char.maxHealth;
    this.meter = 0;
    this.combo = { count: 0, timer: 0 };
    this.reset(side === 'left' ? 460 : 820, side === 'left' ? 1 : -1);
  }

  Fighter.prototype.reset = function (x, facing) {
    this.x = x; this.y = C.groundY;
    this.vx = 0; this.vy = 0;
    this.facing = facing;
    this.onGround = true;
    this.health = this.maxHealth;
    this.meter = 0;
    this.state = 'intro';
    this.move = null; this.moveFrame = 0; this.movePhase = '';
    this.stun = 0; this.hitFlash = 0;
    this.crouching = false; this.blocking = false;
    this.armor = 0; this.airAttackUsed = false;
    this.walkDir = 0; this.attackConnected = false;
    this.combo.count = 0; this.combo.timer = 0;
    this.t = 0; this._input = null;
  };

  Fighter.prototype.addMeter = function (n) {
    this.meter = NC.clamp(this.meter + n, 0, C.meterMax);
  };
  Fighter.prototype.getCombo = function () { return this.combo.count; };

  Fighter.prototype._height = function () { return this.crouching ? C.crouchHeight : C.standHeight; };

  Fighter.prototype.getHurtbox = function () {
    if (this.state === 'ko') {
      // lying down: short wide box
      return { x: this.x - C.bodyWidth * 0.8, y: this.y - 40, w: C.bodyWidth * 1.6, h: 40 };
    }
    const h = this._height();
    return { x: this.x - C.bodyWidth / 2, y: this.y - h, w: C.bodyWidth, h: h };
  };

  Fighter.prototype.getActiveHitbox = function () {
    const m = this.move;
    if (!m || this.attackConnected) return null;
    const inActive = this.moveFrame >= m.startup && this.moveFrame < m.startup + m.active;
    if (!inActive) return null;
    if (m.kind === 'normal') {
      const hb = m.hitbox;
      // Weapon users reach further: scale the forward offset + width by the character's reachMul.
      const rm = this.char.reachMul || 1;
      const w = hb.w * rm, dx = hb.dx * rm;
      return { x: this.x + this.facing * dx - w / 2, y: this.y + hb.dy - hb.h / 2, w: w, h: hb.h, move: m };
    }
    if (m.kind === 'special' && m.dash) {
      const h = this._height();
      return { x: this.x - C.bodyWidth / 2 - 8, y: this.y - h, w: C.bodyWidth + 16, h: h, move: m };
    }
    return null; // projectile / super-projectile carry their own hitbox as entities
  };

  Fighter.prototype._isFree = function () {
    return this.state !== 'ko' && this.state !== 'intro' && this.state !== 'victory' &&
      this.stun <= 0 && !this.move;
  };

  /* ----------------- main step ----------------- */
  Fighter.prototype.update = function (dt, input, opp, world) {
    this.t += dt;
    this._input = input;
    if (this.combo.timer > 0) { this.combo.timer -= dt; if (this.combo.timer <= 0) this.combo.count = 0; }
    if (this.hitFlash > 0) this.hitFlash -= dt;

    if (this.state === 'ko') { this._physics(dt, world); return; }
    if (this.state === 'intro' || this.state === 'victory') { this.vx = NC.approach(this.vx, 0, 1); this._physics(dt, world); return; }

    if (this._isFreeFacing()) this.facing = (opp.x >= this.x) ? 1 : -1;

    if (this.stun > 0) {
      this.stun -= dt;
      this._physics(dt, world);
      if (this.stun <= 0 && this.onGround) { this.state = 'idle'; this.vx = 0; }
      return;
    }

    if (this.move) { this._advanceMove(dt, world, opp); this._physics(dt, world); return; }

    this._handleInput(input, opp, world);
    this._physics(dt, world);
  };

  Fighter.prototype._isFreeFacing = function () {
    return this.onGround && !this.move && this.stun <= 0 &&
      this.state !== 'ko' && this.state !== 'intro' && this.state !== 'victory';
  };

  Fighter.prototype._handleInput = function (input, opp, world) {
    const back = (this.facing > 0) ? input.left : input.right;
    const fwd = (this.facing > 0) ? input.right : input.left;

    if (!this.onGround) {
      // air control + a single air normal
      if (fwd) this.vx = NC.approach(this.vx, this.facing * this.char.walkSpeed * 0.65, 0.45);
      else if (back) this.vx = NC.approach(this.vx, -this.facing * this.char.walkSpeed * 0.55, 0.45);
      if (!this.airAttackUsed && (input.light_p || input.heavy_p || input.kick_p)) {
        this.airAttackUsed = true; this._startNormal('jump');
      } else if (input.special_p) {
        this.airAttackUsed = true; this._startSpecial(world, opp);
      }
      return;
    }

    // grounded attacks (edge-triggered)
    if (input.special_p) { this._startSpecial(world, opp); return; }
    if (input.heavy_p) { this._startNormal('heavy'); return; }
    if (input.kick_p) { this._startNormal(input.down ? 'crouchKick' : 'kick'); return; }
    if (input.light_p) { this._startNormal('light'); return; }

    // jump
    if (input.up_p) {
      this.vy = -this.char.jumpForce; this.onGround = false; this.airAttackUsed = false;
      this.state = 'jump'; this.crouching = false; this.blocking = false;
      if (fwd) this.vx = this.facing * this.char.walkSpeed * 0.8;
      else if (back) this.vx = -this.facing * this.char.walkSpeed * 0.7;
      world && world.emit && world.emit('dust', this.x, this.y, 0);
      return;
    }

    // stance
    this.crouching = !!input.down;
    this.blocking = back && !fwd;

    if (this.crouching) {
      this.vx = NC.approach(this.vx, 0, 1.4); this.walkDir = 0;
      this.state = this.blocking ? 'block' : 'crouch';
    } else if (fwd) {
      this.vx = this.facing * this.char.walkSpeed; this.walkDir = 1; this.state = 'walk';
    } else if (back) {
      this.vx = -this.facing * this.char.backSpeed; this.walkDir = -1; this.state = 'block'; this.blocking = true;
    } else {
      this.vx = NC.approach(this.vx, 0, 1.6); this.walkDir = 0; this.state = 'idle';
    }
  };

  /* ----------------- normals ----------------- */
  Fighter.prototype._startNormal = function (name) {
    const base = NC.MOVES[name];
    const m = Object.assign({}, base, {
      kind: 'normal', air: name === 'jump',
      damage: base.damage * this.char.powerMul
    });
    m.hitbox = base.hitbox; // shared ref (read-only)
    this.move = m; this.moveFrame = 0; this.movePhase = 'startup'; this.attackConnected = false;
    this.state = 'attack'; this.blocking = false;
    this.crouching = (name === 'crouchKick');
    if (this.onGround) this.vx = NC.approach(this.vx, 0, 2);
  };

  /* ----------------- specials / supers ----------------- */
  Fighter.prototype._startSpecial = function (world, opp) {
    if (this.meter >= C.superCost) { this._startSuper(world, opp); return; }
    const s = this.char.special;
    if (s.type === 'projectile') {
      this.move = { kind: 'special', dash: false, startup: s.startup, active: 2, recovery: s.recovery, spawned: false };
    } else {
      this.move = {
        kind: 'special', dash: true, started: false,
        startup: s.startup, active: s.life, recovery: s.recovery,
        damage: s.damage * this.char.powerMul, chip: Math.round(s.damage * 0.25),
        knockback: s.knockback, lift: 0, hitstun: s.hitstun, blockstun: Math.round(s.hitstun * 0.6),
        hitstop: 9, type: HIT.HIGH, meterGain: 0
      };
      this.armor = s.armor || 0;
    }
    this.state = 'special'; this.moveFrame = 0; this.movePhase = 'startup';
    this.attackConnected = false; this.crouching = false; this.blocking = false; this.vx = 0;
    world && world.sfx && world.sfx('whoosh');
  };

  Fighter.prototype._specialTick = function (world, opp) {
    const m = this.move, s = this.char.special;
    if (s.type === 'projectile') {
      if (!m.spawned && this.moveFrame >= s.startup) {
        m.spawned = true;
        world.spawnProjectile({
          owner: this.id, side: this.side, x: this.x + this.facing * 42, y: this.y - 100, dir: this.facing,
          speed: s.speed, damage: s.damage * this.char.powerMul, life: s.life, w: s.w, h: s.h,
          color: this.char.glow, hits: s.hits || 1, knockback: 7, hitstun: 18, blockstun: 11,
          type: HIT.HIGH, kind: 'normal'
        });
        world.sfx('fire'); world.emit('muzzle', this.x + this.facing * 42, this.y - 100, this.facing);
      }
    } else { // dash
      if (!m.started && this.moveFrame >= s.startup) {
        m.started = true;
        if (s.teleport) {
          const d = NC.clamp(Math.abs(opp.x - this.x) - 70, 0, 380);
          this.x += this.facing * d;
          world.emit('teleport', this.x, this.y - 70, this.facing);
        }
        this.vx = this.facing * s.speed; world.sfx('dash');
      }
      if (m.started && this.moveFrame < s.startup + m.active) {
        const k = (this.moveFrame - s.startup) / m.active;
        this.vx = this.facing * s.speed * (1 - k * 0.35);
      }
      if (this.moveFrame >= s.startup + m.active) { this.vx = NC.approach(this.vx, 0, 1.8); this.armor = 0; }
    }
  };

  Fighter.prototype._startSuper = function (world, opp) {
    this.meter = 0;
    const su = this.char.super;
    this.move = {
      kind: 'super', startup: su.startup, active: su.type === 'projectile' ? 2 : 8, recovery: su.recovery,
      fired: false
    };
    this.state = 'super'; this.moveFrame = 0; this.movePhase = 'startup';
    this.attackConnected = false; this.crouching = false; this.blocking = false; this.vx = 0;
    world.flash(su.flash, 0.5); world.shake(8); world.sfx('superflash'); world.hitstop(18);
  };

  Fighter.prototype._superTick = function (world, opp) {
    const su = this.char.super, m = this.move;
    if (m.fired || this.moveFrame < su.startup) return;
    m.fired = true;
    if (su.type === 'projectile') {
      for (let i = 0; i < su.hits; i++) {
        world.spawnProjectile({
          owner: this.id, side: this.side, x: this.x + this.facing * (42 + i * 6), y: this.y - 100 - i * 4,
          dir: this.facing, speed: su.speed, damage: su.damage, life: su.life, w: su.w, h: su.h,
          color: su.flash, hits: 1, knockback: 9, hitstun: 22, blockstun: 13, type: HIT.HIGH,
          kind: 'super', delay: i * 6
        });
      }
      world.sfx('super');
    } else { // shock super (Titan = grounded only, Volt = anywhere)
      world.shock({
        owner: this.id, side: this.side, x: this.x, range: su.range, damage: su.damage,
        knockback: su.knockback, color: su.flash, grounded: this.char.id === 'titan'
      });
      world.shake(16); world.flash(su.flash, 0.6); world.sfx('super');
    }
  };

  Fighter.prototype._advanceMove = function (dt, world, opp) {
    const m = this.move;
    this.moveFrame += dt;
    this.movePhase = this.moveFrame < m.startup ? 'startup'
      : (this.moveFrame < m.startup + m.active ? 'active' : 'recovery');

    if (m.kind === 'special') this._specialTick(world, opp);
    else if (m.kind === 'super') this._superTick(world, opp);

    // basic combo route: cancel a connected light/normal into special
    if (m.kind === 'normal' && m.cancelable && this.attackConnected &&
      this._input && this._input.special_p) {
      this._startSpecial(world, opp); return;
    }

    if (this.moveFrame >= m.startup + m.active + m.recovery) {
      this.move = null; this.movePhase = ''; this.attackConnected = false; this.armor = 0;
      this.state = this.onGround ? 'idle' : 'jump';
    }
  };

  /* ----------------- physics ----------------- */
  Fighter.prototype._physics = function (dt, world) {
    if (!this.onGround) {
      this.vy += C.gravity * dt;
      if (this.vy > C.maxFallSpeed) this.vy = C.maxFallSpeed;
    }
    this.x += this.vx * dt;
    this.y += this.vy * dt;

    if (this.y >= C.groundY) {
      this.y = C.groundY; this.vy = 0;
      if (!this.onGround) {
        this.onGround = true; this.airAttackUsed = false;
        world && world.emit && world.emit('dust', this.x, this.y, 0);
        if (this.move && this.move.air) { this.move = null; this.movePhase = ''; }
        if (this.state === 'jump') this.state = 'idle';
      }
    }
    this.x = NC.clamp(this.x, C.leftBound, C.rightBound);
  };

  /* ----------------- taking damage ----------------- */
  Fighter.prototype.takeHit = function (hit, world) {
    if (this.state === 'ko') return { hit: false };

    if (this.armor > 0 && !hit.unblockable) {
      this.armor--;
      this.health = Math.max(0, this.health - hit.damage * 0.5);
      this.hitFlash = 4; this.vx += hit.fromDir * hit.knockback * 0.25;
      return { hit: true, armored: true, ko: this.health <= 0 };
    }

    const standBlock = this.blocking && !this.crouching && this.onGround;
    const crouchBlock = this.blocking && this.crouching && this.onGround;
    let blocked = false;
    if (this.onGround && this.blocking && !hit.unblockable) {
      if (hit.type === HIT.HIGH) blocked = true;
      else if (hit.type === HIT.LOW) blocked = crouchBlock;
      else if (hit.type === HIT.OVERHEAD) blocked = standBlock;
    }

    if (blocked) {
      this.health = Math.max(0, this.health - (hit.chip || 0));
      this.stun = hit.blockstun; this.state = 'block';
      this.vx = hit.fromDir * (hit.knockback || 0) * 0.4;
      return { hit: true, blocked: true, ko: this.health <= 0 };
    }

    // clean hit
    this.move = null; this.movePhase = ''; this.attackConnected = false; this.armor = 0;
    this.health = Math.max(0, this.health - hit.damage);
    this.hitFlash = 7; this.stun = hit.hitstun; this.state = 'hitstun';
    this.crouching = false; this.blocking = false;
    this.vx = hit.fromDir * hit.knockback;
    if (hit.lift < 0) { this.vy = hit.lift; this.onGround = false; }

    if (this.health <= 0) {
      this.state = 'ko'; this.stun = 99999;
      this.vx = hit.fromDir * Math.max(6, hit.knockback * 1.15); this.vy = -7; this.onGround = false;
      return { hit: true, blocked: false, ko: true };
    }
    return { hit: true, blocked: false, ko: false };
  };

  NC.Fighter = Fighter;
})();
