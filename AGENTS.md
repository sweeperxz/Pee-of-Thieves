# AGENTS.md — «Проклятые моря: Пират и Швабра»

Three.js 0.187 + Vite 7, чистый JavaScript (ESM, без TypeScript и фреймворков). Почти вся графика, звук и музыка процедурные; единственный внешний ассет — модель корабля `assets/models/dutch_ship_medium_1k.glb` (Poly Haven Dutch Ship Medium, CC0). UI и документация — на русском.

**Не переписывай работающие системы вне задачи.** Глубокие детали: `Docs/ARCHITECTURE.md` (модули и контракты), `Docs/GAME_DESIGN.md`, `Docs/TESTING.md`, `Docs/ASSET_PIPELINE.md`, `Docs/AGENT_WORKFLOW.md`, `Docs/DECISIONS.md`.

## Что легко пропустить

- Точка входа: `src/main.js` → `boot()` → `new Game()` → `window.__game = game`. `Game extends GameBase`.
- `GameBase` (`src/core/GameBase.js`) — движок: renderer/composer, подсистемы и единственный цикл `_frame → _update(dt)`. `Game` (`src/Game.js`) — меню, пролог, панели, экономика, смерть, финал, `_bindState`.
- Новые хуки ядра — через колбэки `GameBase` (`onPlayerDied`, `onSkeletonKilled`, `onBossSpawned`, `onStoryStageChanged`, `onWeaponFired`, `onMeleeSwing`, …). Не дублируй логику между `GameBase` и `Game`.
- Координаты: Y вверх, север = −Z, восток = +X, «вперёд» = −Z, `yaw = -bearing`. Ветер в `game.wind`: `windFromBearing` (откуда), `windAngle = windFromBearing + π`, `dirX/dirZ` (куда дует).
- Волны: `WAVES` в `src/world/WaterMath.js` и `decodeWave` в `src/world/Ocean.js` должны совпадать; `Ship`/`Player` используют CPU-функции `waterHeight`/`waterHeightGradient`.
- `sky.time`: 0 — полночь, 0.25 — рассвет, 0.5 — полдень, 0.75 — закат; `dayLength = 600` с.
- `_update` заморожен при открытой панели/диалоге/`dead`/`ending`/`loading`; в меню и прологе мир живёт с орбитальной камерой вокруг корабля.
- Корабль: видимый корпус — `assets/models/dutch_ship_medium_1k.glb` (нос −Z, 1:1, ватерлиния y=0), подключается в `src/ship/DutchShip.js`; `buildShipModel` — fallback и источник флага/вымпела/огней. `GameBase.init` ждёт `ship.ready`. Раскладка штурвала/палубы — `ship.model.helm` и `ship.model.deckProfile` (их читают `Ship.deckInfo`, `Player`, `Interactions`); паруса — `model.dutchSails` (видимость по `sailAmount > 0.035`).
- Контракт с тестами: `window.__game`, `ui.currentScreen`/`currentPanel`, `player.*`, `ship.*`, `contracts.*`, `story.*`, селекторы `#hud`, `#panel[data-panel]`, `#btn-*`, `#hint`, `#steer-hud`, `#boss-*`, `#screen-*`, `[data-action]`, `[data-setting]`. Меняешь — обновляй тесты и `Docs/ARCHITECTURE.md`.
- `THREE.PCFShadowMap` (в r187 `PCFSoftShadowMap` удалён). Постобработка: `RenderPass → UnrealBloomPass → OutputPass`; качество `high|medium|low` — в `GameBase._applyQuality()`.
- В кадре не создавай `new THREE.*`/массивы/замыкания: scratch-векторы (`this._v1.._v4`), общие материалы (`initMaterials`), текстуры один раз (`getTextures`). `new THREE.Color('#hex')` переводит sRGB→linear — тёмные hex в шейдерах почти чёрные.
- Код: 2 пробела, одинарные кавычки, `;`, `camelCase`/`PascalCase`, приватное с `_`; без `prettier`-реформатирования и без `console.log` в игре. Не плоди зависимости и дублирующие конфиги (`.opencode/opencode.json` перекрыл бы корневой `opencode.jsonc`).

## Команды

```bash
npm run dev                         # Vite на 0.0.0.0:5173 (в проекте уже слушает 127.0.0.1:5173)
npm run build                       # dist/; предупреждение о чанке >500 КБ — норма
npm run test:e2e                    # Playwright Test, 5 тестов (3 smoke + 2 graphics); сервер на 5173 поднимется сам
npm run test:regression             # menu, sail, combat, boss, flow2 (runner сам поднимет Vite)
npm run test:regression -- combat   # выборочно: menu|play|sail|combat|boss|flow2|ocean, или all
node tools/test-combat.mjs          # одиночный сценарный тест (нужен сервер или GAME_URL)
npm run preview -- --host 127.0.0.1 --port 4173 --strictPort &
GAME_URL=http://127.0.0.1:4173/ node tools/test-build.mjs
GAME_URL=http://127.0.0.1:4173/ npm run test:e2e
graphify update .                   # после правок кода (AST-only, наружу ничего не уходит)
graphify query "<вопрос>" --budget 600   # или def / callers / path / affected / outline
```

- **Headless-браузер медленный** (SwiftShader, ~0.5–1.5 с/кадр): логику гоняй циклами `g._update(0.05)` внутри `page.evaluate`, `requestAnimationFrame` жди только для скриншотов. В тестах: `g.settings.quality='low'; g.applySettings(false)`.
- `tests/e2e/smoke.spec.js` требует **ноль** `pageerror`, `console.error`, `requestfailed` и HTTP ≥ 400.
- `tools/test-*.mjs` (playwright-core + `tools/harness.mjs`) — глубокие сценарии; `test-play`/`test-flow` — ранние. Подробности и таблица тестов — `Docs/TESTING.md`.
- Скриншоты: `/tmp/opencode/` (e2e — `/tmp/opencode/pw-e2e/`, Playwright MCP — `/tmp/opencode/playwright-mcp/`).

## MCP и инструменты (OpenCode V2, `opencode.jsonc`)

- **Graphify** (локальный, 13 tools + skill + plugin): первый инструмент для вопросов об устройстве кода; `graphify-out/` в `.gitignore`, пересобирается `graphify update .`. Полная локальная пересборка: `graphify extract . --code-only --force --allow-dedup-shrink && graphify cluster-only .` (`.graphifyignore` исключает `.opencode/`, `assets/`, `dist/`).
- **Context7** (remote, 2 tools): точечно для документации библиотек (Three.js, Vite, Playwright); не отправляй код/секреты в запросах.
- **Playwright MCP** (локальный, 25 tools, Chrome headless): только интерактивное исследование игры (dev-сервер должен быть запущен), не замена автотестам.
- **Blender MCP** (официальный Blender Lab `blender-mcp` 1.0.3, 26 tools): только локальный `localhost:9876`.
  - Работает с **GUI Blender 5.3.1** (`~/Documents/blender-5.3.1-linux-x64/blender`) через официальный аддон «MCP» 1.0.3 (`~/.config/blender/5.3/extensions/user_default/mcp/`). В Blender: `Preferences → Add-ons → MCP → Start MCP Bridge Server` (Auto Start включён; нужен `Allow Online Access`). Headless-фолбэк: `./scripts/blender-mcp-server.sh` (`blender -b --online-mode --command blender_mcp`).
  - Сцена: сначала `get_objects_summary`/`get_object_detail_summary`/`get_blendfile_summary_path_info`; Python — `execute_blender_code`, причём результат возвращается через переменную `result = {...}` (не `return`). Есть `render_viewport_to_path`, `get_screenshot_of_window_as_image`, `get_python_api_docs`/`search_api_docs`, `*_for_cli`.
  - Не меняй чужие объекты без подтверждения; тестовые объекты — с префиксом `MCP_Test_`, после проверки удаляй (`bpy.data.objects.remove(obj, do_unlink=True)`).
  - Если порт 9876 занят (`[Errno 98] Address already in use`) — не запускай второй сервер: сначала проверь `ss -ltnp | grep 9876`.
- **Serena** намеренно не подключена (дублирует Graphify, дорога по контексту; см. ADR-011). Не вызывай MCP-инструменты «на всякий случай».

## Blender и ассеты

- `blender-3d-artist` работает только в `assets/**` (код игры не правит). Структура: `assets/blender/` (`.blend`), `assets/models/` (`.glb`), `assets/textures/`, `assets/anims/`.
- Экспорт: glTF 2.0 Binary `.glb`, метры 1:1, Apply All Transforms, `+Y Up`, UV/нормали; имена `snake_case` с префиксом (`ship_`, `prop_`, `rock_`, `weapon_`, `char_`), LOD `_lod0/_lod1/_lod2`. Без Draco/KTX2 (декодеры не подключены); WebP-текстуры поддерживаются (`EXT_texture_webp`).
- `GLTFLoader` уже используется для корабля (`src/ship/DutchShip.js`); новые ассеты подключай по той же схеме (`new URL('../../assets/models/x.glb', import.meta.url)`), с fallback и без изменения размеров/ориентации игры. Полнее — `Docs/ASSET_PIPELINE.md`.

## Команда субагентов и владение файлами

| Зона записи | Владелец |
|---|---|
| `src/main.js`, `src/core/GameBase.js`, `opencode.jsonc`, `AGENTS.md`, `.opencode/**`, `Docs/**`, `tests/**`, `tools/**`, `scripts/**`, `playwright.config.js`, `package.json` | `game-architect` (primary, по умолчанию) |
| `src/entities/**` | `character-specialist` |
| `src/world/**` | `world-specialist` |
| `src/Game.js`, `src/ship/**`, `src/gameplay/**`, `src/core/{InputBindings,Audio,Effects,utils}.js` | `gameplay-specialist` |
| `index.html`, `src/ui/**`, `src/styles/**` | `ui-specialist` |
| `assets/**` | `blender-3d-artist` |
| ничего (read-only; shell — белый список) | `qa-reviewer` |

- Зоны зашиты в `permissions` (`.opencode/agents/*.md`). Один файл в момент времени пишет только один агент; межзонные правки — через `game-architect`.
- Максимум 2–3 независимых специалиста параллельно; QA (`qa-reviewer`) — отдельно после интеграции. Тривиальные правки 1–2 файлов архитектор делает сам.
- Каждый субагент получает только свою задачу/контракт/файлы (без истории чата), обязан прочитать `Docs/ARCHITECTURE.md` и `Docs/AGENT_WORKFLOW.md`, заканчивает отчётом из 7 пунктов по шаблону оттуда.
- После интеграции: `npm run build` → `npm run test:e2e` → `npm run test:regression -- <затронутое>` → `graphify update .`.

## Производительность

- Цель: 60 FPS на GPU при `quality: high`, корректный `low`; ориентир бандла — ~1.1 МБ JS / 330 КБ gzip (шейдеры постобработки), сильно не растить.
- Сетка океана радиальная, тени 2048 (на `low` слабее), bloom одним проходом; ИИ скелетов/боссов активен только у лагерей/арен (`SkeletonManager.update`); `querySelector` и аллокаций в кадре нет.
- Визуал моря/неба проверяй `node tools/test-ocean.mjs` → `/tmp/opencode/ocean-*.png`; пресеты графики — `node tools/graphics-qa.mjs` → `/tmp/opencode/quality-<preset>-{menu,helm}.png` + `quality-report.json`. Графическая система — `src/graphics/**`, интеграция в `GameBase` (`GraphicsManager`), отчёт `Docs/GRAPHICS_QA_REPORT.md`.
- Корабль: паруса — `refs.dutchSailParts` (`Ship.updateDutchSails`), штурвал — `refs.wheel` (`rotation.z = -rudderAngle * 2.35`), якорь/кабестан — `ship.anchorT`/`anchorDown`/`setAnchorT`, `Player.helmStation` (`wheel|capstan`), `Player.boardShipAt(lx,lz)`, `state.ship.anchorT`.

---

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

When the user types `/graphify`, use the installed graphify skill or instructions before doing anything else.

Rules:
- When graphify-out/graph.json exists, use the graph before your first grep, search or source-file read for a codebase question, and put this rule in every subagent prompt that explores code. For a precise structural lookup, run a terse `file:line` command — `graphify def NAME`, `graphify callers NAME` / `graphify callees NAME` (add `--depth 3` for callers of callers), `graphify chain FROM TO`, `graphify importers FILE`, `graphify tests NAME`, or `graphify outline FILE`; `callers` already cross-checks with rg, so do not grep again to confirm. Use `graphify query "<question>"` for a broad question about how a feature spans files. Read raw files only for the lines these commands point to. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. When the answer is under a Markdown heading, `graphify section "<heading>"` prints that section's text, so the .md need not be opened. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- Dirty graphify-out/ files are expected after hooks or incremental updates; dirty graph files are not a reason to skip graphify. Only skip graphify if the task is about stale or incorrect graph output, or the user explicitly says not to use it.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
- A committed graphify-out/graph.json is rewritten whole on every build, so a large diff to it in a pull request is expected. Do not flag it as churn or suggest skipping the graph rebuild or its hooks.
