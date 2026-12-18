# ASSET_PIPELINE.md — пайплайн ассетов и Blender MCP

## 1. Текущее состояние

- Большая часть игры использует **процедурные ассеты**: геометрия окружения (`Structures.js`, `EnvironmentProps.js`, `Skeleton.js`, `Weapons.js`, `SkeletonManager.js`), текстуры (`src/world/textures.js`, `getTextures()`), материалы (`src/world/materials.js`), звук (`src/core/Audio.js`).
- **Подключён один внешний ассет:** модель корабля «Морская Швабра» — `assets/models/dutch_ship_medium_1k.glb` (Poly Haven «Dutch Ship Medium», CC0, 69 162 треугольника, 4,2 МБ, WebP-текстуры внутри). Загружается через `GLTFLoader` (динамический `import()`, отдельный чанк) в `src/ship/DutchShip.js` по `new URL('../../assets/models/dutch_ship_medium_1k.glb', import.meta.url)` (Vite кладёт файл в `dist/assets/`). Процедурный `ShipModel.js` остался fallback и источником флага/вымпела/свечения фонарей.
- Исходник модели лежит рядом: `assets/models/dutch_ship_medium_1k.blend/` (`dutch_ship_medium_1k.blend` + `textures/*_1k.png`, 35 МБ) — **не коммитится** (`.gitignore`: `assets/models/*.blend/`), в рантайме PNG не используются (экспортированы в GLB как WebP); в git хранится только `.glb`.
- Каталог `assets/` и структура ниже — для ассетов из Blender; исходники игры художник не редактирует.

```
assets/
├── README.md          — краткие правила и структура
├── blender/           — исходники .blend (по одному .blend на модель/сцену)
├── models/            — экспорт .glb для Three.js
├── textures/          — PNG/JPG/WebP (PBR-карты, decals)
└── anims/             — отдельные анимационные клипы (если не встроены в .glb)
```

## 2. Blender на этой машине

| Компонент | Значение |
|---|---|
| Blender (GUI) | **5.3.1** (portable, скачан пользователем): `~/Documents/blender-5.3.1-linux-x64/blender` |
| Blender (старый) | 4.5.9 LTS остаётся в `~/.local/opt/blender-4.5.9-linux-x64` (симлинк `~/.local/bin/blender`); для официального аддона не используется |
| Python системы | 3.14.10 (Blender использует свой встроенный Python) |
| Совместимость | официальный аддон Blender Lab «MCP» 1.0.3 требует Blender **5.1+** |
| Add-on | официальный Blender Lab «MCP» **1.0.3** (`~/Downloads/mcp-1.0.3.zip`), установлен в `~/.config/blender/5.3/extensions/user_default/mcp/`; в Blender включены аддон и `Preferences → System → Allow Online Access` |
| MCP-сервер | официальный `blender-mcp` **1.0.3** из `https://projects.blender.org/lab/blender_mcp.git`, коммит `2cea8d566dde07fbac28a61d698909d69724e853` (`v1.0.3`): `uv tool install --python 3.11 "git+https://projects.blender.org/lab/blender_mcp.git@2cea8d566dde07fbac28a61d698909d69724e853#subdirectory=mcp"`; бинарник `~/.local/bin/blender-mcp`, 26 инструментов MCP |
| Транспорт | только локальный TCP-сокет `localhost:9876`; переменные `BLENDER_MCP_HOST=localhost`, `BLENDER_MCP_PORT=9876` |
| Конфигурация OpenCode | `opencode.jsonc` → `mcp.servers.blender` (local, `protocol: legacy`) |

> История: ранее использовалась связка `ageless-blender-mcp` 1.3.0 + headless Blender 4.5.9 (аддон `blender_mcp_addon` в `~/.config/blender/4.5/scripts/addons/`). Она заменена официальной схемой Blender Lab (см. ADR-014 в `Docs/DECISIONS.md`); старые файлы в `~/.local/opt` и `~/.config/blender/4.5` не удалялись.

### Запуск моста Blender

- **GUI-сессия (обычная работа):** в Blender 5.3.1 → `Preferences → Add-ons → MCP` → **Start MCP Bridge Server** (Auto Start включён — при следующем запуске Blender мост поднимется сам). Нужен `Allow Online Access` во вкладке System. Статус должен быть «Server is running»; порт `localhost:9876`.
- **Headless-фолбэк (если GUI Blender не запущен):**
  ```bash
  ./scripts/blender-mcp-server.sh     # blender -b --online-mode --command blender_mcp; лог /tmp/opencode/blender-mcp-server.log, pid /tmp/opencode/blender-mcp.pid
  # остановка:
  kill "$(cat /tmp/opencode/blender-mcp.pid)"
  ```
  Скрипт сам проверяет, свободен ли порт 9876, ищет Blender 5.3.1 и официальный аддон.
- **Частая ошибка:** `[Errno 98] Address already in use` в панели аддона означает, что порт 9876 уже занят другим процессом. Проверьте `ss -ltnp | grep 9876`: если это старый headless-процесс — остановите его (`kill <pid>`), если GUI-мост уже запущен — второй не нужен. Два моста на одном порту одновременно невозможны.
- Проверка подключения: `opencode mcp list` (`✓ blender connected`) → инструменты `tools.blender.get_objects_summary` / `get_blendfile_summary_path_info` в сессии. Без запущенного моста MCP-сервер стартует, но вызовы инструментов вернут ошибку соединения с сокетом.

### Проверка (выполнена при настройке)

1. `get_objects_summary` на GUI Blender 5.3.1 → коллекция `Collection`: `Camera`, `Cube`, `Light`, активный объект `Cube`, файл не сохранён.
2. `execute_blender_code` (создание `MCP_Test_GoldenSphere` + материал `MCP_Test_Gold` с metallic 0.9, roughness 0.2, smooth shading) → объект появился в окне GUI Blender и в Outliner (подтверждено `get_screenshot_of_window_as_image`).
3. Сценарий на официальном сервере проверялся и через headless-фолбэк (`blender -b --online-mode --command blender_mcp --port 9877`) — порт слушается.
4. Ранее на headless Blender 4.5.9 (ageless) проверялись создание/редактирование/удаление объектов и рендер — демо-кадр `/tmp/opencode/blender-mcp-demo.png`.

> Важно: `execute_blender_code` возвращает данные через переменную `result = {...}` (JSON-сериализуемый dict), а не через `return`. Тестовые объекты называй с префиксом `MCP_Test_` и удаляй после проверки (`bpy.data.objects.remove(obj, do_unlink=True)`). Официальный сервер выполняет Python-код в Blender без песочницы — не запускай деструктивный код над чужими объектами без подтверждения.

## 3. Правила именования и структуры

| Категория | Префикс | Пример |
|---|---|---|
| Корабль и детали | `ship_` | `ship_wheel.glb`, `ship_cannon.glb` |
| Острова/террейн | `island_` | `island_rock_arch.glb` |
| Скалы | `rock_` | `rock_cliff_a.glb` |
| Деревья/растения | `tree_`, `plant_` | `tree_palm_a.glb`, `plant_fern.glb` |
| Реквизит | `prop_` | `prop_crate.glb`, `prop_lantern.glb` |
| Оружие | `weapon_` | `weapon_sabre_mop.glb` |
| Персонажи | `char_` | `char_skeleton_grunt.glb` |
| Анимации | `anim_` | `anim_walk.glb` или встроены в `.glb` |

- Только `snake_case`, латиница, без пробелов; версии — `_v2`, LOD — `_lod0`, `_lod1`, `_lod2`.
- Исходник и экспорт называются одинаково: `assets/blender/prop_crate.blend` → `assets/models/prop_crate.glb`.
- Текстуры: `<asset>_basecolor.png`, `<asset>_normal.png`, `<asset>_roughness.png`, `<asset>_emissive.png` в `assets/textures/`.

## 4. Требования к моделям и экспорту (glTF 2.0 Binary)

- **Единицы:** метры, масштаб 1:1. Применить трансформации: `Object → Apply → All Transforms`.
- **Ориентация:** glTF `+Y Up` (Blender при экспорте конвертирует Z-up → Y-up). Лицевая сторона модели — вдоль локального `-Z` (как у корабля/игрока в игре).
- **Origin:** у основания объекта (статичные модели), в точке крепления (оружие, детали корабля, колёса/руль).
- **Модификаторы:** применять (`Apply Modifiers`) перед экспортом; модификатор Armature оставлять для скелетной анимации.
- **UV и нормали:** UV-развёртка обязательна для текстурных моделей (Smart UV Project / ручные швы, без перекрытий для уникальных зон); нормали — наружу, без инвертированных граней; для нормал-карт — тангенсы.
- **Материалы:** Principled BSDF; экспорт материалов glTF; одна модель — по возможности 1–3 материала; эмиссия для светящихся элементов (глаза скелетов, кристаллы, фонари).
- **Анимации:** keyframe-анимации объектов/Armature с именами `anim_*`; частота 24–30 fps; для зацикленных клипов — первый и последний кадр совпадают.
- **Текстуры:** PNG/JPG/WebP, степень двойки (512/1024/2048), без абсолютных путей; упаковка в `.glb` допустима для компактности, но исходники хранить в `assets/textures/`.
- **Бюджеты (рекомендации, уточнять по задаче; формальных замеров пока нет — TODO):**

| Тип | Треугольники (LOD0) | Материалы | Текстуры |
|---|---|---|---|
| Реквизит | до 3 000 | 1–2 | до 1024 |
| Оружие / viewmodel | до 8 000 | 1–3 | до 1024 |
| Персонаж | до 15 000 | 2–4 | до 2048 |
| Дерево / растение | до 4 000 | 1–2 (alpha-test листья) | до 1024 |
| Скала / окружение | до 5 000 | 1–2 | до 2048 |
| Корабль (целиком) | до 60 000 | до 6 | до 2048 |

- Для дальних объектов — LOD1/LOD2 (≤ 50% и ≤ 15% треугольников LOD0) или инстансинг.

## 5. Экспорт из Blender

`File → Export → glTF 2.0` (`.glb`), либо через MCP `blender_import_export`:

| Параметр | Значение |
|---|---|
| Format | glTF Binary (`.glb`) |
| Include | Selected Objects (только нужные объекты; коллекции называть осмысленно) |
| Transform | `+Y Up` |
| Data | Apply Modifiers ✔, UVs ✔, Normals ✔, Tangents ✔ (если есть normal map), Materials: Export, Cameras/Lights ✘ |
| Animation | при наличии — Active Actions / NLA Tracks, Sampling Anim ✔ |
| Compression | Draco — не используется (декодер не подключён); обычный `.glb` |

## 6. Проверка и интеграция в Three.js

1. **Blender:** переимпортировать `.glb` в пустую сцену, проверить масштаб (1 м = 1 единица), ориентацию, материалы, UV, число треугольников (`blender_get_scene` / статистика).
2. **Three.js (после интеграции):** `GLTFLoader` из `three/addons/loaders/GLTFLoader.js`; загрузка один раз при инициализации (не в кадре), кэширование, `mesh.castShadow/receiveShadow`, при необходимости `SRGBColorSpace` для basecolor-текстур (glTFLoader делает это сам), `frustumCulled`, LOD через `THREE.LOD`.
3. **Визуальная проверка:** открыть игру (Playwright MCP или `npm run test:e2e`), снять скриншот, проверить посадку на рельеф/точки крепления, отсутствие чёрных/розовых материалов, влияние на `renderer.info` (draw calls, triangles) и FPS.
4. **Ответственный за интеграцию:** `world-specialist` (окружение, острова) или `character-specialist` (персонажи, оружие) по контракту архитектора; художник предоставляет в отчёте путь, габариты, треугольники, материалы и инструкцию по подключению.
5. После интеграции: `npm run build`, `npm run test:e2e`, профильные тесты, `graphify update .`.

### Пример: Dutch Ship Medium → `dutch_ship_medium_1k.glb`

- Blender 5.3.1 headless: меши повёрнуты на 180° вокруг Z (нос модели `-Y` Blender → `-Z` glTF/игры), трансформы применены; экспорт `export_format='GLB'`, `export_image_format='WEBP'`, `export_image_quality=88`, `export_tangents=True`, `export_apply=True`, `export_yup=True`, без анимаций/камер/света. Результат: 4,2 МБ вместо 31,6 МБ с PNG; используется `EXT_texture_webp` (Three.js r187 GLTFLoader поддерживает).
- В коде: `applyDutchShipVisual()` скрывает процедурную оболочку, оставляет флаг/вымпел/свечения, переносит их на голландский корпус, добавляет флагшток; для парусов ставит `alphaTest = 0.5`, `castShadow = false`, лёгкую эмиссию по albedo; задаёт `refs.helm`, `refs.deckProfile`, `refs.colliders`, `refs.wheelCenter`. Текстуры парусов в исходнике тёмные (угольные) — это не ошибка освещения.

## 7. Ограничения и известные проблемы

- Blender для официального аддона — **5.3.1** в `~/Documents/blender-5.3.1-linux-x64` (portable, без sudo). Старый 4.5.9 в `~/.local/opt/blender-4.5.9-linux-x64` оставлен, но не используется.
- Официальный аддон «MCP» 1.0.3 требует Blender 5.1+, включённого `Allow Online Access` и свободного порта `localhost:9876` (второй мост на том же порту даёт `[Errno 98] Address already in use`).
- Официальный сервер `blender-mcp` не входит в PyPI-пакет ageless; установлен из `projects.blender.org/lab/blender_mcp` (коммит `2cea8d56…`, v1.0.3, Python 3.11 через uv). В background-режиме (`--command blender_mcp`) отложенные ответы не поддерживаются — только синхронные запросы.
- `execute_blender_code` выполняет Python без песочницы (официальное предупреждение) — тестовые объекты `MCP_Test_*` удаляются после проверки, чужие объекты не трогать без подтверждения.
- В headless-режиме нет GUI-вьюпорта; для скриншотов — `get_screenshot_of_window_as_image` / `get_screenshot_of_area_as_image` (в GUI) или `render_viewport_to_path`.
- Декодер Draco и KTX2 в игре не подключены — не экспортировать со сжатием; WebP поддерживается.
- Внешняя модель корабля не анимирует паруса по степени поднятия (видимость по `sailAmount > 0.035`) и не имеет вращающегося колеса штурвала; ходьба по палубе ограничена главной палубой (`deckProfile`) — ют и бак недоступны.

## 8. Реестр ассетов

| Ассет | Исходник | Экспорт | Статус | Интегрирован в |
|---|---|---|---|---|
| Dutch Ship Medium (Poly Haven, CC0; James Ray Cock, Nicolò Zubbini, Rico Cilliers) | `assets/models/dutch_ship_medium_1k.blend/dutch_ship_medium_1k.blend` (+ `textures/*_1k.png`) | `assets/models/dutch_ship_medium_1k.glb` (4,2 МБ, WebP, 69 162 треуг. + флагшток) | ✅ интегрирован (визуал корабля, fallback — процедурный) | `src/ship/DutchShip.js`, `src/ship/Ship.js`, `src/entities/Player.js`, `src/gameplay/Interactions.js`, `src/core/GameBase.js` |
