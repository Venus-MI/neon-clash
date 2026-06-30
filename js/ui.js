/* NÉON CLASH — UI: DOM menu wiring, character select, options, online buttons,
 * keyboard/gamepad menu navigation, and the on-canvas HUD (health, meter, timer,
 * combo, round pips, announcer). Talks to NC.Game via its public methods. */
(function () {
  'use strict';
  const NC = window.NC;
  const C = NC.CONFIG;

  const UI = {
    game: null,
    screen: 'menu',
    sel: null,                         // character-select state
    hpLag: [0, 0],
    focusIdx: 0,

    init(game) {
      this.game = game;
      this._buildCharGrid();
      this._wireButtons();
      this._wireOptions();
      this._wireNet();
      this._wireKeyboardNav();
      this.hpLag = [0, 0];
    },

    /* ---------- screen visibility ---------- */
    showScreen(name) {
      this.screen = name;
      const screens = document.querySelectorAll('.screen');
      screens.forEach(s => { s.hidden = (s.getAttribute('data-screen') !== name); });
      this.focusIdx = 0;
      this._refreshFocus();
    },

    /* ---------- main buttons ---------- */
    _wireButtons() {
      document.querySelectorAll('[data-action]').forEach(btn => {
        btn.addEventListener('click', () => this._onAction(btn.getAttribute('data-action')));
      });
      document.querySelectorAll('[data-diff]').forEach(btn => {
        btn.addEventListener('click', () => {
          this.game.setDifficulty(parseInt(btn.getAttribute('data-diff'), 10));
          this._beginSelect('solo');
        });
      });
    },

    _onAction(a) {
      if (NC.Audio) { NC.Audio.unlock(); NC.Audio.sfx('menu'); }
      switch (a) {
        case 'solo': this.game.beginMode('solo'); this.showScreen('difficulty'); break;
        case 'local': this.game.beginMode('local'); this._beginSelect('local'); break;
        case 'online': this.game.beginMode('online'); this.showScreen('online'); break;
        case 'howto': this.showScreen('howto'); break;
        case 'tut-start': this.game.dismissTutorial(); break;
        case 'options': this.showScreen('options'); break;
        case 'back': this.showScreen('menu'); break;
        case 'resume': this.game.resume(); break;
        case 'rematch': this.game.rematch(); break;
        case 'quit': this.game.quitToMenu(); break;
      }
    },

    /* ---------- pre-fight tutorial ---------- */
    showTutorial(mode) {
      const touch = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
      document.body.classList.toggle('is-touch', touch);
      const p2 = document.getElementById('tut-p2');
      if (p2) p2.hidden = (mode !== 'local');
      const p1 = document.getElementById('tut-p1-title');
      if (p1) p1.textContent = (mode === 'local') ? 'Joueur 1 — Clavier' : 'Clavier';
      this.showScreen('tutorial');
    },

    /* ---------- character select ---------- */
    _buildCharGrid() {
      const grid = document.getElementById('char-grid');
      grid.innerHTML = '';
      NC.CHARACTERS.forEach((ch, i) => {
        const card = document.createElement('div');
        card.className = 'char-card';
        card.dataset.char = ch.id;
        card.style.background =
          'radial-gradient(120% 80% at 50% 20%, ' + ch.colB + '22, transparent 60%),' +
          'linear-gradient(160deg, ' + ch.colA + '33, #0a0f22)';
        const art = document.createElement('div'); art.className = 'cc-art';
        art.style.boxShadow = 'inset 0 -40px 60px ' + ch.colA + '55';
        const name = document.createElement('div'); name.className = 'cc-name';
        name.textContent = ch.name; name.style.color = ch.colB;
        name.style.textShadow = '0 0 12px ' + ch.colA;
        card.appendChild(art); card.appendChild(name);
        card.addEventListener('mouseenter', () => this._previewChar(ch));
        card.addEventListener('click', () => this._pickChar(ch.id));
        grid.appendChild(card);
      });
    },

    _beginSelect(mode) {
      this.sel = { mode: mode, picks: [null, null], turn: 0, needed: (mode === 'solo') ? 1 : 2 };
      this.showScreen('select');
      this._previewChar(NC.CHARACTERS[0]);
      this._updateSelectPrompt();
      document.querySelectorAll('.char-card').forEach(c => c.classList.remove('p1', 'p2', 'both'));
    },

    _updateSelectPrompt() {
      const p1 = document.getElementById('select-p1'), p2 = document.getElementById('select-p2');
      const s = this.sel;
      const tag = id => id ? NC.getChar(id).name : '…';
      if (s.mode === 'solo') { p1.textContent = 'Choisis ton combattant'; p2.textContent = ''; return; }
      p1.textContent = 'P1 : ' + tag(s.picks[0]) + (s.turn === 0 ? '  ◀ choisis' : '');
      p2.textContent = 'P2 : ' + tag(s.picks[1]) + (s.turn === 1 ? '  ◀ choisis' : '');
    },

    _previewChar(ch) {
      const port = document.getElementById('select-portrait');
      port.style.background = 'radial-gradient(circle at 40% 35%, ' + ch.colB + ', ' + ch.colA + ')';
      port.style.boxShadow = '0 0 24px ' + ch.colA;
      const bar = (label, v) =>
        '<div>' + label + '<span class="statbar" style="width:' + Math.round(v * 90) +
        'px;background:' + ch.colA + ';box-shadow:0 0 8px ' + ch.colA + '"></span></div>';
      document.getElementById('select-stats').innerHTML =
        '<b style="color:' + ch.colB + '">' + ch.name.toUpperCase() + '</b> · ' + ch.subtitle +
        '<div style="opacity:.7;font-size:12px;margin:4px 0">' + ch.bio + '</div>' +
        bar('Puissance', ch.stats.puissance) + bar('Vitesse&nbsp;', ch.stats.vitesse) +
        bar('Portée&nbsp;&nbsp;', ch.stats.portée) + bar('Vie&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;', ch.stats.vie);
    },

    _pickChar(id) {
      const s = this.sel; if (!s) return;
      if (NC.Audio) NC.Audio.sfx('select');
      s.picks[s.turn] = id;
      const cards = document.querySelectorAll('.char-card');
      cards.forEach(c => { if (c.dataset.char === id) c.classList.add(s.turn === 0 ? 'p1' : 'p2'); });
      s.turn++;
      if (s.turn >= s.needed) { this._finalizeSelect(); return; }
      this._updateSelectPrompt();
    },

    _finalizeSelect() {
      const s = this.sel, g = this.game;
      let chars;
      if (s.mode === 'solo') {
        const others = NC.CHARACTERS.filter(c => c.id !== s.picks[0]);
        chars = [s.picks[0], NC.pick(others).id];
      } else {
        chars = [s.picks[0], s.picks[1]];
      }
      const stage = NC.pick(NC.STAGES);
      if (s.mode === 'online' && NC.Net && NC.Net.isActive() && NC.Net.sendStart) {
        NC.Net.sendStart({ chars: chars, stage: stage.id, roundTime: g.roundTime, roundsToWin: g.roundsToWin });
      }
      g.startMatch({ mode: s.mode, difficulty: g.difficulty, stage: stage, chars: chars });
    },

    /* ---------- options ---------- */
    _wireOptions() {
      const g = this.game;
      const music = document.getElementById('opt-music');
      const sfx = document.getElementById('opt-sfx');
      const shake = document.getElementById('opt-shake');
      const time = document.getElementById('opt-time');
      const rounds = document.getElementById('opt-rounds');
      const apply = () => g.applySettings({
        musicVol: music.value / 100, sfxVol: sfx.value / 100, shake: shake.checked
      });
      music.addEventListener('input', apply);
      sfx.addEventListener('input', apply);
      shake.addEventListener('change', apply);
      time.addEventListener('change', () => { g.roundTime = parseInt(time.value, 10); });
      rounds.addEventListener('change', () => { g.roundsToWin = parseInt(rounds.value, 10); });
      apply();
    },

    /* ---------- online buttons ---------- */
    _wireNet() {
      const self = this;
      const byNet = {};
      document.querySelectorAll('[data-net]').forEach(b => { byNet[b.getAttribute('data-net')] = b; });
      const val = id => { const e = document.getElementById(id); return e ? e.value.trim() : ''; };
      if (byNet.host) byNet.host.addEventListener('click', () => NC.Net && NC.Net.createOffer && NC.Net.createOffer());
      if (byNet['accept-answer']) byNet['accept-answer'].addEventListener('click',
        () => NC.Net && NC.Net.acceptAnswer && NC.Net.acceptAnswer(val('net-answer-in')));
      if (byNet.join) byNet.join.addEventListener('click',
        () => NC.Net && NC.Net.createAnswer && NC.Net.createAnswer(val('net-offer-in')));

      if (NC.Net) {
        NC.Net.onReady = function (isHost) {
          self.setNetStatus(isHost ? 'Connecté — hôte (choisis les combattants)' : 'Connecté — en attente de l’hôte…', 'ok');
          if (isHost) self._beginSelect('online');
        };
        NC.Net.onStartMatch = function (opts) {
          const stage = NC.STAGES.find(s => s.id === opts.stage) || NC.STAGES[0];
          self.game.startOnlineGuest({ chars: opts.chars, stage: stage, roundTime: opts.roundTime, roundsToWin: opts.roundsToWin });
        };
        NC.Net.onClose = function () { self.setNetStatus('Déconnecté', 'err'); };
      }
    },
    setNetStatus(text, cls) {
      const el = document.getElementById('net-status');
      if (!el) return; el.textContent = text; el.className = 'net-status' + (cls ? ' ' + cls : '');
    },

    /* ---------- result screen ---------- */
    showResult(name, scores, wIdx, mode) {
      const title = document.getElementById('result-title');
      const sub = document.getElementById('result-sub');
      title.textContent = (name || '').toUpperCase() + ' GAGNE !';
      title.style.textShadow = '0 0 24px ' + (this.game.fighters[wIdx] ? this.game.fighters[wIdx].char.colA : '#0ff');
      sub.textContent = 'Score ' + scores[0] + ' — ' + scores[1];
      this.showScreen('result');
    },

    /* ---------- keyboard / gamepad menu navigation ---------- */
    _wireKeyboardNav() {
      const self = this;
      window.addEventListener('keydown', e => {
        if (self.screen == null || self.screen === false) return;     // in fight
        const sysCode = e.code;
        const isNav = NC.KEYS.system.navUp.includes(sysCode) || NC.KEYS.system.navDown.includes(sysCode) ||
          NC.KEYS.system.navLeft.includes(sysCode) || NC.KEYS.system.navRight.includes(sysCode) ||
          NC.KEYS.system.confirm.includes(sysCode) || NC.KEYS.system.back.includes(sysCode);
        if (!isNav) return;
        e.preventDefault();
        const items = self._focusItems();
        if (!items.length) return;
        if (NC.KEYS.system.confirm.includes(sysCode)) { items[self.focusIdx] && items[self.focusIdx].click(); return; }
        if (NC.KEYS.system.back.includes(sysCode)) {
          if (self.screen === 'pause') self.game.resume();
          else if (self.screen === 'tutorial') self.game.quitToMenu();
          else if (['difficulty', 'select', 'options', 'howto', 'online'].includes(self.screen)) self.showScreen('menu');
          return;
        }
        const cols = self.screen === 'select' ? NC.CHARACTERS.length : 1;
        if (NC.KEYS.system.navDown.includes(sysCode)) self.focusIdx = (self.focusIdx + cols) % items.length;
        else if (NC.KEYS.system.navUp.includes(sysCode)) self.focusIdx = (self.focusIdx - cols + items.length) % items.length;
        else if (NC.KEYS.system.navRight.includes(sysCode)) self.focusIdx = (self.focusIdx + 1) % items.length;
        else if (NC.KEYS.system.navLeft.includes(sysCode)) self.focusIdx = (self.focusIdx - 1 + items.length) % items.length;
        self._refreshFocus();
      });
    },
    _focusItems() {
      const cur = document.querySelector('.screen[data-screen="' + this.screen + '"]');
      if (!cur) return [];
      return Array.from(cur.querySelectorAll('.menu-btn, .char-card'));
    },
    _refreshFocus() {
      const items = this._focusItems();
      items.forEach((it, i) => it.classList.toggle('focused', i === this.focusIdx));
      if (items[this.focusIdx] && items[this.focusIdx].dataset && items[this.focusIdx].dataset.char) {
        this._previewChar(NC.getChar(items[this.focusIdx].dataset.char));
      }
    },

    /* ================= CANVAS HUD ================= */
    drawHUD(ctx, game) {
      const W = C.VIEW_W;
      const f0 = game.fighters[0], f1 = game.fighters[1];
      if (!f0 || !f1) return;
      this._healthBar(ctx, f0, 0);
      this._healthBar(ctx, f1, 1);
      this._timer(ctx, game);
      this._combo(ctx, f0, 0); this._combo(ctx, f1, 1);
      this._announce(ctx, game);
    },

    _healthBar(ctx, f, side) {
      const ratio = NC.clamp(f.health / f.maxHealth, 0, 1);
      let lag = this.hpLag[side];
      if (f.health > lag) lag = f.health;                         // reset / heal: snap up
      else lag = NC.approach(lag, f.health, 0.7);                 // damage: drain slowly
      this.hpLag[side] = lag;
      const lagRatio = NC.clamp(lag / f.maxHealth, 0, 1);

      const w = 520, h = 26, y = 46;
      const left = side === 0 ? 60 : (C.VIEW_W - 60 - w);
      // frame
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,.55)';
      this._rr(ctx, left - 3, y - 3, w + 6, h + 6, 6); ctx.fill();
      ctx.fillStyle = '#10131f';
      this._rr(ctx, left, y, w, h, 4); ctx.fill();
      // lag (damage) chunk
      const fillX = side === 0 ? left : left + w * (1 - lagRatio);
      ctx.fillStyle = '#ffd23f';
      this._rr(ctx, side === 0 ? left : left + w * (1 - lagRatio), y, w * lagRatio, h, 4); ctx.fill();
      // current health
      const grad = ctx.createLinearGradient(left, 0, left + w, 0);
      grad.addColorStop(0, f.char.colA); grad.addColorStop(1, f.char.colB);
      ctx.fillStyle = grad;
      const hx = side === 0 ? left : left + w * (1 - ratio);
      this._rr(ctx, hx, y, w * ratio, h, 4); ctx.fill();
      // gloss
      ctx.fillStyle = 'rgba(255,255,255,.12)';
      this._rr(ctx, hx, y, w * ratio, h * 0.4, 4); ctx.fill();

      // meter
      const mw = 360, my = y + h + 6, mh = 9;
      const mLeft = side === 0 ? 60 : (C.VIEW_W - 60 - mw);
      ctx.fillStyle = '#0a0d18'; this._rr(ctx, mLeft, my, mw, mh, 3); ctx.fill();
      const mr = NC.clamp(f.meter / C.meterMax, 0, 1);
      const mx = side === 0 ? mLeft : mLeft + mw * (1 - mr);
      const full = f.meter >= C.meterMax;
      ctx.fillStyle = full ? (Math.floor(f.t / 4) % 2 ? '#fff' : f.char.glow) : f.char.glow;
      this._rr(ctx, mx, my, mw * mr, mh, 3); ctx.fill();

      // name + round pips
      ctx.fillStyle = '#fff';
      ctx.font = '700 22px "Trebuchet MS", sans-serif';
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = side === 0 ? 'left' : 'right';
      ctx.shadowColor = f.char.colA; ctx.shadowBlur = 12;
      ctx.fillText(f.char.name.toUpperCase(), side === 0 ? 60 : C.VIEW_W - 60, y - 10);
      ctx.shadowBlur = 0;
      // pips
      const pips = this.game.roundsToWin;
      for (let i = 0; i < pips; i++) {
        const won = this.game.scores[side] > i;
        const px = side === 0 ? (60 + 150 + i * 18) : (C.VIEW_W - 60 - 150 - i * 18);
        ctx.fillStyle = won ? f.char.glow : 'rgba(255,255,255,.18)';
        ctx.beginPath(); ctx.arc(px, y - 18, 5, 0, Math.PI * 2); ctx.fill();
      }
      if (full) {
        ctx.fillStyle = f.char.glow; ctx.font = '800 12px sans-serif';
        ctx.textAlign = side === 0 ? 'left' : 'right';
        ctx.fillText('SUPER PRÊT', side === 0 ? 60 : C.VIEW_W - 60, my + mh + 13);
      }
      ctx.restore();
    },

    _timer(ctx, game) {
      ctx.save();
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const t = Math.ceil(Math.max(0, game.timer));
      ctx.font = '900 52px "Trebuchet MS", sans-serif';
      ctx.fillStyle = t <= 10 ? '#ff4d6d' : '#fff';
      ctx.shadowColor = t <= 10 ? '#ff4d6d' : '#00e5ff'; ctx.shadowBlur = 18;
      ctx.fillText(String(t), C.VIEW_W / 2, 58);
      ctx.restore();
    },

    _combo(ctx, f, side) {
      const n = f.combo.count;
      if (n < 2) return;
      ctx.save();
      ctx.textAlign = side === 0 ? 'left' : 'right';
      const x = side === 0 ? 80 : C.VIEW_W - 80;
      const pop = NC.clamp(f.combo.timer / C.comboDecay, 0, 1);
      ctx.globalAlpha = 0.5 + pop * 0.5;
      ctx.fillStyle = f.char.glow; ctx.shadowColor = f.char.glow; ctx.shadowBlur = 16;
      ctx.font = '900 ' + (34 + (1 - pop) * 0) + 'px "Trebuchet MS", sans-serif';
      ctx.fillText(n + ' COMBO', x, 150);
      ctx.restore();
    },

    _announce(ctx, game) {
      const a = game.announce;
      if (!a || (a.life <= 0 && a.t > 70)) return;
      ctx.save();
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const intro = Math.min(1, a.t / 10);
      const out = a.life < 18 ? a.life / 18 : 1;
      const scale = 1 + (1 - intro) * 0.6;
      ctx.globalAlpha = Math.min(intro, out);
      ctx.translate(C.VIEW_W / 2, 250);
      ctx.scale(scale, scale);
      ctx.font = '900 80px "Trebuchet MS", sans-serif';
      ctx.fillStyle = '#fff'; ctx.shadowColor = '#ff2bd6'; ctx.shadowBlur = 28;
      ctx.fillText(a.text, 0, 0);
      if (a.sub) {
        ctx.font = '700 26px "Trebuchet MS", sans-serif';
        ctx.shadowBlur = 12; ctx.fillStyle = '#ffe600';
        ctx.fillText(a.sub, 0, 56);
      }
      ctx.restore();
    },

    _rr(ctx, x, y, w, h, r) {
      if (w < 0) { x += w; w = -w; }
      r = Math.min(r, w / 2, h / 2);
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }
  };

  NC.UI = UI;
})();
