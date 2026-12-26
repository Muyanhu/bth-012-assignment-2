/**
 * Entry module: creates the game instance once the page is ready and exposes it globally for debugging.
 */
import Game from './Game.js';

/**
 * Browser entry point. The module is deferred, but the DOMContentLoaded guard keeps the
 * bootstrap safe if the script is moved or loaded another way.
 */
function startApp() {
  // Expose the instance for console debugging and manual QA (not used by game logic).
  globalThis.relicRunnerGame = new Game();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', startApp, { once: true });
} else {
  startApp();
}
