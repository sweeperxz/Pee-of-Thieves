// Water FPS benchmark on the open-sea scene for low/high presets (GPU_HARDWARE=1 for real GPU).
// Run: GPU_HARDWARE=1 node tools/measure-fps.mjs [label]
import fs from 'node:fs';
import { launch, waitGame, OUT, URL } from './harness.mjs';

const label = process.argv[2] || 'run';
const PRESETS = ['low', 'high'];
const { browser, page } = await launch();
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console.error: ' + m.text().slice(0, 240)); });

async function applyPreset(q) {
  await page.evaluate((q) => {
    const g = window.__game;
    g.settings.quality = q;
    g.applySettings(true);
    g.settings.adaptiveResolution = false;
    g.applySettings(false);
  }, q);
}

async function measure(ms = 3000) {
  return page.evaluate((ms) => new Promise((res) => {
    const times = [];
    const start = performance.now();
    let last = start;
    const tick = (t) => {
      times.push(t - last); last = t;
      if (t - start < ms) requestAnimationFrame(tick);
      else {
        const sorted = times.slice(2).sort((a, b) => a - b);
        const avg = sorted.reduce((a, b) => a + b, 0) / Math.max(1, sorted.length);
        const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] || 0;
        res({
          frames: sorted.length,
          fps: +(1000 / avg).toFixed(1),
          avgMs: +avg.toFixed(2),
          p95Ms: +p95.toFixed(2),
          minFps: +(1000 / (sorted[sorted.length - 1] || 1)).toFixed(1),
        });
      }
    };
    requestAnimationFrame(tick);
  }), ms);
}

try {
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await waitGame(page, 240000);
  await page.evaluate(() => {
    const g = window.__game;
    g.startNewGame();
    g.onPrologueDone(true);
    g.ui.hideBanner();
    g.ui.hideDialogue();
    g.player.boardShip();
    g.player.enterHelm();
    const s = g.ship;
    s.setPosition(0, 120, -g.wind.windAngle);
    s.sailTarget = 1;
    for (let i = 0; i < 160; i++) g._update(0.05);
    g.player.pitch = -0.14;
    g.sky.time = 0.5;
    for (let i = 0; i < 6; i++) g._update(0.05);
  });
  const result = { label, date: new Date().toISOString(), gpu: null, presets: {}, errors: [] };
  result.gpu = await page.evaluate(() => {
    const i = window.__game.getGraphicsInfo();
    return { gpu: i.gpu, software: i.software };
  });
  for (const q of PRESETS) {
    await applyPreset(q);
    // warm-up
    await page.evaluate(() => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(res)))));
    const res = await measure(3000);
    result.presets[q] = res;
    console.log(q, JSON.stringify(res));
  }
  result.errors = errors.slice(0, 10);
  fs.writeFileSync(`${OUT}/fps-${label}.json`, JSON.stringify(result, null, 2));
  console.log('gpu:', JSON.stringify(result.gpu));
  console.log('errors:', result.errors.join(' | ') || '(none)');
} catch (e) {
  console.error('FPS ERROR', e);
  process.exitCode = 1;
} finally {
  await browser.close();
}
