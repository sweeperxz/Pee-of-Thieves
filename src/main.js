import '@fontsource/philosopher/400.css';
import '@fontsource/philosopher/700.css';
import '@fontsource/manrope/400.css';
import '@fontsource/manrope/500.css';
import '@fontsource/manrope/600.css';
import '@fontsource/manrope/700.css';
import '@fontsource/manrope/800.css';

import './styles/base.css';
import './styles/hud.css';
import './styles/panels.css';

import { Game } from './Game.js';

function setLoading(pct, text) {
  const fill = document.getElementById('loading-bar-fill');
  const status = document.getElementById('loading-status');
  if (fill) fill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  if (status && text) status.textContent = text;
}

async function boot() {
  try {
    const game = new Game();
    window.__game = game;
    await game.init((pct, text) => setLoading(pct, text));
    setLoading(100, 'Готово');
  } catch (err) {
    console.error('Не удалось запустить игру:', err);
    const status = document.getElementById('loading-status');
    if (status) {
      status.textContent = `Не удалось поднять паруса: ${err && err.message ? err.message : err}`;
      status.style.color = '#ff9a8a';
    }
    const sub = document.querySelector('.loading-sub');
    if (sub) sub.textContent = 'Попробуйте обновить страницу или включить WebGL';
  }
}

boot();
