// Smoke test of the production build served by `vite preview` (port 4173).
// Run: GAME_URL=http://127.0.0.1:4173/ node tools/test-build.mjs
import { launch, waitGame, OUT, URL } from './harness.mjs';

const { browser, page, logs } = await launch();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
const frames = (n = 2) => page.evaluate((n) => new Promise((res) => {
  let i = 0; const tick = () => { if (++i >= n) res(); else requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}), n);

try {
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await waitGame(page, 180000);
  await frames(2);
  await page.screenshot({ path: `${OUT}/build-menu.png` });
  await page.evaluate(() => {
    const g = window.__game;
    g.settings.quality = 'low'; g.applySettings(false);
    g.startNewGame(); g.onPrologueDone(true);
    g.ui.hideBanner(); g.ui.hideDialogue();
  });
  await frames(3);
  const state = await page.evaluate(() => {
    const g = window.__game;
    g.player.enterHelm();
    for (let i = 0; i < 30; i++) g._update(0.05);
    return {
      screen: g.ui.currentScreen,
      hitting: g.ui.currentScreen,
      mode: g.player.mode,
      screenEl: document.getElementById('screen-game')?.className,
      speed: +Math.hypot(g.ship.vx, g.ship.vz).toFixed(2),
      signHint: document.querySelector('#hint')?.innerText?.trim(),
      gl: g.renderer.getContext().getParameter(g.renderer.getContext().VERSION),
      canvas: [g.canvas.width, g.canvas.height],
    };
  });
  console.log('build state:', JSON.stringify(state));
  await frames(4);
  await page.screenshot({ path: `${OUT}/build-game.png` });
} catch (e) {
  console.error('TEST ERROR', e);
} finally {
  console.log('errors:', errors.slice(0, 10).join('\n') || '(none)');
  await browser.close();
}
