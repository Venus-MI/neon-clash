/* NÉON CLASH — bootstrap. Starts the game once the DOM is ready and unlocks the
 * Web Audio context on the first user gesture (browsers require a gesture). */
(function () {
  'use strict';
  const NC = window.NC;

  function boot() {
    if (!NC || !NC.Game) { console.error('NÉON CLASH: modules manquants'); return; }
    NC.Game.init();

    const unlock = function () {
      if (NC.Audio) { NC.Audio.unlock(); }
    };
    window.addEventListener('pointerdown', unlock, { once: false });
    window.addEventListener('keydown', unlock, { once: false });

    // Pause when the tab loses focus mid-fight.
    document.addEventListener('visibilitychange', function () {
      if (document.hidden && NC.Game.app === 'fight' && !NC.Game.paused) NC.Game.togglePause();
    });

    // Double-tap / double-click the canvas to toggle fullscreen.
    const cv = document.getElementById('game');
    if (cv) cv.addEventListener('dblclick', function () {
      const root = document.getElementById('game-root');
      if (!document.fullscreenElement && root.requestFullscreen) root.requestFullscreen().catch(function () {});
      else if (document.exitFullscreen) document.exitFullscreen().catch(function () {});
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
