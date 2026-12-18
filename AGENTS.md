# AGENTS.md — правила проекта «Проклятые моря: Пират и Швабра»

Открытый мир на **Three.js 0.187 + Vite 7** (чистый JavaScript, ES-модули, без TypeScript и фреймворков). Игра целиком процедурная: геометрия, текстуры, звук и музыка генерируются в рантайме; внешние ассеты (Blender) пока не подключены.

**Главное правило:** не переписывай и не ломай работающие игровые системы вне поставленной задачи. Сейчас приоритет — стабильность, проверяемость и минимальная достаточная сложность (Ponytail).

## Карта проекта

```
index.html            — разметка экранов, HUD, панелей; подключает /src/main.js
src/main.js           — boot(): создаёт Game, грузит шрифты/стили, прогресс загрузки
src/Game.js           — UI-поток, экономика, панели, смерть, финал, _bindState (extends GameBase)
src/core/GameBase.js  — ядро: renderer/composer, цикл _update, орбитальная камера меню, ветер, сейв
src/core/InputBindings.js — клавиатура/мышь/pointer lock
src/core/{Audio,Effects,utils}.js — процедурный звук, частицы, математика
src/ship/{Ship,ShipModel}.js      — физика корабля (ветер/паруса/руль/плавучесть/кильватер) и модель
src/entities/{Player,Weapons,Skeleton,SkeletonManager}.js — персонаж, оружие, скелеты, боссы
src/world/{World,islands,Ocean,WaterMath,Sky,Structures,EnvironmentProps,materials,textures}.js
src/gameplay/{Story,Contracts,Interactions,Combat,Upgrades,Save}.js
src/ui/{UI,HudBridge}.js + src/styles/{base,hud,panels}.css
tools/test-*.mjs     — сценарные интеграционные тесты (playwright-core + harness.mjs)
tests/e2e/           — быстрые Playwright Test e2e-тесты
scripts/             — вспомогательные скрипты (blender-mcp-server.sh)
assets/              — будущие ассеты из Blender (см. Docs/ASSET_PIPELINE.md)
Docs/                — проектная документация (архитектура, дизайн, тесты, решения)
graphify-out/        — граф архитектуры (генерируется graphify; в git игнорируется)
```

Подробности: `Docs/ARCHITECTURE.md`, `Docs/GAME_DESIGN.md`, `Docs/TESTING.md`, `Docs/AGENT_WORKFLOW.md`, `Docs/DECISIONS.md`.

## 1. Архитектура и контракты

- `GameBase` создаёт и связывает подсистемы (`sky`, `world`, `ocean`, `ship`, `player`, `weaponSystem`, `combat`, `skeletonManager`, `contracts`, `story`, `ui`, `audio`, `effects`) и крутит единственный цикл `_update(dt)` в `_frame()`.
- `Game extends GameBase` — пользовательский поток и прогрессия: меню, пролог, панели, экономика, смерть, финал, `_bindState(save)`. Не дублируй логику между `GameBase` и `Game`: движок — в `GameBase`, flow/экономика — в `Game`.
- Общие точки расширения — колбэки `GameBase`: `onPlayerDamaged`, `onPlayerDied`, `onSkeletonKilled`, `onBossSpawned`, `onBossDespawned`, `onStoryStageChanged`, `onWeaponFired`, `onMeleeSwing`.
- Координаты: **Y вверх, север = −Z, восток = +X**; `bearing = atan2(x, -z)`; локальный «вперёд» = −Z; `yaw = -bearing`. Ветер в `game.wind`: `windFromBearing` (откуда), `windAngle = windFromBearing + π`, `dirX/dirZ` (куда дует), `windStrength`, `storm`, `seaState`.
- Вода: амплитуды/длины/фазы волн в `src/world/WaterMath.js` (`WAVES`) и в `decodeWave` шейдера `src/world/Ocean.js` должны совпадать; `Ship` и `Player` используют CPU-функции `waterHeight`/`waterHeightGradient`.
- Пауза: при открытой панели/диалоге/смерти/финале/загрузке `_update` замораживается; в меню и прологе мир живёт, камера орбитальная вокруг корабля.
- Публичные API, используемые тестами и другими модулями, менять только осознанно (см. `Docs/ARCHITECTURE.md`). Изменение контракта — через `Docs/DECISIONS.md` и отчёт.
- Границы владения файлами — в `Docs/AGENT_WORKFLOW.md`. Без согласования архитектора не редактируй чужие зоны.

## 2. TypeScript

- Проект **на JavaScript (ESM)**; TypeScript, `tsconfig` и сборка типов не используются. Не добавляй TypeScript/дженерики/аннотации типов в `.js` без явного решения пользователя.
- Пиши понятный JS с JSDoc там, где контракт неочевиден (`@param`, `@returns`), не превращая файлы в «почти TS».
- Если TypeScript будет внедрён отдельным решением — строгий режим (`strict: true`), без `any`, с типами для публичных API; до этого — только `.js`.

## 3. Three.js (r187)

- Импорты: `import * as THREE from 'three'`; аддоны — `three/addons/...` (например, `EffectComposer`, `RenderPass`, `UnrealBloomPass`, `OutputPass`). Не подключай сторонние обёртки (react-three-fiber и т.п.) и новые зависимости без необходимости.
- Тени: `THREE.PCFShadowMap` (в r187 `PCFSoftShadowMap` удалён — не возвращай).
- Постобработка: `EffectComposer` → `RenderPass` → `UnrealBloomPass` → `OutputPass`; качество `high|medium|low` переключает `GameBase._applyQuality()`.
- Не создавай `Geometry`/`Material`/`Texture`/`Vector3` в горячем цикле кадра: переиспользуй scratch-объекты и кеши (пример — `this._v1.._v4` в `GameBase`, общие материалы в `initMaterials`).
- Цвета: `new THREE.Color('#rrggbb')` переводит hex из sRGB в linear; тёмные hex в кастомных шейдерах выглядят почти чёрными. Проверяй визуал скриншотами.
- Шейдеры (`Ocean.js`, `Sky.js`): сохраняй precision `highp`, избегай NaN/деления на ноль, не раздувай циклы; форма сетки океана — радиальная (`Ocean.buildGeometry`), лицевая сторона — против часовой стрелки (намотка проверена: `a, b, c; b, d, c`).
- `Sky` — процедурный скай-шейдер + `CubeCamera`/PMREM cubemap для отражений; `sky.time` (0=полночь, 0.25=рассвет, 0.5=полдень, 0.75=закат) и `dayLength` (600 с). `sunLightIntensity`/`sunLightColor` синхронизируют свет и воду.
- Модели процедурные: переиспользуй `Builder` (`Structures.js`), материалы `materials.js`, текстуры `textures.js`; для новых ассетов из Blender — только `GLTFLoader` и только по согласованию.
- Материалы/текстуры, созданные вручную и ставшие ненужными, освобождай (`dispose()`); не плоди дубликаты материалов.

## 4. Стандарты кода

- Форматирование как в существующих файлах: 2 пробела, одинарные кавычки, точка с запятой, отступ в 2 пробела; без табов и без `prettier`-реформатирования целых файлов.
- Имена: `camelCase` для переменных/методов, `PascalCase` для классов, `SCREAMING_SNAKE_CASE` для констант; приватные поля/методы — с `_`.
- Модули — ES-модули с именованными экспортами; без циклических импортов (проверка: `graphify cycles`).
- Тексты интерфейса — на русском, с правильной типографикой («ёлочки», многоточие); комментарии — короткие, по делу (зачем, а не что). Не комментируй очевидное.
- Никаких `console.log` в релизном коде игры (допустимы `console.error` в обработчиках ошибок); отладка — через тесты и `window.__game`.
- Не оставляй мёртвый код, закомментированные блоки и «заготовки на будущее».

## 5. Новые файлы

- Сначала попробуй обойтись без нового файла: расширь существующий модуль в его слое.
- Если файл нужен — клади его в соответствующий слой (`src/world`, `src/entities`, `src/gameplay`, `src/ui`, `src/core`), импортируй из `GameBase`/`Game`/`main.js` только через публичный API.
- Новый файл → обнови `Docs/ARCHITECTURE.md` (карта), при необходимости `Docs/GAME_DESIGN.md`; после изменений кода — `graphify update .`.
- Тесты: e2e — `tests/e2e/*.spec.js`; сценарные — `tools/test-*.mjs` (только через архитектора/QA-план).
- Ассеты — только в `assets/` по структуре из `README` каталога.
- Не создавай дублирующие конфиги (`.opencode/opencode.json` поверх корневого `opencode.jsonc`, второй `AGENTS.md` и т.п.).

## 6. Blender

- Blender MCP (`ageless-blender-mcp` 1.3.0) — только локальный сокет `127.0.0.1:9876`, аддон `blender_mcp_addon` в `~/.config/blender/4.5/scripts/addons/`.
- Запуск сервера: GUI Blender → панель «Blender MCP» (`Ctrl+Shift+M`) → Start Server; headless — `scripts/blender-mcp-server.sh` (Blender 4.5.9 LTS установлен в `~/.local/opt/blender-4.5.9-linux-x64`, симлинк `~/.local/bin/blender`).
- Перед работой проверь связь (`blender_get_scene`/`blender_get_objects`). Не используй внешние/облачные адаптеры.
- Не удаляй и не меняй чужие объекты сцены; тестовые объекты создавай с префиксом `MCP_Test_` и удаляй после проверки. Для удаления объекта — `blender_modify_object` с `delete: true`.
- `blender_execute_script` и `blender_execute_operator` — только при реальной необходимости; предпочитай декларативные инструменты (`blender_create_object`, `blender_manage_material`, `blender_manage_uv`, `blender_manage_modifier`, `blender_import_export`).
- Результаты сохраняй в `assets/` (см. `Docs/ASSET_PIPELINE.md`); исходники игры художник не редактирует.

## 7. Экспорт ассетов

- Единицы — метры (1:1), Apply All Transforms, origin у основания/в точке крепления.
- Именование `snake_case` с префиксом категории (`ship_`, `island_`, `rock_`, `tree_`, `prop_`, `weapon_`, `char_`); LOD — `_lod0/_lod1/_lod2`.
- Экспорт — glTF 2.0 Binary (`.glb`), `+Y Up`, Apply Modifiers, UV и нормали; текстуры — отдельно в `assets/textures/` (степень двойки, 512–2048).
- Обязательно проверяй выгрузку в Three.js (`GLTFLoader`) и бюджет треугольников/материалов; подробности — `Docs/ASSET_PIPELINE.md`.

## 8. MCP и внешние инструменты

- **Graphify** (локальный, `graphify-out/graph.json`, 657+ узлов): первый инструмент для вопросов об устройстве кода — `graphify def/callers/callees/query/path/affected/outline` или MCP-инструменты `graphify_*`. После изменений кода — `graphify update .` (AST-only, без внешних вызовов; `--code-only` при полной пересборке).
- **Context7** (remote `https://mcp.context7.com/mcp`, 2 инструмента): точечно для актуальной документации библиотек (Three.js, Vite, Playwright и т.д.). Не загружай документацию заранее и не отправляй в запросах код/секреты проекта.
- **Playwright MCP** (локальный `npx @playwright/mcp@0.0.88`, Chrome headless): только интерактивное исследование игры в браузере (открыть, кликнуть, снять snapshot/скриншот). Не использовать как замену автотестам.
- **Blender MCP** (локальный `blender-mcp`, сокет `127.0.0.1:9876`): только для 3D-ассетов (см. раздел 6).
- **Serena** намеренно не подключена (дублирует Graphify и дорога по контексту); решение и инструкция — в `Docs/DECISIONS.md`.
- Не вызывай MCP-инструменты «на всякий случай» и не перечисляй их все в контексте. Не публикуй и не коммить секреты; ключи — только через переменные окружения `{env:...}`.
- Правила конфигурации: корневой `opencode.jsonc` (OpenCode V2: `mcp.servers`, `plugins`, `default_agent`); `.opencode/agents/*.md` — команда; `.opencode/skills/*` — вендорные навыки; `.opencode/plugins/graphify.js` — хук Graphify.

## 9. Тестирование

- Перед сдачей любой задачи: `npm run build`; для UI/потоков — `npm run test:e2e`; для затронутых механик — профильные тесты `npm run test:regression -- <имена>` (например `combat`, `boss`, `flow2`). Для preview-сборки: `npm run preview` + `GAME_URL=http://127.0.0.1:4173/ node tools/test-build.mjs`.
- Тесты должны проходить **без ошибок в консоли и без 404/сетевых ошибок**; headless SwiftShader медленный — это нормально, логику гоняй циклами `g._update(0.05)` внутри `page.evaluate`, rAF жди только для кадров скриншота.
- Скриншоты — в `/tmp/opencode/` (e2e — `/tmp/opencode/pw-e2e/`, Playwright MCP — `/tmp/opencode/playwright-mcp/`).
- `window.__game` — тестовый хук; не удаляй его и не ломай `ui.currentScreen`/`currentPanel`.
- Подробности и полный список тестов — `Docs/TESTING.md`.

## 10. Субагенты и делегирование

- Команда: `game-architect` (primary, координатор по умолчанию), `character-specialist`, `world-specialist`, `gameplay-specialist`, `ui-specialist`, `blender-3d-artist`, `qa-reviewer` (read-only).
- Архитектор декомпозирует задачу, задаёт API-контракты, делегирует 2–3 независимым специалистам (не более!), интегрирует и запускает проверки. QA вызывается отдельно после реализации и интеграции.
- Каждый субагент получает только необходимый контекст (задача, контракт, файлы, ссылки на доки), а не историю переписки; обязан прочитать `Docs/ARCHITECTURE.md` и `Docs/AGENT_WORKFLOW.md`.
- Каждый субагент заканчивает отчёт по 7 пунктам (`Docs/AGENT_WORKFLOW.md`). Без отчёта результат не интегрируется.
- Тривиальные правки (1–2 файла) архитектор делает сам, без субагентов.
- Не запускай двух агентов на одну задачу и не допускай параллельной записи в одни файлы (матрица владения — в `Docs/AGENT_WORKFLOW.md`).
- Для независимых веток — Git worktrees (`opencode` worktree-инструменты или `git worktree`; каталог `../cursed-seas-worktrees` настроен в `opencode.jsonc`). После интеграции ветки — обязательные проверки.

## 11. Параллельное редактирование

| Зона | Владелец |
|---|---|
| `src/main.js`, `src/core/GameBase.js`, `opencode.jsonc`, `AGENTS.md`, `.opencode/**`, `Docs/**`, `tests/**`, `tools/**`, `scripts/**`, `playwright.config.js`, `package.json` | `game-architect` |
| `src/entities/**` | `character-specialist` |
| `src/world/**` | `world-specialist` |
| `src/Game.js`, `src/ship/**`, `src/gameplay/**`, `src/core/{InputBindings,Audio,Effects,utils}.js` | `gameplay-specialist` |
| `index.html`, `src/ui/**`, `src/styles/**` | `ui-specialist` |
| `assets/**` | `blender-3d-artist` |
| ничего (read-only) | `qa-reviewer` |

Один файл в каждый момент времени пишет только один агент. Межзонные изменения — через архитектора. `package.json`/lock-файлы меняет только архитектор (осознанно, без обновления версий ради обновления).

## 12. Производительность

- Цель — стабильные **60 FPS** на дискретной/встроенной GPU при `quality: high` и корректная работа на `low`; в headless SwiftShader кадр может занимать ~0.5–1.5 с — это не показатель.
- Бюджеты: не более ~150–250 draw calls в типичной сцене (проверять `renderer.info.render.calls`), сетка океана радиальная (на `low` — меньше сегментов), тени 2048 (на `low` отключаются/уменьшаются), bloom — один проход.
- В `_update`/`update` подсистем: без создания объектов/массивов/замыканий в кадре, без `new THREE.*` (кроме действительно редких событий), без `querySelector` каждый кадр.
- ИИ скелетов и боссов — только для активных лагерей/арен (см. `SkeletonManager.update`); далёкие лагеря засыпают.
- Аудио-узлы не создаются в кадре без нужды; процедурные текстуры генерируются один раз (`getTextures()`).
- После оптимизаций проверяй `npm run build` (размер бандла ~900 КБ JS / 252 КБ gzip — ориентир, не расти сильно без причины) и визуал скриншотами.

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
