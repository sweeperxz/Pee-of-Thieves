import { launch, waitGame, OUT, URL } from './harness.mjs';

const { browser, page, logs } = await launch();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

async function frames(n) {
  await page.evaluate((n) => new Promise((res) => {
    let i = 0;
    const tick = () => { if (++i >= n) res(); else requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }), n);
}

try {
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await waitGame(page, 180000);
  await page.evaluate(() => { const g = window.__game; g.settings.quality = 'low'; g.applySettings(false); });
  await frames(3);
  // measure fps
  const fps = await page.evaluate(() => new Promise((res) => {
    let n = 0; const t0 = performance.now();
    const tick = () => { n++; if (performance.now() - t0 > 2000) res(n / 2); else requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }));
  console.log('fps low quality 1280x720:', fps);

  // New game -> prologue
  await page.click('#btn-new');
  await frames(2);
  console.log('after new:', await page.evaluate(() => ({ screen: window.__game.ui.currentScreen, prologue: window.__game.ui.prologueOpen })));
  await page.screenshot({ path: `${OUT}/02-prologue.png` });

  // advance through prologue
  for (let i = 0; i < 8; i++) {
    const s = await page.evaluate(() => ({ screen: window.__game.ui.currentScreen, hidden: document.getElementById('screen-prologue').classList.contains('hidden') }));
    if (s.screen === 'game' || s.hidden) break;
    await page.click('#btn-prologue-next').catch(() => {});
    await frames(2);
  }
  await frames(3);
  const st = await page.evaluate(() => {
    const g = window.__game;
    return {
      screen: g.ui.currentScreen, saveEnabled: g._saveEnabled, stage: g.story.stage,
      player: { pos: g.player.pos.toArray().map((v) => +v.toFixed(2)), mode: g.player.mode, alive: g.player.alive, hp: g.player.hp },
      lock: !!document.pointerLockElement, panel: g.ui.currentPanel, paused: g.isPaused,
      hudClass: document.getElementById('hud').className,
      objective: g.currentObjective,
      dialogueOpen: g.ui.dialogueOpen,
    };
  });
  console.log('gameplay state:', JSON.stringify(st, null, 1));
  await page.screenshot({ path: `${OUT}/03-game-start.png` });

  // try walking forward 2 seconds of game sim
  const before = await page.evaluate(() => window.__game.player.pos.toArray());
  await page.keyboard.down('KeyW');
  await frames(40);
  await page.keyboard.up('KeyW');
  const after = await page.evaluate(() => ({ pos: window.__game.player.pos.toArray(), panel: window.__game.ui.currentPanel, paused: window.__game._panelPaused }));
  console.log('walk before/after:', before.map((v) => +v.toFixed(2)), after.pos.map((v) => +v.toFixed(2)), 'panel:', after.panel, 'paused:', after.paused);
  await frames(2);
  await page.screenshot({ path: `${OUT}/04-game-walk.png` });
} catch (e) {
  console.error('TEST ERROR', e);
  try { await page.screenshot({ path: `${OUT}/03-error.png` }); } catch {}
} finally {
  console.log('--- errors ---');
  console.log(errors.slice(0, 20).join('\n'));
  console.log('--- logs tail ---');
  console.log(logs.slice(-15).join('\n'));
  await browser.close();
}
