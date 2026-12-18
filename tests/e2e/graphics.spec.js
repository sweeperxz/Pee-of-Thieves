// E2E: графическая система (4 пресета, живые настройки, авто-детект, сохранение).
import { test, expect } from '@playwright/test';
import fs from 'node:fs';

const SHOTS = '/tmp/opencode/pw-e2e';
fs.mkdirSync(SHOTS, { recursive: true });

function watchErrors(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console.error: ${m.text()}`); });
  page.on('requestfailed', (r) => errors.push(`requestfailed: ${r.url()} ${r.failure()?.errorText || ''}`));
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`http ${r.status()}: ${r.url()}`); });
  return errors;
}

async function waitForGame(page) {
  await page.waitForFunction(
    () => window.__game && window.__game.ui && window.__game.ui.currentScreen !== 'loading',
    null,
    { timeout: 180_000 },
  );
}

async function nextFrames(page, n = 2) {
  await page.evaluate((count) => new Promise((res) => {
    let i = 0;
    const tick = () => { if (++i >= count) res(); else requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }), n);
}

test('графика: 4 пресета, живые опции, авто-детект и сброс', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = watchErrors(page);
  await page.goto('/');
  await waitForGame(page);
  await page.evaluate(() => { const g = window.__game; g.settings.quality = 'low'; g.applySettings(false); });

  // Menu -> settings -> Graphics tab
  await page.click('#btn-settings');
  await expect(page.locator('#panel[data-panel="settings"]')).toBeVisible();
  await page.click('[data-action="settings-tab"][data-id="graphics"]');
  await expect(page.locator('[data-setting="quality"]')).toBeVisible();

  // Every graphics control is present.
  for (const key of ['quality', 'resolutionScale', 'adaptiveResolution', 'shadowQuality', 'waterQuality',
    'reflectionQuality', 'antiAliasing', 'ambientOcclusion', 'bloom', 'vignette', 'textureQuality',
    'particleQuality', 'vsync', 'frameLimit']) {
    await expect(page.locator(`#panel-card [data-setting="${key}"]`)).toHaveCount(1);
  }
  await expect(page.locator('[data-action="auto-graphics"]')).toBeVisible();
  await expect(page.locator('[data-action="reset-graphics"]')).toBeVisible();

  // Cycle all four presets through the real select and check live application.
  const expected = {
    low: { shadow: 'low', water: 0, refl: 0, tex: 0, aa: 'off', ao: false, bloom: false, pr: 0.75 },
    medium: { shadow: 'medium', water: 1, refl: 1, tex: 1, aa: 'fxaa', ao: false, bloom: true, pr: 1 },
    high: { shadow: 'high', water: 2, refl: 2, tex: 2, aa: 'smaa', ao: true, bloom: true, pr: 1 },
    ultra: { shadow: 'ultra', water: 3, refl: 3, tex: 3, aa: 'msaa', ao: true, bloom: true, pr: 1 },
  };
  const seen = {};
  for (const q of ['low', 'medium', 'high', 'ultra']) {
    await page.selectOption('#panel-card [data-setting="quality"]', q);
    await expect(page.locator('#panel-card [data-setting="quality"]')).toHaveValue(q);
    const st = await page.evaluate(() => {
      const g = window.__game;
      const a = g.graphics.applied;
      const post = g.graphics.post;
      // Class names are minified in production builds, so resolve passes by identity.
      const passName = (p) => p === post.renderPass ? 'RenderPass' : p === post.outputPass ? 'OutputPass'
        : p === post.bloomPass ? 'UnrealBloomPass' : p === post.gtaoPass ? 'GTAOPass'
          : p === post.smaaPass ? 'SMAAPass' : p === post.fxaaPass ? 'FXAAPass'
            : p === post.vignettePass ? 'VignettePass' : 'Other';
      return {
        q: a.quality, shadow: a.shadow, water: a.water, refl: a.reflection, tex: a.texture,
        aa: a.post.aa, samples: a.post.samples, ao: a.post.ao, bloom: a.post.bloom,
        vignette: a.post.vignette, tone: a.toneMapping, pr: +a.pixelRatio.toFixed(2),
        passes: g.composer.passes.map(passName),
        settings: { shadowQuality: g.settings.shadowQuality, waterQuality: g.settings.waterQuality, resolutionScale: g.settings.resolutionScale, antiAliasing: g.settings.antiAliasing },
        ocean: { water: g.ocean.waterQuality, reflection: g.ocean.reflectionQuality, wd: g.ocean.uniforms.uWaveDetail?.value },
        sky: g.sky.reflectionQuality,
      };
    });
    seen[q] = st;
    const e = expected[q];
    expect(st.q).toBe(q);
    expect(st.shadow).toBe(e.shadow);
    expect(st.water).toBe(e.water);
    expect(st.refl).toBe(e.refl);
    expect(st.tex).toBe(e.tex);
    expect(st.ao).toBe(e.ao);
    expect(st.bloom).toBe(e.bloom);
    expect(st.tone).toBe('aces');
    expect(st.pr).toBeCloseTo(e.pr, 2);
    expect(st.ocean.water).toBe(e.water);
    expect(st.ocean.reflection).toBe(e.refl);
    expect(st.sky).toBe(e.refl);
    expect(st.passes[0]).toBe('RenderPass');
    expect(st.passes).toContain('OutputPass');
    if (e.aa === 'msaa') {
      expect(['msaa', 'smaa']).toContain(st.aa);
      if (st.aa === 'msaa') expect(st.samples).toBe(4);
    } else {
      expect(st.aa).toBe(e.aa);
      expect(st.samples).toBe(0);
    }
    if (q === 'low') expect(st.ocean.wd).toBeCloseTo(0.35, 2);
  }
  // AO pass present for high/ultra, absent for low; bloom absent on low.
  expect(seen.high.passes.some((n) => /GTAO/.test(n))).toBe(true);
  expect(seen.ultra.passes.some((n) => /GTAO/.test(n))).toBe(true);
  expect(seen.low.passes.some((n) => /Bloom|GTAO/.test(n))).toBe(false);
  expect(seen.medium.passes.some((n) => /Bloom/.test(n))).toBe(true);
  expect(seen.medium.passes.some((n) => /GTAO/.test(n))).toBe(false);
  await page.screenshot({ path: `${SHOTS}/07-graphics-ultra.png` });

  // Per-option override: shadow quality + AA on the fly (without touching overall preset).
  await page.selectOption('#panel-card [data-setting="shadowQuality"]', 'low');
  await expect.poll(() => page.evaluate(() => window.__game.graphics.applied.shadow)).toBe('low');
  await page.selectOption('#panel-card [data-setting="antiAliasing"]', 'fxaa');
  await expect.poll(() => page.evaluate(() => window.__game.graphics.applied.post.aa)).toBe('fxaa');
  // resolutionScale slider (0.5 -> half canvas width).
  await page.evaluate(() => {
    const el = document.querySelector('#panel-card [data-setting="resolutionScale"]');
    el.value = '0.5';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const half = await page.evaluate(() => ({ pr: window.__game.graphics._effectivePR, w: window.__game.canvas.width }));
  expect(half.pr).toBeCloseTo(0.5, 2);
  expect(half.w).toBe(Math.round(1280 * 0.5));

  // Auto-detect picks a recommended preset (SwiftShader -> low).
  await page.click('[data-action="auto-graphics"]');
  const auto = await page.evaluate(() => ({
    info: window.__game.getGraphicsInfo(), q: window.__game.settings.quality, applied: window.__game.graphics.applied.quality,
  }));
  expect(auto.q).toBe(auto.info.recommended);
  expect(auto.applied).toBe(auto.info.recommended);
  expect(auto.info.gpu.length).toBeGreaterThan(0);

  // Reset graphics keeps audio/controls intact and restores defaults.
  await page.evaluate(() => { window.__game.settings.master = 0.42; });
  await page.click('[data-action="reset-graphics"]');
  const afterReset = await page.evaluate(() => {
    const g = window.__game;
    return { q: g.settings.quality, shadow: g.settings.shadowQuality, aa: g.settings.antiAliasing, res: g.settings.resolutionScale, master: g.settings.master };
  });
  expect(afterReset).toEqual({ q: 'high', shadow: 'high', aa: 'smaa', res: 1, master: 0.42 });

  // Back to menu.
  await page.click('#panel-card [data-action="back"]');
  await expect(page.locator('#panel')).toBeHidden();
  expect(errors).toEqual([]);
});

test('графика: настройки сохраняются в localStorage и переживают перезагрузку', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = watchErrors(page);
  await page.goto('/');
  await waitForGame(page);
  await page.evaluate(() => {
    const g = window.__game;
    g.settings.quality = 'ultra';
    g.applySettings(true);
    g.settings.adaptiveResolution = false;
    g.settings.antiAliasing = 'fxaa';
    g.settings.bloom = false;
    g.settings.vignette = false;
    g.settings.resolutionScale = 0.9;
    g.settings.frameLimit = 60;
    g.settings.vsync = false;
    g.applySettings(true);
  });
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('cursed_seas_settings_v1') || '{}'));
  expect(saved.quality).toBe('ultra');
  expect(saved.antiAliasing).toBe('fxaa');
  expect(saved.bloom).toBe(false);
  expect(saved.frameLimit).toBe(60);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForGame(page);
  const loaded = await page.evaluate(() => {
    const g = window.__game;
    const a = g.graphics.applied;
    return {
      q: g.settings.quality, aa: g.settings.antiAliasing, bloom: g.settings.bloom, vignette: g.settings.vignette,
      res: g.settings.resolutionScale, frameLimit: g.settings.frameLimit, vsync: g.settings.vsync,
      appliedQ: a.quality, appliedAA: a.post.aa, appliedBloom: a.post.bloom, appliedVignette: a.post.vignette,
      appliedShadow: a.shadow, appliedWater: a.water,
    };
  });
  expect(loaded).toMatchObject({
    q: 'ultra', aa: 'fxaa', bloom: false, vignette: false, res: 0.9, frameLimit: 60, vsync: false,
    appliedQ: 'ultra', appliedAA: 'fxaa', appliedBloom: false, appliedVignette: false, appliedShadow: 'ultra', appliedWater: 3,
  });
  await nextFrames(page, 2);
  expect(errors).toEqual([]);
});
