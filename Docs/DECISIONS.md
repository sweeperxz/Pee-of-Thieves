# DECISIONS.md — журнал архитектурных и инфраструктурных решений

Формат: `ADR-NNN` — дата, статус, контекст, решение, последствия. Новые значимые решения добавляет архитектор (или по его поручению).

---

## ADR-001. Git-репозиторий и базовый коммит перед настройкой
- **Дата:** 2026-12-18. **Статус:** принято.
- **Контекст:** проект не был git-репозиторием; требовалась безопасная точка отката перед изменением конфигураций.
- **Решение:** `git init`, локальные `user.name/user.email`, `.gitignore` (`node_modules/`, `dist/`, `graphify-out/`, `test-results/`, `playwright-report/`, логи), базовый коммит `8f88148` с исходным состоянием проекта.
- **Последствия:** все изменения AI-среды отслеживаются в git; деструктивные операции (`reset --hard`, `clean -fd`) запрещены; worktrees доступны.

## ADR-002. Формат конфигурации OpenCode V2
- **Дата:** 2026-12-18. **Статус:** принято.
- **Контекст:** установлен OpenCode **v2.5.1**; актуальная документация — V2 (`https://opencode.ai/docs/`), схема `https://opencode.ai/config.json`. V1-формат `mcp.<name>` и `permission`/`tools` в агентах устарел.
- **Решение:** единый корневой `opencode.jsonc`: `default_agent: "game-architect"`, `plugins: ["@dietrichgebert/ponytail@5.4.0"]`, `mcp.servers` (context7, graphify, playwright, blender), `watcher.ignore`, `worktree.directory: "../cursed-seas-worktrees"`. Агенты — Markdown с V2-frontmatter (`description`, `mode`, `permissions` как упорядоченный список правил) в `.opencode/agents/`. Навыки — `.opencode/skills/<id>/SKILL.md`.
- **Последствия:** не создаём `.opencode/opencode.json` (он перекрыл бы корневой конфиг); CLI `opencode plugin add` пишет в глобальный конфиг, поэтому плагин подключён проектно; `opencode.jsonc` валидируется `opencode debug config`, `opencode debug agents`, `opencode mcp list`, `opencode plugin list`.

## ADR-003. Three.js Game Skills — вендоринг в `.opencode/skills`
- **Дата:** 2026-12-18. **Статус:** принято.
- **Контекст:** репозиторий `majidmanzarpour/threejs-game-skills` (коммит `def2d5b`, 2026-12-10) содержит 10 навыков `threejs-*`; официальный `install.sh` поддерживает только Codex/Claude/Antigravity и `--agents` (глобально).
- **Решение:** скопировать оригинальные каталоги `skills/*` (включая references/scripts/assets) в `.opencode/skills/` (проектная автодискавери OpenCode V2); файлы не изменялись. Валидация upstream-скриптом `scripts/validate_skills.py` — 10/10 OK. Проверено: `opencode run` и текущая сессия видят все 10 ID (`threejs-game-director`, `threejs-gameplay-systems`, `threejs-aaa-graphics-builder`, `threejs-aaa-vfx-builder`, `threejs-game-ui-designer`, `threejs-debug-profiler`, `threejs-qa-release`, `threejs-3d-generator`, `threejs-image-generator`, `threejs-audio-generator`).
- **Последствия:** навыки доступны из корня проекта; не копировались в `~/.claude`/`~/.agents` (нет дублей); Skills загружаются по требованию (progressive disclosure), не каждый запрос. Скрипты генерации внешних ассетов (Tripo/Gemini/ElevenLabs) требуют API-ключей и по умолчанию не используются (проект процедурный).

## ADR-004. Ponytail 5.4.0 как проектный плагин
- **Дата:** 2026-12-18. **Статус:** принято.
- **Контекст:** Ponytail (репозиторий `DietrichGebert/ponytail`, коммит `c018488`, npm `@dietrichgebert/ponytail@5.4.0`) поддерживает OpenCode 2 официально (`opencode plugin add` или `plugins` в конфиге; для V2 — `.opencode/plugins/index.js`).
- **Решение:** подключить проектно `"plugins": ["@dietrichgebert/ponytail@5.4.0"]` в `opencode.jsonc`. Не дублировать его правила в `AGENTS.md` (плагин инжектит ruleset и даёт команды `/ponytail*`, уровни `lite/full/ultra/off`); в `AGENTS.md` — только отсылка к принципу минимальной достаточной сложности.
- **Проверка:** `opencode plugin list` → `ponytail 5.4.0`; в логах — `loading plugin id=@dietrichgebert/ponytail@5.4.0`; `opencode run --agent game-architect` подтвердил активный Ponytail уровня `full` и навыки `ponytail`, `ponytail-audit`, `ponytail-debt`, `ponytail-gain`, `ponytail-help`, `ponytail-review`, `ponytail-task-to-pr`.
- **Последствия:** глобальный конфиг `~/.config/opencode` не изменялся; обновление — смена версии в `opencode.jsonc` (закреплена точная версия для воспроизводимости).

## ADR-005. Context7 — официальный remote MCP
- **Дата:** 2026-12-18. **Статус:** принято.
- **Контекст:** `upstash/context7` (коммит `5d81787`) рекомендует remote MCP `https://mcp.context7.com/mcp`; OpenCode V2 docs используют его же в примере. Проверка `curl` и MCP `initialize` без ключа — успешна (сервер Context7 4.9.14, 2 инструмента: `resolve-library-id`, `query-docs`).
- **Решение:** `mcp.servers.context7 = { type: "remote", url: "https://mcp.context7.com/mcp" }`. Ключ/аккаунт не требуется; при необходимости более высоких лимитов — `CONTEXT7_API_KEY` через `{env:...}` (не хранить в репозитории).
- **Проверка:** `opencode mcp list` → `✓ context7 connected`; через OpenCode выполнен реальный запрос документации Playwright (`webServer`, `reuseExistingServer`, `executablePath`) — ответ получен.
- **Последствия:** запросы к Context7 уходят на внешний сервис; отправляются только формулировки тем (без кода и секретов проекта). Локальная альтернатива при желании: `npx -y @upstash/context7-mcp` (не выбрана, чтобы не поднимать лишний Node-процесс).

## ADR-006. Blender 4.5.9 LTS portable + Blender MCP 1.3.0 (локальный сокет)
- **Дата:** 2026-12-18. **Статус:** заменено ADR-014 (схема с ageless-blender-mcp и headless 4.5.9 больше не используется).
- **Контекст:** Blender в системе отсутствовал, `sudo`/pacman не использовались (ограничение безопасности). `ageless-h/blender-mcp` (README: Blender 4.2+, 4.5 LTS, 5.0+; коммит `19bfd0f`, версия 1.3.0) на PyPI опубликован только 1.0.0.
- **Решение:**
  - Blender 4.5.9 LTS скачан с `download.blender.org` и распакован в `~/.local/opt/blender-4.5.9-linux-x64` (симлинки `~/.local/opt/blender`, `~/.local/bin/blender`).
  - Add-on `src/blender_mcp_addon/` скопирован в `~/.config/blender/4.5/scripts/addons/blender_mcp_addon`, включён и сохранён в user preferences.
  - Сервер установлен через `uv tool install --force "git+https://github.com/ageless-h/blender-mcp.git@19bfd0f06bebc23a06a240ac9ae731081abec9f9"` (1.3.0, 29 инструментов).
  - OpenCode: `mcp.servers.blender` — local `~/.local/bin/blender-mcp`, env `MCP_ADAPTER=socket`, `MCP_SOCKET_HOST=127.0.0.1`, `MCP_SOCKET_PORT=9876`, `protocol: legacy`.
  - Headless-запуск: `scripts/blender-mcp-server.sh` (`blender -b --python .../server/_launch.py`); GUI-запуск: аддон, `Ctrl+Shift+M` → Start Server.
- **Проверка:** создание объекта `MCP_Test_Sphere`, создание/назначение/редактирование материала `MCP_Test_Red`, чтение данных объекта/материалов, удаление объекта и материала (сцена вернулась к `Camera/Cube/Light`); `opencode mcp list` → connected; инструмент `blender_get_objects` вызван через OpenCode.
- **Последствия:** только локальное соединение `127.0.0.1:9876`; для работы инструментов Blender должен быть запущен (headless-скрипт или GUI). `blender_capture_viewport` в headless может быть недоступен. Addon `bl_info` 1.2.0 при сервере 1.3.0 — расхождение upstream, проверено совместимостью.

## ADR-007. Graphify 0.9.131 — локальный граф кода + локальный MCP
- **Дата:** 2026-12-18. **Статус:** принято.
- **Контекст:** `Graphify-Labs/graphify` (0.9.131, коммит `05849b4`) поддерживает OpenCode (`graphify install --platform opencode`, компилируемый скилл + `tool.execute.before` плагин), локальный AST-разбор без LLM и локальный MCP stdio-сервер (`graphify-mcp`, extra `[mcp]`). Требуется Python 3.11.5–3.14 (есть 3.14.10) и `uv` (установлен 0.14.0 в `~/.local/bin`).
- **Решение:**
  - `uv tool install "graphifyy[mcp,watch]"`.
  - `graphify install --project --platform opencode` → `.opencode/skills/graphify/`, `.opencode/plugins/graphify.js`, секция `## graphify` в `AGENTS.md`.
  - `.graphifyignore`: `node_modules/`, `dist/`, `graphify-out/`, `.opencode/`, `test-results/`, `playwright-report/`, `assets/` (иначе в граф попадают скрипты/ассеты навыков; после исключения — 44 файла проекта).
  - Первичная сборка строго локальная: `graphify extract . --code-only` (без семантического LLM-прохода по документам; ничего не отправляется наружу), затем `graphify cluster-only .`.
  - OpenCode: `mcp.servers.graphify` — local `~/.local/bin/graphify-mcp --graph graphify-out/graph.json`, `cwd: "."`, `protocol: legacy`.
  - Обновление: `graphify update .` (AST-only, без внешних вызовов) после изменений кода; первичная пересборка при необходимости: `graphify extract . --code-only --force --allow-dedup-shrink && graphify cluster-only .`.
  - Имена сообществ без LLM (плейсхолдеры/ hub-имена); `graphify label` не используется, чтобы не отправлять код во внешние LLM.
- **Проверка:** граф 657 узлов / 1711 рёбер / 21 сообщество (включая новые тесты и скрипты); CLI-запросы (`def Ocean`, `callers waterHeight`, `path "Game" "Contracts"`, `query ... --budget 500`) и MCP-инструменты через OpenCode (`god_nodes`, `query_graph`, `shortest_path`) работают.
- **Последствия:** `graphify-out/` в `.gitignore` (генерируется и пересобирается локально); плагин Graphify добавляет напоминание к первой shell-команде сессии; в `AGENTS.md` сохранена секция `## graphify` (обновляется установщиком).

## ADR-008. Playwright MCP 0.0.88 — только интерактивный браузер
- **Дата:** 2026-12-18. **Статус:** принято.
- **Контекст:** `microsoft/playwright-mcp` (0.0.88, коммит `8725bb0`) — официальный MCP; README для OpenCode содержит устаревший V1-пример, поэтому конфиг составлен по OpenCode V2 docs (`mcp.servers`, `type: local`, `command`).
- **Решение:** `mcp.servers.playwright`: `npx -y @playwright/mcp@0.0.88 --browser chrome --headless --isolated --no-sandbox --viewport-size 1280x720 --output-dir /tmp/opencode/playwright-mcp`, `protocol: legacy`. Абсолютный путь к `npx` (`~/.local/share/fnm/aliases/default/bin/npx`), т.к. PATH фонового сервиса OpenCode может отличаться от интерактивного shell.
- **Проверка:** `opencode mcp list` → connected (25 инструментов); через OpenCode выполнены `browser_navigate` на `http://127.0.0.1:5173/`, `browser_evaluate` (`screen: "menu"`, `ready: true`, 0 ошибок), `browser_take_screenshot` (файл в `/tmp/opencode/playwright-mcp/`), `browser_close`.
- **Последствия:** MCP не используется в автотестах; headless-режим выбран для работы без GUI; при необходимости видимого браузера убрать `--headless` из конфига.

## ADR-009. Playwright Test + сохранение существующей тестовой инфраструктуры
- **Дата:** 2026-12-18. **Статус:** принято.
- **Контекст:** в проекте уже были `playwright-core` 1.66.0 (в `package.json` диапазон `^1.57.0`), `tools/harness.mjs` и 9 сценарных тестов `tools/test-*.mjs`; `@playwright/test` отсутствовал. Требовалось «Playwright Test запускает тесты» и «использовать существующую инфраструктуру, не создавать конкурирующую».
- **Решение:**
  - Установлен `@playwright/test@1.66.0` (точно под установленный `playwright-core` 1.66.0), добавлены scripts `test:e2e`, `test:regression`.
  - `playwright.config.js` + 3 компактных smoke-теста `tests/e2e/smoke.spec.js` (загрузка/ошибки/ресурсы, новая игра → пролог → HUD → штурвал → пауза/настройки, панели поверх меню). `webServer` автоматически поднимает/переиспользует dev-сервер; для preview — `GAME_URL`.
  - Существующие `tools/test-*.mjs` сохранены как глубокий сценарный слой; добавлен только оркестратор `tools/run-regression.mjs`, который при необходимости сам поднимает Vite и запускает выбранные тесты с таймаутами.
- **Проверка:** `npm run test:e2e` → `3 passed (1.4m)`; `npm run build` — OK; preview-smoke и e2e по preview — см. `Docs/AI_ENVIRONMENT_REPORT.md`.
- **Последствия:** два чётко разделённых уровня тестов (быстрый e2e и глубокая регрессия); дублирование сценариев минимально; package.json изменён только необходимым ( devDependency + 2 scripts).

## ADR-010. Команда субагентов и принудительное разделение владения
- **Дата:** 2026-12-18. **Статус:** принято.
- **Контекст:** требовались 7 ролей с зонами ответственности и правилами, исключающими параллельную запись в одни файлы и лишний расход контекста.
- **Решение:**
  - `.opencode/agents/`: `game-architect` (primary, `default_agent`), `character-specialist`, `world-specialist`, `gameplay-specialist`, `ui-specialist`, `blender-3d-artist`, `qa-reviewer`.
  - Владение файлами закреплено в frontmatter через V2 `permissions` (`edit: * = deny`, затем разрешение только своей зоны). QA — read-only (`edit: * = deny`), shell — белый список тестов/сборки/чтения + `ask` на остальное.
  - Специалистам запрещён вызов субагентов (`subagent: * = deny`); архитектору разрешены только `explore`, `general` и 6 ролей команды.
  - `game-architect` — агент по умолчанию (`default_agent`), чтобы новые сессии начинали с координации; Build/Plan доступны переключением.
  - Общие правила — `AGENTS.md` (автозагрузка) + `Docs/ARCHITECTURE.md`, `Docs/AGENT_WORKFLOW.md` (обязательное чтение); отчёт по 7 пунктам; максимум 2–3 параллельных специалиста; QA отдельно после интеграции; тривиальные задачи архитектор делает сам.
- **Проверка:** `opencode debug agents` показывает все 7 агентов с корректными `mode`, `permissions`, `color`, `description`; `opencode run --agent game-architect` подтвердил роль, набор skills и Ponytail.
- **Последствия:** зоны можно расширять только правкой frontmatter архитектором; при передаче задачи субагенту архитектор указывает контракт и файлы.

## ADR-011. Serena не подключается по умолчанию
- **Дата:** 2026-12-18. **Статус:** принято (пересмотреть при необходимости).
- **Контекст:** `oraios/serena` (2.1.1.dev, коммит `15c49a3`) — MCP/LSP-сервер семантической навигации и символьного редактирования. Официальная инструкция для OpenCode: `uv tool install -p 3.13 serena-agent`, `serena init`, затем `mcp.servers.serena = { type: "local", codemode: false, command: ["serena","start-mcp-server","--context","opencode","--project-from-cwd"] }`.
- **Решение:** **не устанавливать и не включать.** Причины: (1) Graphify уже покрывает вопросы архитектуры, связей файлов, вызовов и влияния изменений (локально, без LLM); (2) Serena в контексте OpenCode работает с `codemode: false` и добавляет много инструментов в список каждого запроса — прямой расход контекста; (3) для ~12 тыс. строк JS выгода LSP-навигации/символьного редактирования ниже стоимости сопровождения второго MCP и LSP-серверов; (4) принцип «не устанавливать MCP ради количества».
- **Ручное подключение при необходимости:** `uv tool install -p 3.13 serena-agent && serena init`, затем добавить в `opencode.jsonc`:
  ```jsonc
  "serena": {
    "type": "local",
    "codemode": false,
    "command": ["/home/max/.local/bin/serena", "start-mcp-server", "--context", "opencode", "--project-from-cwd"]
  }
  ```
  и проверить `opencode mcp list`.

## ADR-012. TypeScript не внедряется
- **Дата:** 2026-12-18. **Статус:** принято.
- **Контекст:** проект — чистый JavaScript (ESM) + Vite; TypeScript не установлен и не упоминается в исходниках. В задаче требуется лишь зафиксировать правила работы с TypeScript.
- **Решение:** не добавлять TypeScript/tsconfig/сборку типов; в `AGENTS.md` зафиксировано: проект на JS, JSDoc для неочевидных контрактов; если TS будет внедрён отдельным решением — `strict: true`, без `any`.
- **Последствия:** никаких изменений исходников игры; при будущем внедрении TS — отдельная задача с миграцией и обновлением тестов/доков.

## ADR-013. Документация и ассеты
- **Дата:** 2026-12-18. **Статус:** принято.
- **Контекст:** требовались `AGENTS.md`, `Docs/{GAME_DESIGN,ARCHITECTURE,ASSET_PIPELINE,AGENT_WORKFLOW,TESTING,DECISIONS}.md`, отчёт `Docs/AI_ENVIRONMENT_REPORT.md`; существовал только `README.md`.
- **Решение:** документация написана по фактам из кода/графа; неизвестное помечено `TODO` (инвентарь, загрузчик ассетов, замеры FPS, бюджет draw calls). Создан каталог `assets/{blender,models,textures,anims}` с `README.md` без изменения игровых моделей. Язык документации — русский.
- **Последствия:** `Docs/` — источник правды для агентов; при изменениях архитектуры/механик/решений документация обновляется архитектором (проверка — в чек-листе `AGENT_WORKFLOW.md`).

## ADR-014. Переход на официальный Blender Lab MCP 1.0.3 и GUI Blender 5.3.1
- **Дата:** 2026-12-18. **Статус:** принято (заменяет ADR-006).
- **Контекст:** пользователь установил Blender 5.3.1 (`~/Documents/blender-5.3.1-linux-x64`) и официальный аддон Blender Lab «MCP» 1.0.3 (`~/Downloads/mcp-1.0.3.zip` → `~/.config/blender/5.3/extensions/user_default/mcp/`). Официальный аддон слушает тот же `localhost:9876`, что и headless-связка ageless 1.3.0 + Blender 4.5.9; в GUI-панели появилась ошибка `[Errno 98] Address already in use`. Протокол официального аддона (сырой TCP-мост `{"type":"execute","code":...}`) несовместим с `ageless-blender-mcp`.
- **Решение:**
  - Остановлен headless Blender 4.5.9, удалён `ageless-blender-mcp` (`uv tool uninstall ageless-blender-mcp`).
  - Установлен официальный сервер: `uv tool install --python 3.11 "git+https://projects.blender.org/lab/blender_mcp.git@2cea8d566dde07fbac28a61d698909d69724e853#subdirectory=mcp"` → `blender-mcp 1.0.3`, 26 инструментов (`get_objects_summary`, `execute_blender_code`, `get_screenshot_of_window_as_image`, `render_viewport_to_path`, `*_for_cli`, документация Blender API/Manual и др.).
  - `opencode.jsonc` → `mcp.servers.blender`: `command: ["/home/max/.local/bin/blender-mcp"]`, `environment: { BLENDER_MCP_HOST: "localhost", BLENDER_MCP_PORT: "9876" }`, `protocol: "legacy"`.
  - `scripts/blender-mcp-server.sh` переписан под headless-фолбэк официального стека: `blender -b --online-mode --command blender_mcp` (проверено на порту 9877).
  - Документация (`AGENTS.md`, `Docs/ASSET_PIPELINE.md`, `.opencode/agents/blender-3d-artist.md`) обновлена под официальные инструменты и правило `result = {...}` в `execute_blender_code`.
- **Проверка:** `opencode mcp list` → `✓ blender connected`; через OpenCode прочитана сцена GUI Blender 5.3.1 (`Collection: Camera, Cube, Light`); создан объект `MCP_Test_GoldenSphere` с материалом `MCP_Test_Gold` — объект появился в окне GUI Blender (подтверждено `get_screenshot_of_window_as_image`); после проверки объект и материал удалены (`execute_blender_code`), сцена снова `Cube`, `Light`, `Camera`.
- **Последствия:** MCP управляет видимой GUI-сессией Blender 5.3.1; для работы OpenCode нужен запущенный Blender 5.3.1 с активным мостом (`Preferences → Add-ons → MCP → Start MCP Bridge Server`, Auto Start включён, нужен `Allow Online Access`). Порт 9876 должен быть свободен от других процессов. Старые файлы 4.5.9 в `~/.local/opt` и `~/.config/blender/4.5` оставлены, но не используются.

## ADR-015. Интеграция внешней модели корабля Dutch Ship Medium (Poly Haven, CC0)
- **Дата:** 2026-12-18. **Статус:** принято.
- **Контекст:** пользователь добавил модель `assets/models/dutch_ship_medium_1k.blend/` (.blend + 12 PNG-текстур, 1k) и попросил подключить её в игру без переделки модели. Модель: Poly Haven «Dutch Ship Medium» (`polyhaven.com/a/dutch_ship_medium`, CC0; авторы James Ray Cock, Nicolò Zubbini, Rico Cilliers), 69 162 треугольника, 3 материала (hull, rigging, sails с alpha-картой), длина корпуса ~22 м, высота с мачтами ~24,7 м.
- **Решение:**
  - Экспорт в `assets/models/dutch_ship_medium_1k.glb` (4,2 МБ): Blender 5.3.1 glTF exporter, поворот мешей на 180° вокруг Z (нос → `-Z` игры), `+Y up`, метры 1:1, вода на `y=0`, текстуры WebP (quality 88, `EXT_texture_webp` — GLTFLoader r187 поддерживает), alpha парусов включена в baseColor.
  - Новый модуль `src/ship/DutchShip.js`: `loadDutchShipAsset()` (GLTFLoader по `new URL('../../assets/models/dutch_ship_medium_1k.glb', import.meta.url)`) и `applyDutchShipVisual(refs, mats, renderer, asset)`.
  - Процедурный `buildShipModel(mats)` остаётся **fallback** и источником динамических деталей: в Dutch-режиме скрывается его оболочка, остаются флаг, вымпел и светлячки фонарей (переставлены на голландский корпус), добавляется флагшток с навершием; колёсный штурвал скрыт (у модели свой рулевой узел / whipstaff).
  - Контракт `refs` расширен: `refs.helm` (камера/точка стояния/штурвал/борт — `{ deckY: 1.95, camY: 3.75, camZ: 5.30, wheelZ: 5.00, boardLz: 5.15, exitLz: 5.15, … }`), `refs.deckProfile` (зона палубы z ∈ [-3.45, 5.62], ширина до 2.1 м), `refs.dutchSails`, `refs.wheelCenter`, `refs.colliders` (грот-мачта z=1.0, рубка z=3.0). `Player` (`boardShip/exitHelm/updateHelm/updateShipWalk`) и `Interactions` читают эти поля с fallback на старые значения; `Ship.deckInfo` использует `deckProfile`; `Ship.syncTransform` показывает/скрывает `dutchSails` по `sailAmount > 0.035`.
  - `Ship` конструктор принимает `renderer`, создаёт `this.ready = this._loadDutchShip(mats)`; `GameBase.init` ждёт `await this.ship.ready` (при ошибке загрузки — `console.warn` и процедурный корабль).
  - Паруса: `alphaTest = 0.5` (без transparent-сортировки), `castShadow = false`, лёгкая эмиссия по albedo (0.34), чтобы тёмная ткань не была чёрной с тени; текстура парусов в модели сама по себе тёмная (угольная).
- **Проверка:** `npm run build` (GLB в `dist/assets/…glb`, 4,2 МБ); `npm run test:e2e` — 3/3 (dev и preview); `GAME_URL=4173` `test-build.mjs` — OK, `dutchVisual: true`; `test-sail.mjs` и `test-flow2.mjs` — без ошибок; скриншоты `/tmp/opencode/dutch-*.png`, `dutch2-*.png`, обновлённые `10-helm/11-sailing/12-deck/22-sunset`.
- **Последствия:** визуал корабля — внешний GLB (WebP-текстуры), физика/коллизии/сейвы не менялись. В git — `DutchShip.js` и `.glb`; исходники `.blend` + PNG (35 МБ) лежат локально в `assets/models/dutch_ship_medium_1k.blend/` и игнорируются git. Загрузка с таймаутом 15 с и динамическим импортом `GLTFLoader` (отдельный чанк); при неудаче — процедурный fallback. Ограничения: паруса не анимируются по степени поднятия (появляются/исчезают целиком при `sailAmount > 0.035`); колесо штурвала не вращается (скрыто); зона ходьбы по палубе ограничена главной палубой (на ют и бак не подняться). При необходимости — заменить статичные паруса на скелетную/вершинную анимацию или LOD.

## ADR-016. Редизайн UI по референсам Sea of Thieves и two-pane настройки
- **Дата:** 2026-12-18. **Статус:** принято.
- **Контекст:** пользователь приложил 8 референсов UI (HUD с монетой-черепом и пергаментным свитком цели, радиальное колесо, пергаментная карта, инвентарь/экипировка, Game Options, двухпанельные Settings с категориями, диалоговая плашка) и ТЗ на меню настроек графики.
- **Решение:** переработаны `index.html`, `src/ui/UI.js`, `src/styles/{base,hud,panels}.css`: тёмное бирюзово-изумрудное стекло + папирус/золото, рваные края (clip-path/SVG-шум data-URI, без внешних ассетов), Philosopher/Manrope; золото с монетой-черепом перенесено в левый верхний угол, цель/контракты — пергаментный свиток справа сверху, витали с медальоном, диалог — чёрная мазковая плашка с золотым именем; `drawMap()` — пергаментная карта; панели `board/journal/shipwright/armory` в едином стиле; `pause` — Game Options со списком слева; `settings` — две колонки (категории «Управление и мышь», «Звук», «Графика», «Управление (клавиши)»; все 21 `[data-setting]` в DOM, неактивные вкладки скрыты классом `hidden`, так что `#btn-settings` из меню по-прежнему содержит `master`, а из паузы открывается вкладка с `fov`). Добавлены `data-action="settings-tab|auto-graphics|reset-graphics"`, `#dlg-next`, чип якоря `#anchor-status`.
- **Последствия:** все контрактные id/классы/data-action сохранены, e2e 5/5; `#hud-gold` теперь в `#hud-left`, цель/контракты — в `#hud-right`. Радиальное колесо предметов (Tab) не делалось — существующее управление 1/2/3/колесо/Q не менялось. Опциональные визуальные нюансы на разрешениях <390px не проверялись.

## ADR-017. Графическая система AAA-уровня (`src/graphics/`)
- **Дата:** 2026-12-18. **Статус:** принято.
- **Контекст:** ТЗ на 4 пресета (Low/Medium/High/Ultra), централизованный GraphicsManager, свет/тени, AA/постобработка (GTAO, Bloom, тонмаппинг, виньетка), качество океана/текстур/частиц, адаптивное разрешение (60 FPS / 16.67 мс, гистерезис), детектор железа, UI настроек и QA-сравнение.
- **Решение:**
  - `src/graphics/{GraphicsPresets,GraphicsManager,PostProcessing,ShadowManager,AdaptiveResolution,TextureManager,QualityDetector}.js`; интеграция в `GameBase` (`init`, `_applyQuality`, `applySettings`, `resetSettings/resetGraphicsSettings/autoDetectGraphics/getGraphicsInfo`, `_frame`), сохранение в `cursed_seas_settings_v1` (21 ключ в `defaultSettings`), санитизация в конструкторе `GameBase` (включая `ultra`).
  - Тени: один `DirectionalLight`, `THREE.PCFShadowMap` + `shadow.radius` (1024/1.2 → 2048/1.8 → 2048/2.6 → 4096/3.4).
  - Постобработка: `EffectComposer`: RenderPass → [GTAOPass] → [UnrealBloomPass] → OutputPass → [SMAAPass|FXAAPass] → [Vignette ShaderPass]; MSAA реализован `samples=4` у render target композера (fallback на SMAA при `maxSamples<4`); цепочка пересобирается на лету; GTAO создаётся лениво.
  - Тонмаппинг: **ACES Filmic во всех пресетах**. AgX поддержан в `PRESET_TONE_MAPPING`, но на Ultra в headless-QA давал «вымытую» картинку и отключён (см. `GRAPHICS_QA_REPORT.md`).
  - Вода/отражения: `WaterMath.setWaveDetail` ↔ `Ocean uWaveDetail` (синхронно, только WAVES[3..4]); `ocean.setQuality({water, reflection})` (пересборка сетки 96×48…256×132 с dispose, детализация фрагмента/пены/отражений через uniforms); `sky.setQuality(reflection)` (cubeRT 128/256/256/512, envInterval 12/9/7/5 с, PMREM ≥256 — ограничение three r187).
  - Текстуры: `TextureManager` — анизотропия 1/2/8/16 (clamp по GPU), mipmap-сохраняющая перезагрузка; KTX2 не добавлялся (ассеты WebP/PNG, транскодер не бандлится).
  - Частицы: `Effects.setQuality(0..3)` → density 0.35/0.65/1.0/1.35.
  - Адаптивное разрешение: `AdaptiveResolution` (1-с окна, down >19 мс ×3 окна, up <17.8 мс ×4 окна, шаг 5%, 0.65–1.0, кадры >250 мс игнорируются); `frameLimit` (30/60/120) работает при `vsync=false`.
  - Детектор: `QualityDetector` (WebGL2, GPU-строка, max texture size, MSAA samples, ядра, память, DPR; software → low).
- **Проверки:** `tests/e2e/graphics.spec.js` (2 теста: 4 пресета, живые опции, авто-детект, сброс, сохранение после reload) — 2/2 на dev и preview; `tools/graphics-qa.mjs` — 8 скриншотов + JSON, ошибок нет; отчёт `Docs/GRAPHICS_QA_REPORT.md`.
- **Последствия:** главный JS-бандл вырос до ~1.09 МБ (gzip 328 КБ) из-за шейдеров GTAO/SMAA/FXAA; при желании вынести в lazy-чанки. Реальный FPS на GPU не измерялся (только SwiftShader).

## ADR-018. Анимации и интерактив корабля: паруса, штурвал, якорь/кабестан, запрыгивание
- **Дата:** 2026-12-18. **Статус:** принято.
- **Контекст:** требование пользователя анимировать корабль (сворачивание/разворачивание парусов, вращение штурвала, якорь через кабестан с E + W, запрыгивание на борт) и взаимодействовать с динамическими элементами модели.
- **Решение:**
  - **Паруса:** `dutch_ship_medium_sails` разбит по связным компонентам (сварка по позиции) на 4 паруса (`refs.dutchSailParts`) с pivot по центру верхней кромки; `Ship.updateDutchSails` плавно масштабирует `scale.y/x/z` от `sailAmount` (0 — полоса у рея, 1 — раскрыт) + покачивание от ветра/времени. `refs.dutchSails` — Group.
  - **Штурвал:** процедурный `refs.wheel` (scale 0.32) на `(0, 2.90, 4.00)`, `refs.wheelCenter = (0, 1.95, 4.00)`, вращается `rotation.z = -rudderAngle * 2.35`; сохранён `upgradeVisuals.wheelGilt`; добавлен коллайдер тумбы.
  - **Якорь/кабестан:** `Ship.anchorT` 0..1, геттеры `anchorDown/anchorMoving`, `setAnchorT`. При `anchorT=0` формулы хода не изменены; `anchorHold = smoothstep(0.35, 0.9, anchorT)` тормозит ход и руль. Процедурный кабестан `(0.85, 1.85, 1.75)` (вращается `anchorT·TAU·3`), якорь + цепь (InstancedMesh) у правого борта в носу (raisedY 3.2 → loweredY −3.2). Взаимодействие: E у кабестана (r=1.6) → `player.mode='helm'`, `helmStation='capstan'` (оружие и steer-HUD скрыты, камера у кабестана); W опускает (если `anchorT<0.5`) / поднимает (если ≥0.5) с фиксацией направления на нажатие, S — обратно, цикл ~3.4 с; E — отпустить. Всплеск/пена/звук при пересечении воды. `state.ship.anchorT` сохраняется (`defaultState`, `Game.syncState/_bindState`), старые сейвы → 0.
  - **API в `Player` (без monkey-patch):** `helmStation`, `enterCapstan()`, `exitCapstan()`, `boardShipAt(lx, lz)`, ветка `updateHelm` для кабестана, `exitHelm` для кабестана. Шим `installPlayerStationApi` из `Interactions.js` удалён (агент не имел прав на `src/entities/**`; перенесено архитектором).
  - **Запрыгивание:** в `Interactions` для `foot`: у любого борта (`|lx|≤4.2`, `lz∈[-12,11.5]`, вода/мель/низкий берег) — «Взобраться на борт» (E) или автоподъём прыжком (Space в воде/низком прыжке); посадка в проекции z с clamp по `deckProfile` и разрешением коллайдеров; классическая подсказка у пирса «Подняться на борт «Морской Швабры»» сохранена.
  - **HUD:** чип `#anchor-status` («⚓ опущен»/проценты/«отдача…»/«подъём…»), `#steer-hud` скрыт в режиме кабестана.
- **Проверки:** build, e2e 5/5 (dev) и 2/2 graphics (preview), test-sail/test-flow2 (без ошибок), скриптовая проверка парусов/штурвала/якоря/торможения/сохранения/`boardShipAt`; скриншоты `/tmp/opencode/new-side-sails-*.png`, `final2-*.png`, `final-*.png`.
- **Ограничения:** стаксель у бушприта входит в rigging и виден при `sailAmount=0`; свёрнутые паруса — тонкие полосы у реев; опущенный якорь под непрозрачной водой (видны цепь и всплеск); в режиме кабестана `steer-HUD` скрыт, подсказка показывает прогресс `anchorT`; `Player.pos` в режиме кабестана указывает на кабестан (цель для врагов).
