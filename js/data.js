/* NÉON CLASH — shared data & constants. Loaded first; every module reads from window.NC.
 * Units: positions in logical canvas pixels (1280x720). Time/speed are per-frame at 60 FPS
 * (the sim runs a fixed 60 Hz step; dt is in "frames", 1.0 = one step). */
(function () {
  'use strict';
  const NC = (window.NC = window.NC || {});

  /* ---------------- Global config ---------------- */
  NC.CONFIG = {
    VIEW_W: 1280,
    VIEW_H: 720,
    FPS: 60,
    groundY: 612,          // y of the floor (fighters' feet baseline)
    leftBound: 110,        // min/max for a fighter's center x (keeps body on screen)
    rightBound: 1170,
    gravity: 0.92,         // px / frame^2
    maxFallSpeed: 24,
    standHeight: 152,      // visual + hurtbox height when standing
    crouchHeight: 96,
    bodyWidth: 58,         // hurtbox width
    pushSpeed: 1.6,        // separation when bodies overlap
    roundTime: 60,         // seconds (overridable in options)
    roundsToWin: 2,        // best-of-3 (overridable)
    meterMax: 100,
    superCost: 100,
    comboDecay: 36,        // frames of no-hit before a combo resets
    introFrames: 110,      // "ROUND x / FIGHT" sequence length
    koSlowmoFrames: 90
  };

  /* ---------------- Hit/guard types ---------------- */
  // 'high' = blockable standing or crouching; 'low' = must crouch-block; 'overhead' = must stand-block.
  NC.HIT = { HIGH: 'high', LOW: 'low', OVERHEAD: 'overhead' };

  /* ---------------- Base move frame-data (shared; scaled per character) ----------------
   * startup/active/recovery in frames. hitbox is relative to fighter (dx forward of center,
   * dy upward from feet baseline). damage scaled by char.powerMul. */
  NC.MOVES = {
    light: { name: 'light', startup: 3, active: 3, recovery: 8, damage: 5, chip: 1,
      knockback: 3, lift: 0, hitstun: 14, blockstun: 9, hitstop: 5, meterGain: 6,
      cancelable: true, type: NC.HIT.HIGH, hitbox: { dx: 46, dy: -104, w: 50, h: 28 } },
    heavy: { name: 'heavy', startup: 9, active: 4, recovery: 19, damage: 11, chip: 2,
      knockback: 8, lift: -3, hitstun: 22, blockstun: 13, hitstop: 9, meterGain: 11,
      cancelable: false, type: NC.HIT.HIGH, hitbox: { dx: 54, dy: -110, w: 64, h: 34 } },
    kick: { name: 'kick', startup: 7, active: 4, recovery: 14, damage: 8, chip: 2,
      knockback: 7, lift: 0, hitstun: 18, blockstun: 11, hitstop: 7, meterGain: 8,
      cancelable: false, type: NC.HIT.HIGH, hitbox: { dx: 64, dy: -78, w: 66, h: 28 } },
    crouchKick: { name: 'crouchKick', startup: 6, active: 4, recovery: 13, damage: 6, chip: 1,
      knockback: 5, lift: 0, hitstun: 16, blockstun: 10, hitstop: 6, meterGain: 7,
      cancelable: false, type: NC.HIT.LOW, hitbox: { dx: 58, dy: -34, w: 64, h: 26 } },
    jump: { name: 'jump', startup: 4, active: 8, recovery: 4, damage: 9, chip: 2,
      knockback: 6, lift: 0, hitstun: 18, blockstun: 12, hitstop: 7, meterGain: 8,
      cancelable: false, type: NC.HIT.OVERHEAD, hitbox: { dx: 36, dy: -70, w: 56, h: 40 } }
  };

  /* ---------------- Characters ----------------
   * specialType: 'projectile' spawns a moving orb; 'dash' lunges the body forward with armor.
   * Damage/feel tuned to be distinct. powerMul scales base-move damage. */
  NC.CHARACTERS = [
    {
      id: 'blaze', name: 'Blaze', subtitle: 'Pyromancien',
      colA: '#ff5a1f', colB: '#ffd23f', glow: '#ff7a2f',
      maxHealth: 95, walkSpeed: 4.2, backSpeed: 3.3, jumpForce: 16.5, weight: 0.95, powerMul: 1.0,
      special: { type: 'projectile', name: 'Boule de feu', damage: 10, speed: 8.2, life: 90,
        startup: 12, recovery: 24, meterGain: 10, hits: 1, w: 34, h: 30, arc: 0 },
      super: { name: 'Inferno', damage: 7, hits: 4, speed: 6.5, life: 120, startup: 16, recovery: 40,
        w: 90, h: 80, type: 'projectile', flash: '#ff7a2f' },
      stats: { puissance: 0.6, vitesse: 0.85, portée: 0.7, vie: 0.55 },
      bio: "Rushdown agressif. Garde la pression avec ses boules de feu."
    },
    {
      id: 'titan', name: 'Titan', subtitle: 'Colosse',
      colA: '#4a90d9', colB: '#cfe2ff', glow: '#6fb0ff',
      maxHealth: 132, walkSpeed: 2.7, backSpeed: 2.2, jumpForce: 13.5, weight: 1.32, powerMul: 1.3,
      special: { type: 'dash', name: 'Charge d’épaule', damage: 14, speed: 12, life: 22,
        startup: 11, recovery: 26, meterGain: 12, armor: 1, hitstun: 24, knockback: 11 },
      super: { name: 'Séisme', damage: 24, hits: 1, type: 'shock', startup: 18, recovery: 46,
        range: 360, knockback: 14, flash: '#6fb0ff' },
      stats: { puissance: 1.0, vitesse: 0.3, portée: 0.6, vie: 1.0 },
      bio: "Mur de muscles. Lent mais frappe comme un camion, encaisse tout."
    },
    {
      id: 'volt', name: 'Volt', subtitle: 'Éclair',
      colA: '#ffe600', colB: '#00e5ff', glow: '#9bff00',
      maxHealth: 100, walkSpeed: 4.7, backSpeed: 3.8, jumpForce: 15.5, weight: 0.9, powerMul: 1.0,
      special: { type: 'dash', name: 'Ruée foudroyante', damage: 12, speed: 16, life: 16,
        startup: 8, recovery: 22, meterGain: 11, armor: 0, hitstun: 20, knockback: 8, teleport: true },
      super: { name: 'Tempête', damage: 24, hits: 1, type: 'shock', startup: 14, recovery: 40,
        range: 999, knockback: 12, flash: '#00e5ff' },
      stats: { puissance: 0.65, vitesse: 1.0, portée: 0.7, vie: 0.6 },
      bio: "Le plus rapide. Téléporte sa ruée pour punir la moindre erreur."
    },
    {
      id: 'nyx', name: 'Nyx', subtitle: 'Ombre',
      colA: '#9b5cff', colB: '#ff4fd8', glow: '#c08bff',
      maxHealth: 90, walkSpeed: 3.5, backSpeed: 3.0, jumpForce: 15.5, weight: 0.9, powerMul: 0.95,
      special: { type: 'projectile', name: 'Trait d’ombre', damage: 8, speed: 10.5, life: 80,
        startup: 10, recovery: 22, meterGain: 10, hits: 1, w: 30, h: 26, arc: 0 },
      super: { name: 'Faille du Vide', damage: 6, hits: 5, speed: 9, life: 110, startup: 16, recovery: 42,
        w: 70, h: 110, type: 'projectile', flash: '#c08bff' },
      stats: { puissance: 0.55, vitesse: 0.7, portée: 1.0, vie: 0.5 },
      bio: "Zoneuse. Contrôle l'espace à distance avec ses traits d'ombre."
    },
    {
      id: 'ronin', name: 'Ronin', subtitle: 'Lame errante',
      colA: '#8fa3c8', colB: '#ff3b5c', glow: '#e0e8ff',
      maxHealth: 98, walkSpeed: 4.0, backSpeed: 3.2, jumpForce: 15.5, weight: 0.95, powerMul: 1.05,
      weapon: 'katana', reachMul: 1.32,
      special: { type: 'projectile', name: 'Onde tranchante', damage: 9, speed: 9.5, life: 70,
        startup: 11, recovery: 24, meterGain: 10, hits: 1, w: 38, h: 46, arc: 0 },
      super: { name: 'Mille Coupes', damage: 6, hits: 4, speed: 11, life: 60, startup: 14, recovery: 40,
        w: 60, h: 70, type: 'projectile', flash: '#ff3b5c' },
      stats: { puissance: 0.7, vitesse: 0.8, portée: 0.95, vie: 0.55 },
      bio: "Sabreur précis. Sa portée de katana punit toute approche."
    },
    {
      id: 'vael', name: 'Vael', subtitle: 'Garde-faux',
      colA: '#1fd6c0', colB: '#aaffec', glow: '#5fffe0',
      maxHealth: 92, walkSpeed: 3.6, backSpeed: 3.0, jumpForce: 15.0, weight: 0.92, powerMul: 1.0,
      weapon: 'glaive', reachMul: 1.45,
      special: { type: 'dash', name: 'Percée éclair', damage: 13, speed: 14, life: 18,
        startup: 9, recovery: 24, meterGain: 11, armor: 0, hitstun: 22, knockback: 9 },
      super: { name: 'Tourbillon', damage: 22, hits: 1, type: 'shock', startup: 14, recovery: 42,
        range: 300, knockback: 13, flash: '#5fffe0' },
      stats: { puissance: 0.6, vitesse: 0.75, portée: 1.0, vie: 0.5 },
      bio: "Allonge maximale. Tient l'adversaire au bout de son glaive."
    },
    {
      id: 'cobalt', name: 'Cobalt', subtitle: 'Tireur',
      colA: '#2e6bff', colB: '#9bd0ff', glow: '#5fa0ff',
      maxHealth: 88, walkSpeed: 4.1, backSpeed: 3.6, jumpForce: 15.5, weight: 0.88, powerMul: 0.95,
      weapon: 'gun', reachMul: 1.0,
      special: { type: 'projectile', name: 'Tir perforant', damage: 7, speed: 13, life: 100,
        startup: 9, recovery: 20, meterGain: 9, hits: 1, w: 22, h: 12, arc: 0 },
      super: { name: 'Salve plasma', damage: 5, hits: 5, speed: 12, life: 90, startup: 13, recovery: 38,
        w: 28, h: 18, type: 'projectile', flash: '#5fa0ff' },
      stats: { puissance: 0.5, vitesse: 0.85, portée: 0.9, vie: 0.45 },
      bio: "Mitraille à distance. Garde l'adversaire sous pression de balles."
    },
    {
      id: 'brutus', name: 'Brutus', subtitle: 'Briseur',
      colA: '#b5651d', colB: '#ffd089', glow: '#ff9a3c',
      maxHealth: 128, walkSpeed: 2.8, backSpeed: 2.3, jumpForce: 13.5, weight: 1.3, powerMul: 1.28,
      weapon: 'hammer', reachMul: 1.22,
      special: { type: 'dash', name: 'Charge écrasante', damage: 15, speed: 11, life: 22,
        startup: 12, recovery: 28, meterGain: 12, armor: 1, hitstun: 24, knockback: 12 },
      super: { name: 'Onde de choc', damage: 24, hits: 1, type: 'shock', startup: 18, recovery: 46,
        range: 340, knockback: 14, flash: '#ff9a3c' },
      stats: { puissance: 1.0, vitesse: 0.3, portée: 0.7, vie: 0.95 },
      bio: "Marteau de guerre. Lent, blindé, et chaque coup fait trembler l'arène."
    }
  ];

  NC.getChar = function (id) {
    return NC.CHARACTERS.find(function (c) { return c.id === id; }) || NC.CHARACTERS[0];
  };

  /* ---------------- Stages ---------------- */
  NC.STAGES = [
    { id: 'grid', name: 'Cyber-Grid', sky: ['#1a0b3d', '#3d1b6e', '#0a0820'], accent: '#ff2bd6', floor: '#120826' },
    { id: 'sunset', name: 'Néo-Sunset', sky: ['#ff5e62', '#ff9966', '#2b1055'], accent: '#ffe600', floor: '#1b0e2e' },
    { id: 'deep', name: 'Abysse', sky: ['#02111f', '#053a5e', '#021018'], accent: '#00e5ff', floor: '#02141d' }
  ];

  /* ---------------- Key bindings ----------------
   * action -> list of KeyboardEvent.code. Multiple codes per action for laptop friendliness. */
  NC.KEYS = {
    p1: {
      // AZERTY labels: Z=avancer Q=reculer V=sauter S=accroupir D=poing E=pied Espace=super.
      // Codes are physical (US-QWERTY) positions: AZERTY "Z"->KeyW, "Q"->KeyA.
      left: ['KeyA'], right: ['KeyW'], up: ['KeyV'], down: ['KeyS'],
      light: ['KeyD'], heavy: ['KeyF'], kick: ['KeyE'], special: ['Space']
    },
    p2: {
      left: ['ArrowLeft'], right: ['ArrowRight'], up: ['ArrowUp'], down: ['ArrowDown'],
      light: ['Numpad1', 'KeyL'], heavy: ['Numpad2', 'KeyO'],
      kick: ['Numpad3', 'KeyP'], special: ['Numpad5', 'Numpad0', 'KeyU']
    },
    system: {
      pause: ['Escape'], confirm: ['Enter', 'Space', 'NumpadEnter'], back: ['Escape', 'Backspace'],
      navUp: ['ArrowUp', 'KeyW'], navDown: ['ArrowDown', 'KeyS'],
      navLeft: ['ArrowLeft', 'KeyA'], navRight: ['ArrowRight', 'KeyD']
    }
  };

  // An empty per-frame input snapshot. Buttons are edge-detectable via the *_p (pressed-this-frame) flags.
  NC.emptyInput = function () {
    return {
      left: false, right: false, up: false, down: false,
      light: false, heavy: false, kick: false, special: false,
      light_p: false, heavy_p: false, kick_p: false, special_p: false, up_p: false
    };
  };

  NC.DIFFICULTY = [
    { id: 0, name: 'Recrue', react: 22, aggression: 0.30, blockChance: 0.30, special: 0.15, antiAir: 0.2, combo: 0.1 },
    { id: 1, name: 'Vétéran', react: 14, aggression: 0.50, blockChance: 0.55, special: 0.35, antiAir: 0.45, combo: 0.4 },
    { id: 2, name: 'Champion', react: 8, aggression: 0.68, blockChance: 0.72, special: 0.55, antiAir: 0.7, combo: 0.7 },
    { id: 3, name: 'Légende', react: 4, aggression: 0.82, blockChance: 0.88, special: 0.7, antiAir: 0.9, combo: 0.9 }
  ];

  /* ---------------- Small math utils ---------------- */
  NC.clamp = function (v, a, b) { return v < a ? a : (v > b ? b : v); };
  NC.lerp = function (a, b, t) { return a + (b - a) * t; };
  NC.approach = function (v, target, step) {
    if (v < target) return Math.min(v + step, target);
    if (v > target) return Math.max(v - step, target);
    return v;
  };
  // AABB overlap of {x,y,w,h} where x,y is the box's left/top.
  NC.aabb = function (a, b) {
    return a && b && a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  };
  NC.rand = function (a, b) { return a + Math.random() * (b - a); };
  NC.pick = function (arr) { return arr[(Math.random() * arr.length) | 0]; };
})();
