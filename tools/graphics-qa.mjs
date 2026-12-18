// Graphics quality QA: applies Low / Medium / High / Ultra live and captures identical scenes.
// Run: node tools/graphics-qa.mjs   (needs dev server on 127.0.0.1:5173 or GAME_URL)
// Output: /tmp/opencode/quality-<preset>-<view>.png and /tmp/opencode/quality-report.json
import fs from 'node:fs';
import { launch, waitGame, OUT, URL } from './harness.mjs';

const PRESETS = ['low', 'medium', 'high', 'ultra'];
const { browser, page } = await launch();
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console.error: ' + m.text().slice(0, 300)); });
page.on('requestfailed', (r) => errors.push('requestfailed: ' + r.url()));
page.on('response', (r) => { if (r.status() >= 400) errors.push(`http ${r.status()}: ${r.url()}`); });

const frames = (n = 2) => page.evaluate((n) => new Promise((res) => {
  let i = 0; const tick = () => { if (++i >= n) res(); else requestAnimationFrame(tick); }; requestAnimationFrame(tick);
}), n);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function applyPreset(q) {
  return page.evaluate((q) => {
    const g = window.__game;
    g.settings.quality = q;
    g.applySettings(true);
    // Deterministic comparisons: no adaptive scale drift while capturing.
    g.settings.adaptiveResolution = false;
    g.applySettings(false);
    const a = g.graphics.applied;
    const post = g.graphics.post;
    const passName = (p) => p === post.renderPass ? 'RenderPass' : p === post.outputPass ? 'OutputPass'
      : p === post.bloomPass ? 'UnrealBloomPass' : p === post.gtaoPass ? 'GTAOPass'
        : p === post.smaaPass ? 'SMAAPass' : p === post.fxaaPass ? 'FXAAPass'
          : p === post.vignettePass ? 'VignettePass' : 'Other';
    return {
      preset: q,
      settings: {
        resolutionScale: g.settings.resolutionScale, shadowQuality: g.settings.shadowQuality,
        waterQuality: g.settings.waterQuality, reflectionQuality: g.settings.reflectionQuality,
        antiAliasing: g.settings.antiAliasing, ambientOcclusion: g.settings.ambientOcclusion,
        bloom: g.settings.bloom, vignette: g.settings.vignette,
        textureQuality: g.settings.textureQuality, particleQuality: g.settings.particleQuality,
      },
      applied: {
        shadow: a.shadow, water: a.water, reflection: a.reflection, texture: a.texture,
        particles: a.particles, toneMapping: a.toneMapping, pixelRatio: a.pixelRatio,
        aa: a.post.aa, samples: a.post.samples, ao: a.post.ao, bloom: a.post.bloom, vignette: a.post.vignette,
      },
      passes: g.composer.passes.map(passName),
      canvas: [g.canvas.width, g.canvas.height],
      ocean: g.ocean.waterQuality !== undefined ? { water: g.ocean.waterQuality, reflection: g.ocean.reflectionQuality, uniforms: { wq: g.ocean.uniforms.uWaterQuality?.value, rq: g.ocean.uniforms.uReflectionQuality?.value, wd: g.ocean.uniforms.uWaveDetail?.value } } : null,
      sky: g.sky.reflectionQuality !== undefined ? { reflection: g.sky.reflectionQuality, cube: g.sky.cubeRT ? g.sky.cubeRT.width : null } : null,
    };
  }, q);
}

async function measureFrames(n = 3) {
  return page.evaluate((n) => new Promise((res) => {
    const times = []; let last = 0; let i = 0;
    const tick = (t) => {
      if (last) times.push(t - last); last = t;
      if (++i > n) res(times); else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }), n);
}

try {
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await waitGame(page, 240000);
  const report = { date: new Date().toISOString(), url: URL, gpu: null, scenes: [], presets: {}, errors: [] };

  // Scene A: main menu orbit over the moored Dutch ship.
  for (const q of PRESETS) {
    const info = await applyPreset(q);
    await frames(3);
    await page.screenshot({ path: `${OUT}/quality-${q}-menu.png` });
    report.presets[q] = info;
  }
  report.gpu = await page.evaluate(() => window.__game.getGraphicsInfo());

  // Enter gameplay once for Scene B (open sea, helm view, full sails, noon).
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
  for (const q of PRESETS) {
    const info = await applyPreset(q);
    await frames(3);
    const t0 = Date.now();
    await page.screenshot({ path: `${OUT}/quality-${q}-helm.png` });
    info.headlessFrameMs = await measureFrames(2);
    report.presets[q].helm = { ...info, shotMs: Date.now() - t0 };
  }

  report.errors = errors.slice(0, 20);
  fs.writeFileSync(`${OUT}/quality-report.json`, JSON.stringify(report, null, 2));
  for (const q of PRESETS) {
    const p = report.presets[q];
    console.log(q, '->', JSON.stringify({ shadow: p.applied.shadow, water: p.applied.water, refl: p.applied.reflection, tex: p.applied.texture, aa: p.applied.aa, ao: p.applied.ao, bloom: p.applied.bloom, pr: p.applied.pixelRatio, passes: p.passes, canvas: p.canvas, ocean: p.ocean && p.ocean.uniforms, sky: p.sky }));
  }
  console.log('gpu:', JSON.stringify({ gpu: report.gpu.gpu, recommended: report.gpu.recommended, software: report.gpu.software }));
  console.log('errors:', report.errors.join(' | ') || '(none)');
} catch (e) {
  console.error('QA ERROR', e);
  process.exitCode = 1;
} finally {
  await browser.close();
}
