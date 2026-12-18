import { launch, waitGame, OUT, URL } from './harness.mjs';

const { browser, page, logs } = await launch();
const t0 = Date.now();
try {
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await waitGame(page, 180000);
  console.log('boot ms:', Date.now() - t0);
  // force low quality for faster headless software rendering
  await page.evaluate(() => {
    const g = window.__game;
    g.settings.quality = 'low';
    g.applySettings(false);
  });
  await page.waitForTimeout(3500);
  await page.screenshot({ path: `${OUT}/01-menu.png` });
  const info = await page.evaluate(() => {
    const g = window.__game;
    return {
      screen: g.ui.currentScreen, time: g.sky.time, night: g.sky.night, elapsed: g.elapsed,
      playerPos: g.player.pos.toArray(), playerMode: g.player.mode,
      ship: { x: g.ship.x, z: g.ship.z, yaw: g.ship.yaw, hp: g.ship.hp, maxHp: g.ship.maxHp },
      rendererInfo: g.renderer.info.render,
      domHudClass: document.getElementById('hud').className,
      menuHidden: document.getElementById('screen-menu').classList.contains('hidden'),
    };
  });
  console.log(JSON.stringify(info, null, 2));
} catch (e) {
  console.error('TEST ERROR', e);
  try { await page.screenshot({ path: `${OUT}/01-menu-error.png` }); } catch {}
} finally {
  console.log('--- logs ---');
  console.log(logs.slice(0, 60).join('\n'));
  await browser.close();
}
