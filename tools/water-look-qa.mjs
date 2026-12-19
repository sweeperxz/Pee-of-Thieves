// Water look QA: captures open-sea / backlit / weather-preset screenshots without UI or lil-gui.
// Run: GPU_HARDWARE=1 node tools/water-look-qa.mjs [tag]
import fs from 'node:fs';
import { launch, waitGame, OUT, URL } from './harness.mjs';

const tag = process.argv[2] || 'look';
const { browser, page } = await launch();
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console.error: ' + m.text().slice(0, 240)); });
const frames = (n = 3) => page.evaluate((n) => new Promise((res) => {
  let i = 0; const tick = () => { if (++i >= n) res(); else requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}), n);

try {
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await waitGame(page, 240000);
  await page.evaluate(() => {
    const g = window.__game;
    g.settings.quality = 'high'; g.applySettings(true);
    g.settings.adaptiveResolution = false; g.applySettings(false);
    g.startNewGame(); g.onPrologueDone(true);
    g.ui.hideBanner(); g.ui.hideDialogue(); g.ui.hideHint();
    g.ui.hud.style.display = 'none';
    document.querySelectorAll('.lil-gui').forEach((e) => { e.style.display = 'none'; });
    g.player.boardShip(); g.player.enterHelm();
    g.player.invuln = 999; g.player.pitch = -0.10;
    g.ship.sailTarget = 1; g.ship.sailAmount = 1;
  });
  const scenes = [
    { name: 'day', time: 0.5, preset: 'breeze', towardSun: false },
    { name: 'backlit', time: 0.33, preset: 'breeze', towardSun: true },
    { name: 'sunset', time: 0.735, preset: 'breeze', towardSun: true },
    { name: 'calm', time: 0.5, preset: 'calm', towardSun: false },
    { name: 'storm', time: 0.5, preset: 'storm', towardSun: false },
  ];
  for (const sc of scenes) {
    await page.evaluate((sc) => {
      const g = window.__game;
      g.ocean.setWeatherPreset(sc.preset);
      g.sky.time = sc.time;
      for (let i = 0; i < 4; i++) g._update(0.05);
      const s = g.sky.sunDir;
      const yaw = sc.towardSun ? Math.atan2(-s.x, -s.z) : 0;
      g.ship.setPosition(0, 120, yaw);
      g.player.pitch = sc.towardSun ? -0.05 : -0.10;
      if (g.sky.updateEnvironment) g.sky.updateEnvironment(true);
      for (let i = 0; i < 20; i++) g._update(0.05);
      if (g.sky.updateEnvironment) g.sky.updateEnvironment(true);
    }, sc);
    await frames(4);
    await page.screenshot({ path: `${OUT}/${tag}-${sc.name}.png` });
    console.log('shot', `${tag}-${sc.name}.png`);
  }
} catch (e) {
  console.error('LOOK QA ERR', e);
  process.exitCode = 1;
} finally {
  console.log('errors:', errors.slice(0, 8).join(' | ') || '(none)');
  await browser.close();
}
