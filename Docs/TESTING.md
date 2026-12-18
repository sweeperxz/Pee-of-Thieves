# TESTING.md — тестирование «Проклятых морей»

## 1. Быстрые команды

| Что | Команда |
|---|---|
| Сборка | `npm run build` |
| Dev-сервер | `npm run dev` (или `npm run dev -- --host 127.0.0.1 --port 5173 --strictPort`) |
| Preview сборки | `npm run preview` (порт 4173) |
| Быстрые e2e-тесты (Playwright Test) | `npm run test:e2e` |
| e2e по preview-сборке | `npm run preview` в фоне, затем `GAME_URL=http://127.0.0.1:4173/ npm run test:e2e` |
| Сценарные тесты (регрессия) | `npm run test:regression` (основной набор) / `npm run test:regression -- all` / `npm run test:regression -- combat boss` |
| Smoke продакшен-сборки | `npm run preview` в фоне, затем `GAME_URL=http://127.0.0.1:4173/ node tools/test-build.mjs` |
| Граф архитектуры | `graphify update .` (после изменений кода), `graphify query "..."` |

Окружение тестов: `/usr/bin/google-chrome-stable` (Chrome), headless, программный WebGL (`--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist --no-sandbox`). **В headless-режиме кадр может занимать ~0.5–1.5 с** — это нормально; логику прогоняй циклами `g._update(0.05)` внутри `page.evaluate`, а `requestAnimationFrame` жди только перед скриншотами.

## 2. Два уровня автотестов (разделение)

| Уровень | Инструмент | Где | Назначение |
|---|---|---|---|
| **E2E smoke + графика** | `@playwright/test` 1.66.0 (Playwright Test) | `playwright.config.js`, `tests/e2e/smoke.spec.js`, `tests/e2e/graphics.spec.js` | Загрузка приложения, отсутствие JS-ошибок и ошибок ресурсов, меню/пролог/HUD/панели, базовое взаимодействие с клавиатурой, скриншоты; 4 пресета графики, живые опции, авто-детект, сброс, сохранение настроек после перезагрузки |
| **Сценарная регрессия** | `playwright-core` + собственный `tools/harness.mjs` | `tools/test-*.mjs`, `tools/run-regression.mjs` | Глубокие игровые сценарии через `window.__game`: штурвал и паруса, бой, боссы и финал, контракты, сохранение/продолжение, настройки, пауза, визуал океана |

Интерактивное исследование в браузере — **Playwright MCP** (`opencode.jsonc` → `mcp.servers.playwright`, 25 инструментов `browser_*`): только для ручного/агентного изучения игры, не для CI. Автотесты — только Playwright Test и `tools/run-regression.mjs`.

## 3. Playwright Test (e2e)

- Конфигурация: `playwright.config.js` (ESM): `testDir: tests/e2e`, 1 worker, таймаут 180 с, `baseURL` из `GAME_URL` (по умолчанию `http://127.0.0.1:5173`), Chrome `executablePath` (`CHROME_PATH` или `/usr/bin/google-chrome-stable`), `webServer` автоматически поднимает `npm run dev -- --host 127.0.0.1 --port 5173 --strictPort` и переиспользует уже запущенный сервер (если `GAME_URL` не задан).
- Артефакты: `outputDir: /tmp/opencode/pw-test-results` (трейсы/скриншоты падений), скриншоты спеки — `/tmp/opencode/pw-e2e/`.
- `tests/e2e/smoke.spec.js`:
  1. **«меню загружается без JS-ошибок и битых ресурсов»** — `pageerror`, `console.error`, `requestfailed`, HTTP ≥ 400 → пустой список; заголовок, видимость `#screen-menu`, скрытие `#screen-loading`/`#hud`, WebGL 2, ненулевой canvas; скриншот `01-menu.png`.
  2. **«новая игра: пролог → HUD, штурвал (W) и панель настроек»** — клики `#btn-new`, `#btn-prologue-skip`; проверка `ui.currentScreen === 'game'`, `player.alive/mode`; `boardShip()+enterHelm()` → реальное нажатие `W` (`page.keyboard.down('KeyW')`) поднимает `ship.sailTarget`, подсказка «Отпустить штурвал»; `pauseGame()` → клик «Настройки» → слайдер FOV → «Назад» → «Продолжить»; скриншоты `02-prologue.png` … `05-settings.png`.
  3. **«панели “Управление”, “Об игре”, “Настройки” открываются поверх меню»** — регрессия z-index (`#panel` 80 > `#screen-menu` 60), наличие контента, закрытие по `[data-action="back"]`; скриншот `06-menu-about.png`.
- `tests/e2e/graphics.spec.js`:
  1. **«графика: 4 пресета, живые опции, авто-детект и сброс»** — через `#panel[data-panel="settings"]` → вкладка `graphics` последовательно включает Low/Medium/High/Ultra и сверяет `g.graphics.applied` (тени, вода, отражения, текстуры, AA/samples, AO, Bloom, виньетка, `pixelRatio`, проходы композера по ссылкам `post.*`, `ocean`/`sky` quality, `uWaveDetail`), меняет опции на лету (resolutionScale 0.5 → canvas 640, шум/тени и т.д.), авто-детект (`data-action="auto-graphics"` → в SwiftShader `low`), `reset-graphics` сохраняет мастер-громкость.
  2. **«графика: настройки сохраняются в localStorage и переживают перезагрузку»** — выставляет пресет и опции, reload, проверяет восстановление.
- Запуск: `npm run test:e2e` (сервер на 5173 поднимется сам или переиспользуется). Для preview-сборки: `GAME_URL=http://127.0.0.1:4173/ npm run test:e2e` при запущенном `npm run preview`.
- **Проверено:** `5 passed (2.7m)` на dev-сервере (smoke 3 + graphics 2), `2 passed (1.4m)` для `graphics.spec.js` на preview-сборке; см. `Docs/AI_ENVIRONMENT_REPORT.md` и `Docs/GRAPHICS_QA_REPORT.md`.

### Как добавить e2e-тест

1. Новый `tests/e2e/<тема>.spec.js` (или блок в `smoke.spec.js`): импорт `test, expect` из `@playwright/test`; использовать `waitForGame`-подобное ожидание `window.__game.ui.currentScreen !== 'loading'`.
2. Обязательно подключать сбор ошибок (`pageerror`, `console.error`, `requestfailed`, HTTP ≥ 400) и проверять `expect(errors).toEqual([])`.
3. Селекторы брать из стабильных id/атрибутов (`#btn-*`, `#panel[data-panel]`, `[data-action]`, `[data-setting]`), а не из текста, где возможно.
4. Тяжёлые игровые проверки не дублировать в e2e — для них есть `tools/test-*.mjs`.

## 4. Сценарные тесты `tools/test-*.mjs`

`tools/harness.mjs` экспортирует `launch()` (Chromium/Chrome headless со SwiftShader-флагами, viewport 1280×720, сбор логов), `waitGame(page, timeout)`, `OUT = '/tmp/opencode'`, `URL = process.env.GAME_URL || 'http://127.0.0.1:5173/'`.

| Файл | Что проверяет | Скриншоты |
|---|---|---|
| `test-menu.mjs` | загрузка, экран меню, параметры рендера | `01-menu.png` |
| `test-play.mjs` | новая игра, пролог, ходьба, pointer lock, FPS | `03`–`05` |
| `test-flow.mjs` | ранний сценарий: HUD, дух Билла, диалог, смена стадии | `06`–`08` |
| `test-sail.mjs` | штурвал (`W`/`A`), паруса/руль/скорость, высадка, доска контрактов, верфь (покупка/ремонт), оружейная (скины), карта, журнал, пауза, закат/ночь | `10`–`23` |
| `test-combat.mjs` | сабля (комбо 3 удара), пистоль, мушкетон, урон игроку, смерть, возрождение | `30`–`36` |
| `test-boss.mjs` | 3 Владыки → ключи → могила (удержание `E`) → финальный босс (фаза II) → финальный экран → «Свободные моря» | `40`–`49` |
| `test-flow2.mjs` | клад (удержание `E`), доставка ящика, охота, сохранение → перезагрузка → «Продолжить», заморозка паузы, настройки/FOV/сброс, потеря pointer lock → пауза, выход в меню, панели меню, подтверждения, новая игра | `50`–`65` |
| `test-ocean.mjs` | визуал моря с пирса и со штурвала: день / закат / ночь | `ocean-*.png` |
| `graphics-qa.mjs` | прогон пресетов Low/Medium/High/Ultra: меню + море/штурвал, `quality-report.json` (применённые опции, проходы, canvas, ocean/sky, GPU/рекомендация) | `quality-<preset>-menu.png`, `quality-<preset>-helm.png` |
| `test-build.mjs` | smoke продакшен-сборки на `vite preview` (`GAME_URL` обязателен) | `build-menu.png`, `build-game.png` |

- Одиночный запуск: `node tools/test-combat.mjs` (нужен запущенный dev-сервер или `GAME_URL`).
- **`tools/run-regression.mjs`** (`npm run test:regression`): сам проверяет доступность `GAME_URL` (по умолчанию `http://127.0.0.1:5173`), при необходимости поднимает Vite, последовательно запускает тесты с таймаутом 12 мин каждый и печатает сводку PASS/FAIL. Основной набор: `test-menu`, `test-sail`, `test-combat`, `test-boss`, `test-flow2`; `-- all` — все сценарные (кроме `test-build`), `-- combat boss` — выборочно.
- Тесты используют `window.__game`: `g.settings.quality='low'; g.applySettings(false)` для ускорения, `g._update(0.05)` для симуляции, `g._eDown=true` для удержания `E`, прямые вызовы `g.player.*`, `g.ship.*`, `g.skeletonManager.spawn(...)`, `g.buyUpgrade(...)` и т.д.

## 5. Проверка продакшен-сборки

```bash
npm run build
npm run preview -- --host 127.0.0.1 --port 4173 --strictPort &   # или в отдельном терминале: npm run preview
GAME_URL=http://127.0.0.1:4173/ node tools/test-build.mjs       # меню, старт, штурвал, WebGL 2, 0 ошибок
GAME_URL=http://127.0.0.1:4173/ npm run test:e2e                 # e2e smoke по собранной версии
```

Ожидаемо: сборка Vite ~1.4 с, бандл JS ~1.09 МБ (gzip ~328 КБ) + отдельный чанк GLTFLoader + CSS ~116 КБ (gzip ~36 КБ) + шрифты; предупреждение о размере чанка > 500 КБ — известно, не ошибка.

## 6. Playwright MCP (интерактивно)

- Конфигурация: `opencode.jsonc` → `mcp.servers.playwright` (локальный, `npx @playwright/mcp@0.0.88`, `--browser chrome --headless --isolated --no-sandbox --viewport-size 1280x720 --output-dir /tmp/opencode/playwright-mcp`, `protocol: legacy`).
- Доступ: 25 инструментов `browser_*` в Code Mode (`tools.playwright.browser_navigate`, `browser_evaluate`, `browser_take_screenshot`, `browser_click`, …).
- Разрешённые пути для файлов: корень проекта и `/tmp/opencode/playwright-mcp` (настройка `--output-dir`); скриншоты без имени сохраняются туда.
- Dev-сервер должен быть запущен (`npm run dev` на 5173) — Playwright MCP сам его не поднимает.
- Проверено: навигация на `http://127.0.0.1:5173/`, `window.__game.ui.currentScreen === 'menu'`, 0 ошибок консоли, скриншот меню, закрытие браузера.

## 7. Чек-лист QA перед сдачей

- [ ] `npm run build` — без ошибок.
- [ ] `npm run test:e2e` — все тесты зелёные, ошибок консоли/сети нет.
- [ ] Профильные `npm run test:regression -- <...>` — PASS (для крупных изменений — `qa-reviewer` отдельно).
- [ ] Для preview-изменений — `test-build.mjs` / e2e с `GAME_URL=4173`.
- [ ] Публичные контракты и id/классы, используемые тестами, не сломаны (или тесты/доки обновлены архитектором).
- [ ] `graphify update .` после изменения кода.
- [ ] Скриншоты ключевых экранов просмотрены (визуальные регрессии: море, HUD, панели).

## 8. Известные ограничения

- Нет unit-тестов и тестового фреймворка для отдельных функций (используются интеграционные сценарии в браузере).
- Нет автоматического сравнения скриншотов (pixel-diff/visual regression baseline) — только сохранение кадров для просмотра.
- Нет замеров FPS/производительности в автотестах; в headless SwiftShader время кадра нерепрезентативно.
- Тесты завязаны на `window.__game` и конкретные id/селекторы; при рефакторинге UI/ядра их нужно обновлять синхронно (владелец — `game-architect`).
- `test-play.mjs` и `test-flow.mjs` — ранние тесты (оставлены для истории); основной регрессионный набор — `test-menu/sail/combat/boss/flow2/ocean` + `test-build`.
