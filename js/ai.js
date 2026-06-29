/* NÉON CLASH — AI: computer opponent controller.
 * NC.AI.create(difficulty) -> { getInput(self, opp, world, projectiles) }.
 * getInput returns an NC.emptyInput()-shaped snapshot. Button edge flags
 * (*_p / up_p) are derived from the controller's own previously intended-held
 * state, so an edge fires only on the single frame a button is first pressed.
 * Reads only documented Fighter fields; never throws. */
(function () {
  'use strict';
  const NC = window.NC;
  if (!NC) return;

  const FALLBACK = { react: 14, aggression: 0.5, blockChance: 0.55, special: 0.35, antiAir: 0.45, combo: 0.4 };

  function Controller(tuning) {
    this.t = tuning;
    this.cd = 0;            // action decision cooldown
    this.threatCd = 0;      // defensive re-roll cooldown
    this.guard = 0;         // frames remaining to hold block (back)
    this.crouchGuard = false;
    this.action = 'idle';   // 'idle' | 'approach' | 'retreat'
    this.atk = null;        // pending one-frame attack press { btn }
    this.jumpReq = false;   // pending one-frame jump press
    this.comboPending = false;
    // previously intended-held state for the five edge-detected buttons
    this.prev = { light: false, heavy: false, kick: false, special: false, up: false };
  }

  Controller.prototype.getInput = function (self, opp, world, projectiles) {
    const snap = NC.emptyInput();
    try {
      if (!self || !opp) return this._finish(snap, false, false, false, false, false);

      const C = NC.CONFIG;
      const T = this.t;
      const meterMax = C.meterMax;

      const dx = opp.x - self.x;
      const adx = Math.abs(dx);
      const towardKey = (dx >= 0) ? 'right' : 'left';
      const backKey = (dx >= 0) ? 'left' : 'right';

      // tick timers
      if (this.cd > 0) this.cd--;
      if (this.threatCd > 0) this.threatCd--;
      if (this.guard > 0) this.guard--;

      // desired held state this frame
      let wLeft = false, wRight = false, wUp = false, wDown = false;
      let wLight = false, wHeavy = false, wKick = false, wSpecial = false;

      const incapacitated = self.state === 'ko' || self.state === 'intro' ||
        self.state === 'victory' || self.stun > 0;

      // --- locked out: cannot act at all ---
      if (incapacitated) {
        this.atk = null; this.jumpReq = false; this.guard = 0;
        return this._finish(snap);
      }

      // --- mid-move: the only useful input is a special-cancel combo ---
      if (self.move) {
        if (self.move.kind === 'normal' && self.move.cancelable && self.attackConnected &&
            this.comboPending && self.meter < meterMax) {
          this.comboPending = false;
          wSpecial = true;
        }
        return this._finish(snap, { special: wSpecial });
      }

      const grounded = self.onGround && opp.onGround;
      const opMove = opp.move;
      const opPhase = opp.movePhase;
      const opName = opMove ? (opMove.name || opMove.kind) : '';

      /* ---------------- DEFENSE (re-rolled on its own short cooldown) ------- */

      // projectile threat: an opposing orb whose travel direction points at us
      let projThreat = false;
      if (projectiles && projectiles.length) {
        for (let i = 0; i < projectiles.length; i++) {
          const p = projectiles[i];
          if (!p || p.side === self.side) continue;
          const dir = p.dir || 0;
          if ((self.x - p.x) * dir > 0 && Math.abs(self.x - p.x) < 350) { projThreat = true; break; }
        }
      }

      const meleeThreat = opMove && (opPhase === 'startup' || opPhase === 'active') && adx < 120;
      const airThreat = !opp.onGround && adx < 150 && opp.y < self.y - 30;

      if (this.threatCd <= 0) {
        const half = Math.max(3, T.react >> 1);
        if (projThreat) {
          const pr = (T.antiAir + T.blockChance) * 0.5;
          if (Math.random() < pr) {
            if (self.onGround && Math.random() < 0.45) this.jumpReq = true;
            else { this.guard = 10 + (Math.random() * 6 | 0); this.crouchGuard = false; }
          }
          this.threatCd = half;
        } else if (airThreat) {
          if (Math.random() < T.antiAir) {
            if (Math.random() < 0.5) { this.guard = 8 + (Math.random() * 5 | 0); this.crouchGuard = false; }
            else if (!this.atk) this.atk = { btn: 'kick' }; // swat them out of the air
          }
          this.threatCd = half;
        } else if (meleeThreat) {
          if (Math.random() < T.blockChance) {
            this.guard = 8 + (Math.random() * 6 | 0);
            this.crouchGuard = (opName === 'crouchKick');
          }
          this.threatCd = half;
        }
      }

      /* ---------------- OFFENSE / SPACING (main decision cooldown) ---------- */
      if (this.guard <= 0 && this.cd <= 0 && !this.atk) {
        this.cd = Math.max(2, T.react + (Math.random() * 4 | 0));
        const sp = self.char && self.char.special;
        const closeRange = adx < 95 && grounded;

        if (self.meter >= meterMax && adx < 190 && grounded) {
          // SUPER: full meter and in range -> special button routes to super
          this.atk = { btn: 'special' };
          this.action = 'idle';
        } else if (closeRange) {
          if (T.aggression < 0.5 && Math.random() < (1 - T.aggression) * 0.25) {
            this.action = 'retreat'; // skittish: create space
          } else {
            const r = Math.random();
            if (r < T.special) {
              this.atk = { btn: 'special' };
            } else if (opMove && opPhase === 'recovery' && Math.random() < 0.65) {
              this.atk = { btn: 'heavy' }; // punish a whiff
            } else {
              this.atk = (Math.random() < 0.5) ? { btn: 'light' } : { btn: 'kick' };
            }
            this.comboPending = Math.random() < T.combo;
            this.action = 'idle';
          }
        } else {
          // spacing
          if (Math.random() < T.aggression) {
            this.action = 'approach';
            if (sp && sp.type === 'dash' && adx > 210 && self.meter < meterMax && Math.random() < T.aggression * 0.45) {
              this.atk = { btn: 'special' }; // close the gap with a dash special (not a wasted super)
              this.action = 'idle';
            }
          } else if (adx < 220 && T.aggression < 0.5 && Math.random() < 0.25) {
            this.action = 'retreat';
          } else {
            this.action = 'idle';
          }
        }
      }

      /* ---------------- resolve desired held directions -------------------- */
      if (this.guard > 0) {
        if (backKey === 'left') wLeft = true; else wRight = true;
        if (this.crouchGuard) wDown = true;
      } else if (this.action === 'approach' && adx > 70) {
        if (towardKey === 'left') wLeft = true; else wRight = true;
      } else if (this.action === 'retreat') {
        if (backKey === 'left') wLeft = true; else wRight = true;
      }

      // pending jump (one-frame press)
      if (this.jumpReq) { wUp = true; wDown = false; this.jumpReq = false; }

      // pending attack (one-frame press)
      if (this.atk) {
        const b = this.atk.btn;
        if (b === 'light') wLight = true;
        else if (b === 'heavy') wHeavy = true;
        else if (b === 'kick') wKick = true;
        else if (b === 'special') wSpecial = true;
        this.atk = null;
      }

      snap.left = wLeft; snap.right = wRight; snap.down = wDown;
      return this._finish(snap, {
        light: wLight, heavy: wHeavy, kick: wKick, special: wSpecial, up: wUp
      });
    } catch (e) {
      return snap;
    }
  };

  // Apply held button state, derive edges from the previous frame, store prev.
  // held = optional { light, heavy, kick, special, up }; missing keys = false.
  Controller.prototype._finish = function (snap, held) {
    held = held || {};
    const light = !!held.light, heavy = !!held.heavy, kick = !!held.kick;
    const special = !!held.special, up = !!held.up;
    const pv = this.prev;
    snap.light = light; snap.heavy = heavy; snap.kick = kick; snap.special = special; snap.up = up;
    snap.light_p = light && !pv.light;
    snap.heavy_p = heavy && !pv.heavy;
    snap.kick_p = kick && !pv.kick;
    snap.special_p = special && !pv.special;
    snap.up_p = up && !pv.up;
    pv.light = light; pv.heavy = heavy; pv.kick = kick; pv.special = special; pv.up = up;
    return snap;
  };

  NC.AI = {
    create: function (difficulty) {
      let d = difficulty | 0;
      const list = NC.DIFFICULTY || [];
      const tuning = list[d] || list[1] || FALLBACK;
      return new Controller(tuning);
    }
  };
})();
