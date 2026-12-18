import { launch, waitGame, OUT, URL } from './harness.mjs';
const { browser, page, logs } = await launch();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const frames = (n = 2) => page.evaluate((n) => new Promise((res) => {
  let i = 0; const tick = () => { if (++i >= n) res(); else requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}), n);

try {
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await waitGame(page, 180000);
  await page.evaluate(() => {
    const g = window.__game;
    g.settings.quality = 'low'; g.applySettings(false);
    g.startNewGame(); g.onPrologueDone(true); g.ui.hideBanner(); g.ui.hideDialogue();
    g.player.boardShip(); g.player.enterHelm();
    g.ship.setPosition(g.state.shipX || 40, (g.state.shipZ || 250) - 20, g.ship.yaw);
    g.ship.sailTarget = 1; g.ship.sailAmount = 1;
    g.player.hp = 100;
    g._clearChests?.();
  });
  const sim = (n) => page.evaluate((n) => { const g = window.__game; for (let i = 0; i < n; i++) g._update(0.05); }, n);
  await sim(30);
  for (const [name, time, extra] of [['day', 0.5, 0], ['sunset', 0.748, 0], ['night', 0.93, 0]]) {
    await page.evaluate(({ time }) => { const g = window.__game; g.sky.time = time; g.player.pitch = -0.08; for (let i = 0; i < 4; i++) g._update(0.05); }, { time });
    await frames(3);
    await page.screenshot({ path: `${OUT}/ocean-${name}.png` });
  }
  // free camera on foot at beach looking out to sea at day
  await page.evaluate(() => {
    const g = window.__game;
    g.player.exitHelm();
    const isl = g.world.getStartIsland();
    const px = isl.dockEnd.x - isl.out.x * 16, pz = isl.dockEnd.z - isl.out.z * 16;
    g.player.placeOnLand(px, pz, Math.atan2(-isl.out.x, -isl.out.z));
    g.player.pitch = -0.07;
    g.sky.time = 0.5;
    for (let i = 0; i < 4; i++) g._update(0.05);
    g.ui.hud.style.display = 'none';
  });
  await frames(3);
  await page.screenshot({ path: `${OUT}/ocean-beach.png` });
  await page.evaluate(() => { const g = window.__game; g.sky.time = 0.93; for (let i = 0; i < 4; i++) g._update(0.05); });
  await frames(3);
  await page.screenshot({ path: `${OUT}/ocean-beach-night.png` });
  console.log('sea state:', await page.evaluate(() => ({ seaState: window.__game.seaState, wind: window.__game.windStrength, speed: window.__game.ship.speed })));
} catch (e) { console.error('ERR', e); } finally {
  console.log('errors:', errors.slice(0, 10).join('\n'));
  await browser.close();
}
