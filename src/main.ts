import '@fontsource/saira-extra-condensed/latin-600.css';
import '@fontsource/saira-extra-condensed/latin-700.css';
import '@fontsource/saira-extra-condensed/latin-800.css';
import '@fontsource-variable/overpass/wght.css';
import '@fontsource-variable/overpass/wght-italic.css';
import './ui/style.css';
import { Game } from './core/Game';

const ui = document.getElementById('ui')!;

async function boot(): Promise<void> {
  const game = new Game(document.getElementById('view') as HTMLCanvasElement, ui);
  await game.init();
  // Handle for automated play-testing; stripped from production builds.
  if (import.meta.env.DEV) (window as unknown as { game: Game }).game = game;
}

boot().catch((error: unknown) => {
  console.error(error);
  const p = document.createElement('p');
  p.style.cssText = 'position:fixed;inset:0;display:grid;place-content:center;padding:2rem;text-align:center';
  p.textContent = document.createElement('canvas').getContext('webgl2')
    ? 'NIGHTSHIFT could not start. Reload the page. If that does not help, the browser console shows what went wrong.'
    : 'NIGHTSHIFT could not start. It needs a browser with WebGL 2 and hardware acceleration turned on.';
  ui.replaceChildren(p);
});
