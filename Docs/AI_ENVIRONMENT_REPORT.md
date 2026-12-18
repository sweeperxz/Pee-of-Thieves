# AI_ENVIRONMENT_REPORT.md — отчёт о настройке AI-среды разработки

**Дата:** 2026-12-18
**Проект:** `/home/max/Documents/Default Project` («Проклятые моря: Пират и Швабра»)
**Система:** CachyOS Linux x86_64, Wayland/X11 (`DISPLAY=:0`), 211 ГБ свободно
**Итог:** среда «AI Game Studio» на OpenCode V2 настроена и проверена. Игровая логика и исходники игры не изменялись.

---

## 1. Сводка статусов

| Компонент | Версия | Статус | Где настроен |
|---|---|---|---|
| OpenCode | v2.5.1 (V2) | работал, конфигурация валидна | `opencode.jsonc` (корень проекта), `.opencode/**` |
| Three.js Game Skills | 10 навыков, upstream `def2d5b` | ✅ установлены и обнаруживаются | `.opencode/skills/threejs-*` |
| Graphify Skill + plugin | graphify 0.9.131 | ✅ установлены, работают | `.opencode/skills/graphify/`, `.opencode/plugins/graphify.js` |
| Ponytail | 5.4.0 | ✅ подключён, активен (level `full`) | `opencode.jsonc` → `plugins` |
| Context7 | remote MCP (Context7 4.9.14) | ✅ connected, отвечает | `opencode.jsonc` → `mcp.servers.context7` |
| Blender | 5.3.1 (portable, GUI) + официальный аддон «MCP» 1.0.3 | ✅ установлен, аддон включён, мост active | `~/Documents/blender-5.3.1-linux-x64/blender`, `~/.config/blender/5.3/extensions/user_default/mcp/` |
| Blender MCP | официальный Blender Lab `blender-mcp` 1.0.3 (26 tools) | ✅ connected, проверен на реальных операциях в GUI Blender | `opencode.jsonc` → `mcp.servers.blender`, `scripts/blender-mcp-server.sh` (headless-фолбэк) |
| Graphify (граф + MCP) | graphifyy 0.9.131 (13 MCP tools) | ✅ граф построен (657 узлов / 1711 рёбер / 21 сообщество), MCP connected | `opencode.jsonc` → `mcp.servers.graphify`, `graphify-out/` |
| Playwright MCP | @playwright/mcp 0.0.88 (25 tools) | ✅ connected, открыл локальную игру | `opencode.jsonc` → `mcp.servers.playwright` |
| Playwright Test | @playwright/test 1.66.0 | ✅ 3/3 e2e-теста (dev и preview) | `playwright.config.js`, `tests/e2e/smoke.spec.js` |
| Сценарная регрессия | playwright-core 1.66.0 + harness | ✅ runner и тесты работают | `tools/run-regression.mjs`, `tools/test-*.mjs` |
| Субагенты | 7 ролей | ✅ обнаруживаются, ограничения работают | `.opencode/agents/*.md` |
| Документация | 7 документов + AGENTS.md | ✅ создана | `AGENTS.md`, `Docs/**` |
| Serena | — | ⏸ оценена, намеренно не подключена | см. ADR-011 |
| Git | 2.56.1 | ✅ репозиторий инициализирован, базовый коммит `8f88148` | `.git/`, `.gitignore` |

---

## 2. Аудит «до» (что было обнаружено)

- **Проект:** Three.js-игра «Проклятые моря» (31 модуль в `src/`, ~12 450 строк), Vite-сборка, `index.html`, `README.md`, `tools/` с 9 сценарными тестами на `playwright-core` + `tools/harness.mjs`.
- **Версии:** Node.js **v26.15.1**, npm **11.21.3** (pnpm/bun не установлены), Three.js **0.187.0**, Vite **7.3.8** (в `package.json` `^7.2.4`), `playwright-core` **1.66.0** (в `package.json` `^1.57.0`), **TypeScript не установлен и не используется** (чистый JS ESM).
- **OpenCode:** **v2.5.1**, установлен в `/usr/bin/opencode`; глобальный конфиг `~/.config/opencode/` содержал только `service.json`; глобальный `opencode.json` отсутствовал. Резервная копия `~/.config/opencode` сделана в `/tmp/opencode/backup-opencode-config-20261218150835`.
- **Конфигурации проекта:** `AGENTS.md`, `opencode.json(c)`, `.opencode/`, `.agents/`, Skills, MCP, Git-репозиторий — **отсутствовали**. Дубликатов не создавалось.
- **Системные инструменты:** Blender, uv, pipx, uvx, docker/podman, gh — отсутствовали; Python 3.14.10, git 2.56.1, jq, rg, curl, `/usr/bin/google-chrome-stable`, Xvfb нет; `pacman`/`yay` есть, но `sudo` не использовался (всё установлено в `~/.local`).
- **Тесты до настройки:** `node tools/test-*.mjs` (требуют запущенный dev-сервер на 5173); Playwright MCP и Playwright Test отсутствовали.

---

## 3. Детально по инструментам

### 3.1. Three.js Game Skills
- **Статус установки:** ✅ установлены.
- **Источник:** `https://github.com/majidmanzarpour/threejs-game-skills`, коммит `def2d5b2525bde4cfc1a4f4be33049f7a09c60c9` (2026-12-10), 10 навыков `SKILL.md`:
  `threejs-game-director`, `threejs-gameplay-systems`, `threejs-aaa-graphics-builder`, `threejs-aaa-vfx-builder`, `threejs-game-ui-designer`, `threejs-debug-profiler`, `threejs-qa-release`, `threejs-3d-generator`, `threejs-image-generator`, `threejs-audio-generator`.
- **Путь:** `.opencode/skills/threejs-*` (оригинальные каталоги `skills/*` со всеми references/scripts/assets, 896 КБ, без изменений содержимого). В `~/.claude`/`~/.agents` не копировались.
- **Запуск:** автоматически через механизм Skills OpenCode (progressive disclosure — в контекст попадают только id/name/description, тело загружается по необходимости инструментом `skill` или упоминанием `@skill-id`).
- **Проверка:**
  - upstream-валидатор `scripts/validate_skills.py`: 10/10 `OK`;
  - OpenCode обнаружил все 10 сразу после копирования (появились в списке доступных skills текущей сессии);
  - `opencode run --agent game-architect` вернул полный список: `graphify, opencode, ponytail, ponytail-audit, ponytail-debt, ponytail-gain, ponytail-help, ponytail-review, ponytail-task-to-pr, report, threejs-3d-generator, threejs-aaa-graphics-builder, threejs-aaa-vfx-builder, threejs-audio-generator, threejs-debug-profiler, threejs-game-director, threejs-game-ui-designer, threejs-gameplay-systems, threejs-image-generator, threejs-qa-release`.
- **Ограничения:** навыки написаны под Codex/Claude Code/Antigravity; в OpenCode V2 frontmatter `name`/`description` совместим (проверено), `agents/openai.yaml` игнорируется. Скрипты `threejs-3d-generator`/`image-generator`/`audio-generator` требуют внешних API-ключей (`TRIPO_API_KEY`, `GEMINI_API_KEY`, `ELEVENLABS_API_KEY`) — опциональны, проект остаётся процедурным.

### 3.2. Ponytail
- **Статус установки:** ✅ подключён как плагин.
- **Источник:** `https://github.com/DietrichGebert/ponytail`, коммит `c01848810e995f356b91dfcf5d1d24fa8c5dda67`, npm `@dietrichgebert/ponytail@5.4.0` (поддерживает OpenCode V2: `.opencode/plugins/index.js`, `skills/`, команды).
- **Путь конфигурации:** `opencode.jsonc` → `"plugins": ["@dietrichgebert/ponytail@5.4.0"]` (проектно; глобальный конфиг не тронут). Пакет закеширован OpenCode в `~/.cache/opencode/npm/@dietrichgebert/ponytail@5.4.0/...`.
- **Запуск:** автоматически при старте сессии/сервера OpenCode; правила и уровень (`lite|full|ultra|off`) инжектятся в каждый запрос; команды `/ponytail`, `/ponytail-review`, `/ponytail-audit`, `/ponytail-debt`, `/ponytail-gain`, `/ponytail-help`, `/ponytail-task-to-pr` (плюс одноимённые skills).
- **Проверка:** `opencode plugin list` → `ponytail 5.4.0 @dietrichgebert/ponytail@5.4.0`; лог `loading plugin id=@dietrichgebert/ponytail@5.4.0`; `opencode run --agent game-architect` → `"ponytail": "активен, уровень full"`, навыки `ponytail*` доступны.
- **Ограничения:** правила Ponytail не дублируются в `AGENTS.md` (только отсылка); для `/ponytail-task-to-pr` нужен `gh`/GitHub-доступ (не установлен `gh` — не используется); обновление версии — вручную в `opencode.jsonc`.

### 3.3. Context7
- **Статус установки:** ✅ подключён (remote MCP), аккаунт/ключ не требовался.
- **Источник:** `https://github.com/upstash/context7`, коммит `5d81787`; официальный URL из документации OpenCode V2 и Context7 — `https://mcp.context7.com/mcp`.
- **Путь конфигурации:** `opencode.jsonc` → `mcp.servers.context7 = { "type": "remote", "url": "https://mcp.context7.com/mcp" }`.
- **Запуск:** автоматически (Streamable HTTP); инструменты в Code Mode: `tools.context7["resolve-library-id"]`, `tools.context7["query-docs"]`.
- **Проверка:**
  - `opencode mcp list` → `✓ context7 connected`;
  - `curl` ping/initialize: `{"status":"ok"}`, serverInfo `Context7 4.9.14`, 2 tools;
  - через OpenCode выполнен реальный запрос: `resolve-library-id("Playwright")` → `/microsoft/playwright`; `query-docs` по теме «webServer / reuseExistingServer / executablePath» вернул релевантную документацию (использована при написании `playwright.config.js`).
- **Ограничения:** внешний сервис — формулировки запросов уходят в Context7 (без кода/секретов); анонимный доступ имеет лимиты частоты; при необходимости ключ задаётся через `headers: { "CONTEXT7_API_KEY": "{env:CONTEXT7_API_KEY}" }` и `oauth: false` (не хранить в репозитории). Локальный вариант `npx -y @upstash/context7-mcp` не используется.

### 3.4. Blender MCP
- **Статус установки:** ✅ Blender 5.3.1 + официальный аддон Blender Lab «MCP» 1.0.3 + официальный сервер `blender-mcp` 1.0.3; MCP connected, проверен на живой GUI-сцене. (Первичная схема ageless-blender-mcp 1.3.0 + headless Blender 4.5.9 заменена — см. ADR-014.)
- **Blender:** 5.3.1, portable в `~/Documents/blender-5.3.1-linux-x64/blender` (скачан пользователем); старый 4.5.9 LTS остаётся в `~/.local/opt/blender-4.5.9-linux-x64` и не используется. Системный `python3` — 3.14.10 (Blender использует свой Python 3.13).
- **Совместимость:** официальный аддон Blender Lab «MCP» 1.0.3 требует Blender **5.1+**.
- **Add-on:** `~/Downloads/mcp-1.0.3.zip` (официальный Blender Lab) → установлен в `~/.config/blender/5.3/extensions/user_default/mcp/`; в Blender включены аддон и `Preferences → System → Allow Online Access`. Мост запускается в `Preferences → Add-ons → MCP → Start MCP Bridge Server` (Auto Start включён; нужен свободный `localhost:9876`).
- **MCP-сервер:** `uv tool install --python 3.11 "git+https://projects.blender.org/lab/blender_mcp.git@2cea8d566dde07fbac28a61d698909d69724e853#subdirectory=mcp"` → `blender-mcp 1.0.3`, бинарник `~/.local/bin/blender-mcp`, 26 инструментов (`get_objects_summary`, `get_object_detail_summary`, `execute_blender_code`, `get_screenshot_of_window_as_image`, `render_viewport_to_path`, `*_for_cli`, `get_python_api_docs`/`search_api_docs`/`search_manual_docs` и др.).
- **Путь конфигурации:** `opencode.jsonc` → `mcp.servers.blender`: `type: local`, `command: ["/home/max/.local/bin/blender-mcp"]`, `environment: { BLENDER_MCP_HOST: "localhost", BLENDER_MCP_PORT: "9876" }`, `protocol: "legacy"`. Только локальный сокет `localhost:9876`.
- **Headless-фолбэк:** `scripts/blender-mcp-server.sh` запускает `blender -b --online-mode --command blender_mcp` (проверено на порту 9877) и проверяет, свободен ли порт 9876. Для GUI-работы не нужен.
- **Проверка (живая GUI-сессия Blender 5.3.1, затем уборка):**
  1. `get_blendfile_summary_path_info` → новый несохранённый файл; `get_objects_summary` → `Collection: Camera, Cube, Light`;
  2. `execute_blender_code` → созданы `MCP_Test_GoldenSphere` (UV-сфера на кубе) и материал `MCP_Test_Gold` (metallic 0.9, roughness 0.2); объект появился в окне GUI Blender и Outliner — подтверждено `get_screenshot_of_window_as_image`;
  3. `execute_blender_code` → объект и материал `MCP_Test_*` удалены, сцена снова `Cube`, `Light`, `Camera`.
- **Ограничения:** официальный сервер выполняет Python-код в Blender без песочницы (предупреждение Blender Lab) — не запускать деструктивный код без подтверждения; в background-режиме (`--command blender_mcp`) не поддерживаются отложенные ответы; без запущенного моста инструменты возвращают ошибку соединения; два моста на порту 9876 одновременно невозможны (`[Errno 98] Address already in use`). Формат `execute_blender_code`: результат возвращается через переменную `result = {...}`.

### 3.5. Graphify — граф архитектуры
- **Статус установки:** ✅ CLI + локальный MCP + skill + OpenCode-плагин; граф построен и проверен.
- **Источник:** `https://github.com/Graphify-Labs/graphify`, коммит `05849b4`, версия 0.9.131. Установлен через `uv tool install "graphifyy[mcp,watch]"` (Python 3.14.10, uv 0.14.0) → `~/.local/bin/graphify`, `~/.local/bin/graphify-mcp`.
- **Интеграция с OpenCode:** `graphify install --project --platform opencode` создал:
  - `.opencode/skills/graphify/SKILL.md` + `references/` (скилл `/graphify`);
  - `.opencode/plugins/graphify.js` (OpenCode V2-плагин: перед первой shell-командой сессии добавляет напоминание использовать граф);
  - секцию `## graphify` в `AGENTS.md` (сохранена в итоговом `AGENTS.md`).
- **MCP:** `opencode.jsonc` → `mcp.servers.graphify`: local `["/home/max/.local/bin/graphify-mcp", "--graph", "graphify-out/graph.json"]`, `cwd: "."`, `protocol: "legacy"`. 13 инструментов: `query_graph`, `affected`, `get_node`, `get_section`, `get_neighbors`, `get_community`, `god_nodes`, `graph_stats`, `shortest_path`, `import_cycles`, `list_prs`, `get_pr_impact`, `triage_prs`. Hosted-версия Graphify Cloud не используется.
- **Локальный режим и приватность:** `graphify extract . --code-only` — чистый tree-sitter AST-разбор, без LLM и без отправки кода наружу; семантический проход по документам пропущен (`--code-only`). Имена сообществ без LLM. `.graphifyignore` исключает `node_modules/`, `dist/`, `graphify-out/`, `.opencode/`, `test-results/`, `playwright-report/`, `assets/` (иначе в граф попадали скрипты навыков).
- **Построение/обновление:** первично `graphify extract . --code-only && graphify cluster-only .` (5 с); обновление `graphify update .` (AST-only, быстро); полная пересборка при необходимости `graphify extract . --code-only --force --allow-dedup-shrink`.
- **Артефакты (в `.gitignore`):** `graphify-out/graph.json` (608 КБ, 657 узлов, 1711 рёбер, 21 сообщество, 88% EXTRACTED / 12% INFERRED), `graph.html` (628 КБ, интерактивный), `GRAPH_REPORT.md`, `manifest.json`.
- **Проверка реальными запросами:**
  - CLI: `graphify def Ocean` → `src/world/Ocean.js:255`; `graphify callers waterHeight` → `Ship.js:225/371/481` (сверено с rg); `graphify path "Game" "Contracts"` → `Game → GameBase → ._bindState() → Contracts` (3 шага); `graphify query "How does GameBase update the ocean, sky and ship each frame?" --budget 500` → релевантные узлы `Sky`, `Ocean`, `Ship`, `._update()`, `._frame()`;
  - через OpenCode (MCP): `tools.graphify.god_nodes` (топ: `clamp()` 73, `UI` 63, `GameBase` 43, `lerp()` 37, `getTextures()` 34, `Player` 29, `Game` 28, `Builder` 27), `query_graph` (Ship/WaterMath/GameBase), `shortest_path("Game","UI")` → 3 шага.
- **Ограничения:** `graphify label` (LLM-имена сообществ) не используется; после правок кода граф может быть неактуален до `graphify update .`; при обновлении `graphify update` появляется безвредное предупреждение о смене набора сообществ; `graphify-mcp` не поддерживает MCP resource templates (в логе OpenCode WARN `Method not found` — безвредно); `graphify-out/` не коммитится в git.

### 3.6. Playwright MCP (интерактивный браузер)
- **Статус установки:** ✅ connected, открыл локальную игру.
- **Источник:** `https://github.com/microsoft/playwright-mcp`, версия 0.0.88 (коммит `8725bb0`); пакет ставится по требованию через `npx -y @playwright/mcp@0.0.88` (в кеше npx).
- **Путь конфигурации:** `opencode.jsonc` → `mcp.servers.playwright`: local, command:
  `/home/max/.local/share/fnm/aliases/default/bin/npx -y @playwright/mcp@0.0.88 --browser chrome --headless --isolated --no-sandbox --viewport-size 1280x720 --output-dir /tmp/opencode/playwright-mcp`, `protocol: "legacy"`.
- **Запуск:** автоматически OpenCode при обращении к инструментам `tools.playwright.*` (25 инструментов `browser_*`). Dev-сервер игры должен быть запущен (`npm run dev`, 5173).
- **Проверка (через OpenCode):**
  - `browser_navigate("http://127.0.0.1:5173/")` → Page Title «Проклятые моря: Пират и Швабра», 0 ошибок консоли;
  - `browser_evaluate` → `{ ready: true, screen: "menu", title: "Проклятые моря: Пират и Швабра", menuHidden: false }`;
  - `browser_take_screenshot` → `/tmp/opencode/playwright-mcp/page-2026-12-18T13-28-07-870Z.png` (меню игры); `browser_close` → вкладка закрыта.
- **Ограничения:** только интерактивное исследование, не для CI/регрессии; файловый доступ ограничен корнем проекта и `/tmp/opencode/playwright-mcp`; headless + `--no-sandbox` (при желании видимого браузера убрать `--headless`); путь к `npx` привязан к fnm default alias (при смене алиаса — поправить в `opencode.jsonc`).

### 3.7. Playwright Test и регрессионные тесты
- **Статус установки:** ✅ Playwright Test запускает тесты; существующая тестовая инфраструктура сохранена и используется.
- **Изменения зависимостей:** `npm install -D @playwright/test@1.66.0` (точно под установленный `playwright-core` 1.66.0); добавлены scripts `test:e2e` (`playwright test`) и `test:regression` (`node tools/run-regression.mjs`). Игровые зависимости не менялись.
- **Конфигурация:** `playwright.config.js` (ESM): `testDir: tests/e2e`, 1 worker, таймаут 180 с, `baseURL` из `GAME_URL` (default `http://127.0.0.1:5173`), `executablePath` Chrome (`CHROME_PATH` или `/usr/bin/google-chrome-stable`), SwiftShader-флаги, `webServer` (`npm run dev -- --host 127.0.0.1 --port 5173 --strictPort`, `reuseExistingServer: true`; при заданном `GAME_URL` не запускается), артефакты в `/tmp/opencode/pw-test-results`.
- **Тесты:** `tests/e2e/smoke.spec.js` — 3 теста (загрузка меню без JS-ошибок/битых ресурсов; новая игра → пролог → HUD → штурвал с реальным нажатием `W` → пауза/настройки; панели «Управление»/«Об игре»/«Настройки» поверх меню). Проверяются `pageerror`, `console.error`, `requestfailed`, HTTP ≥ 400. Скриншоты — `/tmp/opencode/pw-e2e/`.
- **Сценарная регрессия:** существующие `tools/test-*.mjs` (menu, play, flow, sail, combat, boss, flow2, ocean, build) + `tools/harness.mjs`; новый оркестратор `tools/run-regression.mjs` сам поднимает Vite при необходимости, запускает выбранные тесты с таймаутом 12 минут и печатает PASS/FAIL-сводку.
- **Результаты проверок:**
  - `npm run test:e2e` (dev 5173): **3 passed (1.4m)**;
  - `GAME_URL=http://127.0.0.1:4173/ npm run test:e2e` (preview собранной версии): **3 passed (1.3m)**;
  - `GAME_URL=http://127.0.0.1:4173/ node tools/test-build.mjs`: **экранов/ошибок нет**, `mode: helm`, WebGL 2.0 (OpenGL ES 3.0 Chromium), canvas 1280×720, `errors: (none)`; скриншоты `build-menu.png`, `build-game.png`;
  - `npm run test:regression -- menu combat`: **PASS test-menu.mjs 15.4 с, PASS test-combat.mjs 43.2 с (2/2)**;
  - ранее в рамках проекта (до настройки среды, тот же код игры) проходили `test-sail`, `test-boss`, `test-flow2`, `test-ocean`; игровая логика не менялась;
  - `npm run build`: ✓ built in 1.36s (JS 904 КБ / gzip 252 КБ, CSS 98 КБ / gzip 32 КБ; предупреждение о размере чанка > 500 КБ — известно).
- **Ограничения:** headless SwiftShader медленный (полный e2e ~1.4 мин, `boss`/`flow2` — минуты); нет unit-тестов и pixel-diff скриншотов; тесты зависят от `window.__game` и DOM-id (см. `Docs/TESTING.md`).

### 3.8. AI Subagents (команда)
- **Статус:** ✅ 7 агентов созданы, обнаруживаются OpenCode, ограничения работают.
- **Путь:** `.opencode/agents/*.md` (Markdown + V2-frontmatter `description`, `mode`, `color`, `permissions`).

| id | mode | Зона записи (через `edit` permissions) | subagent |
|---|---|---|---|
| `game-architect` | primary (`default_agent`) | `src/main.js`, `src/core/GameBase.js`, `opencode.jsonc`, `AGENTS.md`, `.opencode/**`, `Docs/**`, `tests/**`, `tools/**`, `scripts/**`, `playwright.config.js`, `package.json`, `.gitignore`, `.graphifyignore` | разрешены только `explore`, `general` и 6 ролей команды |
| `character-specialist` | subagent | `src/entities/**` | запрещён |
| `world-specialist` | subagent | `src/world/**` | запрещён |
| `gameplay-specialist` | subagent | `src/Game.js`, `src/ship/**`, `src/gameplay/**`, `src/core/{InputBindings,Audio,Effects,utils}.js` | запрещён |
| `ui-specialist` | subagent | `index.html`, `src/ui/**`, `src/styles/**` | запрещён |
| `blender-3d-artist` | subagent | `assets/**` | запрещён |
| `qa-reviewer` | subagent, **read-only** | нет (`edit: * = deny`) | запрещён; shell — белый список (тесты, сборка, git status/diff/log, graphify, ls, rg), остальное `ask` |

- **Проверка:**
  - `opencode debug agents` → все 7 агентов в списке, `game-architect` primary, остальные subagent, у каждого корректные `permissions` (например, `world-specialist`: `subagent:*=deny, edit:*=deny, edit:src/world/**=allow`; `qa-reviewer`: `edit:*=deny, shell:*=ask`, затем allow-правила для тестов/сборки);
  - `opencode run --agent game-architect` → роль «Game Architect / Director», 20 skills, Ponytail активен (full);
  - `opencode run --agent qa-reviewer` с попыткой создать `.qa-permission-probe.txt`: `{"edited": false, "error": "Режим только чтения: инструмент записи/редактирования файлов проекта недоступен, shell не использовался."}` — файл не создан (проверено).
- **Правила взаимодействия:** `AGENTS.md` (разделы 10–11), `Docs/AGENT_WORKFLOW.md` (роли, матрица владения, шаблон задачи, шаблон отчёта из 7 пунктов, лимит 2–3 параллельных специалиста, QA отдельно, worktrees `../cursed-seas-worktrees`, экономия контекста).
- **Ограничения:** зоны владения зашиты в `permissions`; расширение зоны — только правкой `.opencode/agents/*.md` архитектором; `game-architect` назначен агентом по умолчанию (Build/Plan доступны переключением).

### 3.9. Serena — оценка целесообразности
- **Статус:** ⏸ **не устанавливалась и не подключалась** (осознанное решение, ADR-011).
- **Причина:** официальная интеграция Serena с OpenCode требует `codemode: false` (все инструменты Serena добавляются в список инструментов каждого запроса — заметный расход контекста) и отдельного LSP-бэкенда; при этом Graphify уже закрывает архитектурные вопросы, граф вызовов, пути и влияние изменений локально и без LLM. Для проекта ~12 450 строк JS выгода семантического символьного редактирования ниже стоимости второго MCP.
- **Ручное подключение при необходимости:** `uv tool install -p 3.13 serena-agent && serena init`, затем в `opencode.jsonc` → `mcp.servers.serena`:
  ```jsonc
  "serena": {
    "type": "local",
    "codemode": false,
    "command": ["/home/max/.local/bin/serena", "start-mcp-server", "--context", "opencode", "--project-from-cwd"]
  }
  ```
  (формула из официальной документации Serena для OpenCode; проверить `opencode mcp list`).

---

## 4. Проверка конфигурации и сохранности старых настроек

- `opencode debug config` → источники: `/home/max/.config/opencode` (глобальный, только `service.json`) и `/home/max/Documents/Default Project/opencode.jsonc` (проектный). Глобальные настройки не изменялись; резервная копия — `/tmp/opencode/backup-opencode-config-20261218150835`.
- `opencode mcp list`:
  ```
  ✓ blender     connected
  ✓ context7    connected
  ✓ graphify    connected
  ✓ playwright  connected
  ```
- `opencode plugin list`:
  ```
  graphify-467228be  local    /home/max/Documents/Default Project/.opencode/plugins/graphify.js
  ponytail           5.4.0    @dietrichgebert/ponytail@5.4.0
  ```
- `opencode debug agents` — 7 кастомных + 5 встроенных агентов, ошибок парсинга frontmatter нет.
- Игра собирается и запускается: `npm run build` ✓; dev-сервер на `http://127.0.0.1:5173/` отвечает 200; preview-сборка проверена (`test-build.mjs`, e2e 3/3).
- Игровая логика не изменялась: все правки — конфигурации, Skills, агенты, документация, тесты, скрипт запуска Blender, каталоги `assets/` (без ассетов). `package.json` изменён только на `@playwright/test` (devDependency) и 2 test-скрипта; `package-lock.json` обновлён соответственно.

---

## 5. Расположение конфигураций и файлов

| Что | Путь |
|---|---|
| Конфигурация OpenCode (проект) | `opencode.jsonc` |
| Субагенты | `.opencode/agents/{game-architect,character-specialist,world-specialist,gameplay-specialist,ui-specialist,blender-3d-artist,qa-reviewer}.md` |
| Skills (Three.js) | `.opencode/skills/threejs-*/SKILL.md` (+ references/scripts/assets) |
| Skill Graphify | `.opencode/skills/graphify/` |
| Плагин Graphify | `.opencode/plugins/graphify.js` |
| Общие правила агентов | `AGENTS.md` |
| Документация | `Docs/GAME_DESIGN.md`, `Docs/ARCHITECTURE.md`, `Docs/ASSET_PIPELINE.md`, `Docs/AGENT_WORKFLOW.md`, `Docs/TESTING.md`, `Docs/DECISIONS.md`, `Docs/AI_ENVIRONMENT_REPORT.md` |
| Тесты Playwright Test | `playwright.config.js`, `tests/e2e/smoke.spec.js` |
| Сценарные тесты и runner | `tools/test-*.mjs`, `tools/harness.mjs`, `tools/run-regression.mjs` |
| Скрипт Blender MCP (headless) | `scripts/blender-mcp-server.sh` |
| Ассеты (структура) | `assets/README.md`, `assets/{blender,models,textures,anims}/` |
| Граф архитектуры | `graphify-out/` (в `.gitignore`), `.graphifyignore` |
| Blender | `~/Documents/blender-5.3.1-linux-x64/blender` (GUI 5.3.1); старый 4.5.9 — `~/.local/opt/blender-4.5.9-linux-x64` |
| Blender add-on | `~/.config/blender/5.3/extensions/user_default/mcp/` (официальный Blender Lab «MCP» 1.0.3) |
| uv / инструменты | `~/.local/bin/{uv,uvx,graphify,graphify-mcp,blender-mcp}` |
| Кеш плагина Ponytail | `~/.cache/opencode/npm/@dietrichgebert/ponytail@5.4.0/...` |
| Кеш Playwright MCP | `~/.npm/_npx/...` (запуск через npx), вывод — `/tmp/opencode/playwright-mcp/` |
| Скриншоты проверок | `/tmp/opencode/*.png`, `/tmp/opencode/pw-e2e/`, `/tmp/opencode/playwright-mcp/` |

---

## 6. Команды проверки (шпаргалка)

```bash
cd "/home/max/Documents/Default Project"

# OpenCode
opencode debug config
opencode debug agents
opencode mcp list
opencode plugin list

# Skills / агенты / Ponytail — живая проверка
opencode run --agent game-architect "Не вызывай инструменты. Ответь одной строкой JSON: роль, список skills, статус Ponytail."

# Graphify
graphify update .
graphify query "How does GameBase update the ocean, sky and ship each frame?" --budget 500
graphify path "Game" "Contracts"
graphify callers waterHeight

# Blender MCP (GUI Blender 5.3.1: Add-ons → MCP → Start MCP Bridge Server; headless-фолбэк ниже)
./scripts/blender-mcp-server.sh       # только если GUI Blender не запущен
opencode mcp list                     # blender connected
# затем в сессии: get_objects_summary / execute_blender_code / get_screenshot_of_window_as_image
kill "$(cat /tmp/opencode/blender-mcp.pid)"   # остановить headless-фолбэк

# Игра, сборка, тесты
npm run dev                             # http://127.0.0.1:5173
npm run build
npm run test:e2e                        # Playwright Test (3 теста)
npm run test:regression -- menu combat  # выборочная регрессия
npm run test:regression                 # основной набор (menu, sail, combat, boss, flow2)
npm run test:regression -- all          # все сценарные

# Preview-сборка
npm run preview -- --host 127.0.0.1 --port 4173 --strictPort &
GAME_URL=http://127.0.0.1:4173/ node tools/test-build.mjs
GAME_URL=http://127.0.0.1:4173/ npm run test:e2e
```

---

## 7. Что осталось сделать вручную / опционально

1. **Blender для работы агента:** запустить Blender 5.3.1 — при включённом Auto Start мост `localhost:9876` поднимется сам (нужен `Allow Online Access`), либо нажать `Start MCP Bridge Server` в `Preferences → Add-ons → MCP`. Если GUI Blender не нужен — `./scripts/blender-mcp-server.sh` (headless-фолбэк на том же порту).
2. **Context7:** ничего не требуется — работает анонимно. Для повышенных лимитов можно задать `CONTEXT7_API_KEY` в окружении и добавить заголовок в `opencode.jsonc` (не хранить ключ в файле).
3. **Ponytail:** уже активен (level `full`); уровень переключается командами `/ponytail lite|full|ultra|off`.
4. **Playwright MCP:** работает headless; для видимого браузера убрать `--headless` из `opencode.jsonc` (потребуется графическая сессия).
5. **Serena:** не подключена; при желании — команды из раздела 3.9 / ADR-011.
6. **Опциональные API-ключи Three.js-навыков** (`TRIPO_API_KEY`, `GEMINI_API_KEY`, `ELEVENLABS_API_KEY`) — только если понадобится генерация внешних ассетов/изображений/аудио; сейчас не нужны.
7. **Открытые вопросы по игре (не относятся к настройке):** нужен ли отдельный инвентарь; когда появятся первые Blender-ассеты — подключить `GLTFLoader` и решить способ раздачи файлов (см. `Docs/ASSET_PIPELINE.md`, TODO).
8. **Git:** изменения среды закоммичены поверх базового коммита `8f88148` (см. `git log`); `graphify-out/` и `dist/` исключены через `.gitignore`.

---

## 8. Известные ограничения и риски

- **Абсолютные пути в `opencode.jsonc`:** `graphify-mcp`, `blender-mcp` (`~/.local/bin/...`) и `npx` (`~/.local/share/fnm/aliases/default/bin/npx`) заданы абсолютно, т.к. PATH фонового сервиса OpenCode может отличаться от интерактивного shell. При обновлении fnm/смене alias или переносе проекта — поправить пути.
- **Blender установлен вне пакетного менеджера** (`~/.local/opt`): обновление вручную; в PATH пользователя `~/.local/bin` уже прописан в rc-файлах.
- **Graphify:** имена сообществ без LLM (hub-имена/плейсхолдеры); граф не коммитится и требует `graphify update .` после правок кода; `graphify install` создал секцию в `AGENTS.md` — при переустановке она обновится.
- **MCP-серверы в Code Mode:** инструменты доступны через `execute` (`tools.context7.*`, `tools.graphify.*`, `tools.playwright.*`, `tools.blender.*`); при отключённом Code Mode имена могут отличаться.
- **Тесты:** headless SwiftShader медленный; нет unit-тестов и pixel-diff; тесты зависят от `window.__game` и DOM-id.
- **Безопасность:** Context7 — единственный внешний сетевой вызов (только формулировки запросов документации); код проекта наружу не отправлялся (Graphify — `--code-only` локально, Blender — локальный сокет, Playwright — локальный Chrome). Секреты не добавлялись.
- **Фоновые процессы:** dev-сервер Vite на `127.0.0.1:5173` (PID 5177) был запущен до настройки и оставлен работать; preview-сервер (4173) после проверок остановлен; GUI Blender 5.3.1 с MCP-мостом работает на `localhost:9876`.
