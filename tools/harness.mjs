import { chromium } from 'playwright-core';
import fs from 'node:fs';

const OUT = '/tmp/opencode';
fs.mkdirSync(OUT, { recursive: true });
const URL = process.env.GAME_URL || 'http://127.0.0.1:5173/';

export async function launch() {
  const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome-stable',
    headless: true,
    args: [
      '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist', '--no-sandbox', '--disable-dev-shm-usage',
      '--autoplay-policy=no-user-gesture-required', '--window-size=1280,720',
    ],
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const logs = [];
  page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.stack || e.message}`));
  return { browser, context, page, logs };
}

export async function waitGame(page, timeout = 120000) {
  await page.waitForFunction(() => window.__game && window.__game.ui && window.__game.ui.currentScreen !== 'loading', null, { timeout });
}

export { OUT, URL };
