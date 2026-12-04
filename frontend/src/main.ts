import '@fontsource/orbitron/600.css';
import '@fontsource/orbitron/800.css';
import '@fontsource-variable/inter';
import './styles/main.css';
import { App } from './App';

async function boot(): Promise<void> {
  // Canvas-rendered 3D labels need the fonts before they are drawn.
  await Promise.race([
    Promise.all([
      document.fonts.load('700 32px "Orbitron"'),
      document.fonts.load('600 32px "Orbitron"'),
      document.fonts.load('400 16px "Inter Variable"'),
      document.fonts.load('700 16px "Inter Variable"'),
    ]),
    new Promise((r) => setTimeout(r, 2500)),
  ]);
  const root = document.getElementById('app');
  if (!root) throw new Error('#app missing');
  new App(root);
}

void boot();
