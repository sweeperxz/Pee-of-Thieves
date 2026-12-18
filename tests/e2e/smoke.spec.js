// E2E smoke-тесты «Проклятых морей» (Playwright Test).
// Быстрые сценарии уровня UI/загрузки; глубокие игровые симуляции — в tools/test-*.mjs.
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
    { timeout: 120_000 },
  );
}

async function nextFrames(page, n = 2) {
  await page.evaluate((count) => new Promise((res) => {
    let i = 0;
    const tick = () => { if (++i >= count) res(); else requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }), n);
}

async function lowQuality(page) {
  await page.evaluate(() => {
    const g = window.__game;
    g.settings.quality = 'low';
    g.applySettings(false);
  });
}

test('меню загружается без JS-ошибок и битых ресурсов', async ({ page }) => {
  const errors = watchErrors(page);
  const t0 = Date.now();
  await page.goto('/');
  await waitForGame(page);
  await lowQuality(page);
  await nextFrames(page, 3);

  await expect(page).toHaveTitle(/Проклятые моря/);
  await expect(page.locator('#screen-menu')).toBeVisible();
  await expect(page.locator('#screen-loading')).toBeHidden();
  await expect(page.locator('#btn-new')).toBeEnabled();
  await expect(page.locator('#hud')).toBeHidden();

  const info = await page.evaluate(() => {
    const g = window.__game;
    const gl = g.renderer.getContext();
    return {
      webgl: gl.getParameter(gl.VERSION),
      canvas: [g.canvas.width, g.canvas.height],
      drawCalls: g.renderer.info.render.calls,
      elapsed: g.elapsed,
    };
  });
  console.log(`boot ${Date.now() - t0} ms`, JSON.stringify(info));
  expect(info.webgl).toContain('WebGL');
  expect(info.canvas[0]).toBeGreaterThan(0);
  expect(info.canvas[1]).toBeGreaterThan(0);

  await page.screenshot({ path: `${SHOTS}/01-menu.png` });
  expect(errors).toEqual([]);
});

test('новая игра: пролог → HUD, штурвал (W) и панель настроек', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await waitForGame(page);
  await lowQuality(page);

  await expect(page.locator('#btn-new')).toBeVisible();
  await page.click('#btn-new');
  await expect(page.locator('#screen-prologue')).toBeVisible();
  await expect(page.locator('#btn-prologue-skip')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/02-prologue.png` });

  await page.click('#btn-prologue-skip');
  await nextFrames(page, 2);
  await expect(page.locator('#screen-prologue')).toBeHidden();
  await expect(page.locator('#hud')).toBeVisible();
  const start = await page.evaluate(() => {
    const g = window.__game;
    return {
      screen: g.ui.currentScreen, alive: g.player.alive, mode: g.player.mode,
      objective: document.getElementById('obj-title')?.textContent || '',
    };
  });
  expect(start.screen).toBe('game');
  expect(start.alive).toBe(true);
  expect(start.mode).toBe('foot');
  expect(start.objective.length).toBeGreaterThan(0);
  await page.screenshot({ path: `${SHOTS}/03-gameplay.png` });

  // Штурвал: садимся на корабль и за штурвал, затем реальным нажатием W поднимаем паруса.
  await page.evaluate(() => {
    const g = window.__game;
    g.player.boardShip();
    g.player.enterHelm();
  });
  await nextFrames(page, 2);
  await expect(page.locator('#steer-hud')).toBeVisible();
  const sailBefore = await page.evaluate(() => window.__game.ship.sailTarget);
  await page.keyboard.down('KeyW');
  await nextFrames(page, 4);
  await page.keyboard.up('KeyW');
  const helm = await page.evaluate(() => {
    const g = window.__game;
    return {
      sailTarget: g.ship.sailTarget, mode: g.player.mode,
      hint: document.getElementById('hint-text')?.textContent || '',
    };
  });
  expect(helm.mode).toBe('helm');
  expect(helm.sailTarget).toBeGreaterThan(sailBefore);
  expect(helm.hint).toContain('Отпустить штурвал');
  await page.screenshot({ path: `${SHOTS}/04-helm.png` });

  // Пауза → настройки → назад → продолжить.
  await page.evaluate(() => window.__game.pauseGame());
  await nextFrames(page, 2);
  await expect(page.locator('#panel[data-panel="pause"]')).toBeVisible();
  await page.click('[data-action="pause-settings"]');
  await expect(page.locator('#panel[data-panel="settings"]')).toBeVisible();
  await expect(page.locator('#panel [data-setting="fov"]')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/05-settings.png` });
  await page.click('[data-action="back"]');
  await expect(page.locator('#panel[data-panel="pause"]')).toBeVisible();
  await page.click('[data-action="pause-resume"]');
  await nextFrames(page, 2);
  await expect(page.locator('#panel')).toBeHidden();
  expect(await page.evaluate(() => window.__game.ui.currentScreen)).toBe('game');

  expect(errors).toEqual([]);
});

test('панели «Управление», «Об игре», «Настройки» открываются поверх меню', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await waitForGame(page);

  const panels = [
    ['#btn-controls', 'controls', '.ctrl-row'],
    ['#btn-about', 'about', '.about-item'],
    ['#btn-settings', 'settings', '[data-setting="master"]'],
  ];
  for (const [btn, name, selector] of panels) {
    await page.click(btn);
    const panel = page.locator(`#panel[data-panel="${name}"]`);
    await expect(panel).toBeVisible();
    expect(await panel.locator(selector).count()).toBeGreaterThan(0);

    // Регрессия: панель должна быть выше экрана меню (z-index) и перехватывать клики.
    const layer = await page.evaluate(() => {
      const p = document.getElementById('panel');
      const m = document.getElementById('screen-menu');
      const top = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
      return {
        panelZ: Number(getComputedStyle(p).zIndex) || 0,
        menuZ: Number(getComputedStyle(m).zIndex) || 0,
        panelOnTop: !!(top && top.closest('#panel')),
      };
    });
    expect(layer.panelZ).toBeGreaterThan(layer.menuZ);
    expect(layer.panelOnTop).toBe(true);

    if (name === 'about') await page.screenshot({ path: `${SHOTS}/06-menu-about.png` });
    await page.click('[data-action="back"]');
    await expect(page.locator('#panel')).toBeHidden();
    await expect(page.locator('#screen-menu')).toBeVisible();
  }
  expect(errors).toEqual([]);
});
