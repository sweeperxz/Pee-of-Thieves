# ASSET_PIPELINE.md — пайплайн ассетов и Blender MCP

## 1. Текущее состояние

- Игра использует **процедурные ассеты**: геометрия (`Structures.js`, `ShipModel.js`, `EnvironmentProps.js`, `Skeleton.js`, `Weapons.js`, `SkeletonManager.js`), текстуры (`src/world/textures.js`, `getTextures()`), материалы (`src/world/materials.js`), звук (`src/core/Audio.js`). Внешних моделей/текстур/звуков в игре **нет**.
- `GLTFLoader` в коде пока не подключён; загрузчик ассетов и способ раздачи файлов (Vite `public/` или импорт по URL) — **TODO** (решение принять при первом реальном ассете).
- Каталог `assets/` и структура ниже подготовлены для ассетов из Blender; исходники игры художник не редактирует.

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
| Blender | **4.5.9 LTS** (portable, без sudo): `~/.local/opt/blender-4.5.9-linux-x64`, симлинки `~/.local/opt/blender` и `~/.local/bin/blender` |
| Python системы | 3.14.10 (Blender использует свой встроенный Python) |
| Совместимость | Blender MCP поддерживает Blender 4.2+, 4.5 LTS, 5.0+ (README репозитория) |
| Add-on | `blender_mcp_addon` скопирован в `~/.config/blender/4.5/scripts/addons/blender_mcp_addon`, включён и сохранён в user preferences (`blender -b`, `addon_enable` + `save_userpref`) |
| MCP-сервер | `ageless-blender-mcp` **1.3.0** установлен через `uv tool install` из GitHub-коммита `19bfd0f06bebc23a06a240ac9ae731081abec9f9` (на PyPI только 1.0.0 — устаревшая); бинарник `~/.local/bin/blender-mcp` |
| Транспорт | только локальный TCP-сокет `127.0.0.1:9876` (`MCP_ADAPTER=socket`, `MCP_SOCKET_HOST=127.0.0.1`, `MCP_SOCKET_PORT=9876`) |
| Конфигурация OpenCode | `opencode.jsonc` → `mcp.servers.blender` (local, `protocol: legacy` — сервер использует MCP 2024-11-05) |

### Запуск сервера Blender

- **GUI-сессия (обычная работа):** открыть Blender → панель аддона «Blender MCP» (`Ctrl+Shift+M` или N-панель) → **Start Server** (аддон уже включён).
- **Headless (агенты/CI, без окна):**
  ```bash
  ./scripts/blender-mcp-server.sh     # старт; лог /tmp/opencode/blender-mcp-server.log, pid /tmp/opencode/blender-mcp.pid
  # остановка:
  kill "$(cat /tmp/opencode/blender-mcp.pid)"
  ```
  Скрипт использует `~/.local/bin/blender -b --python ~/.config/blender/4.5/scripts/addons/blender_mcp_addon/server/_launch.py` и ждёт строку `MCP_SOCKET_READY 127.0.0.1:9876`.
- Проверка подключения: `opencode mcp list` (должно быть `✓ blender connected`) или инструмент `blender_get_scene`/`blender_get_objects` в сессии. Без запущенного Blender MCP-сервер стартует, но вызовы инструментов вернут ошибку соединения с сокетом — это штатное поведение.

### Проверка (выполнена при настройке)

1. `blender_get_objects` → `Camera`, `Cube`, `Light`.
2. `blender_create_object` (MESH sphere, `MCP_Test_Sphere`, size 1.2, location [2,0,1]) → создан.
3. `blender_manage_material` create + assign `MCP_Test_Red` (цвет, roughness, metallic), затем `edit` (другой цвет) → применено.
4. `blender_get_object_data` (include summary, materials) → материал `MCP_Test_Red` в слоте 0; `blender_get_materials` → материал присутствует.
5. `blender_modify_object {name:"MCP_Test_Sphere", delete:true}` + `blender_manage_material {action:"delete"}` → сцена снова содержит только `Camera`, `Cube`, `Light`.

> Важно: удаление объекта — это `blender_modify_object` с `delete: true` (а не `action: "delete"`). Тестовые объекты называй с префиксом `MCP_Test_` и удаляй после проверки.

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

## 7. Ограничения и известные проблемы

- На этой машине Blender установлен **portable в `~/.local`** (не через pacman), чтобы не запрашивать `sudo`; при обновлении скачать новый tarball с `download.blender.org` и обновить симлинк `~/.local/opt/blender`.
- Addon `bl_info.version` = 1.2.0 при сервере 1.3.0 — расхождение в самом репозитории; совместимость проверена на практике (29 инструментов, создание/материалы/удаление работают).
- В headless-режиме (`-b`) нет GUI-вьюпорта: `blender_capture_viewport` может быть недоступен; для визуального контроля используйте `blender_render_scene` (рендер в файл) или GUI-сессию.
- Ограничения Blender 5.1 из README (VSE/Compositor/мультиматериалы) к 4.5.9 LTS не относятся.
- Декодер Draco и KTX2 в игре не подключены — не экспортировать со сжатием.
- **TODO:** загрузчик ассетов и папка раздачи (`public/assets/` или импорт по URL) будут добавлены при первом реальном ассете.

## 8. Реестр ассетов

| Ассет | Исходник | Экспорт | Статус | Интегрирован в |
|---|---|---|---|---|
| — | — | — | — | — |
