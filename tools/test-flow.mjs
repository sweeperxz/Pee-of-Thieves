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
  await frames(2);
  // start game and skip prologue directly
  await page.evaluate(() => { const g = window.__game; g.startNewGame(); g.onPrologueDone(true); });
  await frames(4);
  console.log(await page.evaluate(() => ({ screen: window.__game.ui.currentScreen, hud: document.getElementById('hud').className })));
  await page.screenshot({ path: `${OUT}/05-hud.png` });
  // go near ghost and talk
  await page.evaluate(() => {
    const g = window.__game;
    const isl = g.world.getIslandById('black_sand');
    const gh = g.world.interactables.find((i) => i.type === 'ghost');
    g.player.placeOnLand(gh.pos.x + 1.6, gh.pos.z + 1.2);
    g.player.alive = true;
  });
  await frames(3);
  console.log('hint near ghost:', await page.evaluate(() => ({ hint: window.__game._hint, hintEl: document.getElementById('hint').className, hintText: document.getElementById('hint-text').textContent })));
  await page.screenshot({ path: `${OUT}/06-ghost.png` });
  // press E to talk
  await page.keyboard.press('KeyE');
  await frames(3);
  console.log('dialogue:', await page.evaluate(() => ({ open: window.__game.ui.dialogueOpen, text: document.getElementById('dialogue-text')?.textContent?.slice(0, 80) })));
  await page.screenshot({ path: `${OUT}/07-dialogue.png` });
  // advance dialogue via E repeatedly
  for (let i = 0; i < 20; i++) {
    const open = await page.evaluate(() => window.__game.ui.dialogueOpen);
    if (!open) break;
    await page.keyboard.press('KeyE');
    await frames(1);
  }
  await frames(2);
  console.log('after dialogue:', await page.evaluate(() => ({ stage: window.__game.story.stage, dialogueOpen: window.__game.ui.dialogueOpen, screen: window.__game.ui.currentScreen })));
  await page.screenshot({ path: `${OUT}/08-after-ghost.png` });
} catch (e) {
  console.error('TEST ERROR', e);
} finally {
  console.log('--- errors ---');
  console.log(errors.slice(0, 15).join('\n'));
  console.log('--- logs tail ---');
  console.log(logs.slice(-8).join('\n'));
  await browser.close();
}
