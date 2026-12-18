import { defineConfig } from '@playwright/test';

// Автоматические e2e-тесты (Playwright Test). Для интерактивного браузера используйте Playwright MCP.
// Системный Chrome + SwiftShader: в headless-режиме рендер медленный, поэтому таймауты большие.
// GAME_URL=http://127.0.0.1:4173/ npm run test:e2e — прогон по собранному preview (сервер поднять отдельно).
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome-stable';
const BASE_URL = process.env.GAME_URL || 'http://127.0.0.1:5173';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 180_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  outputDir: '/tmp/opencode/pw-test-results',
  use: {
    baseURL: BASE_URL,
    viewport: { width: 1280, height: 720 },
    screenshot: 'only-on-failure',
    trace: 'off',
    launchOptions: {
      executablePath: CHROME,
      args: [
        '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
        '--ignore-gpu-blocklist', '--no-sandbox', '--disable-dev-shm-usage',
        '--autoplay-policy=no-user-gesture-required',
      ],
    },
  },
  // Поднимает dev-сервер, если он ещё не запущен; уже работающий сервер переиспользуется.
  ...(process.env.GAME_URL ? {} : {
    webServer: {
      command: 'npm run dev -- --host 127.0.0.1 --port 5173 --strictPort',
      url: 'http://127.0.0.1:5173',
      reuseExistingServer: true,
      timeout: 120_000,
    },
  }),
});
