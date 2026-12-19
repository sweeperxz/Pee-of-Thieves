# Ассеты «Проклятых морей»

Сейчас игра использует **процедурную графику**: модели, текстуры и звук генерируются в коде (`src/world/textures.js`, `materials.js`, `Structures.js`, `ShipModel.js`, `EnvironmentProps.js`, `Skeleton.js`, `Weapons.js`, `src/core/Audio.js`). Внешних ассетов в игре пока нет — этот каталог предназначен для ассетов, созданных через Blender MCP.

## Структура

| Каталог | Назначение |
|---|---|
| `assets/blender/` | Исходники Blender (`.blend`), отчёты и скрипты сборки (`scripts/`) — см. `assets/blender/README.md` |
| `assets/models/` | Экспортированные модели для Three.js: `.glb` (glTF 2.0 Binary); островные пропы — `models/islands/props/` (`README.md` внутри) |
| `assets/textures/` | Текстуры (PNG/JPG/WebP; PBR: basecolor, normal, roughness/metallic, emissive); террейн — `textures/terrain/` (`MANIFEST.json`, `README.md` внутри) |
| `assets/renders/` | Превью-рендеры ассетов и текстур (Cycles / монтажи), не используются в рантайме |
| `assets/anims/` | Отдельные анимационные клипы (если не встроены в `.glb`) |

## Что уже готово (Фазы 1–2 «High-Quality Island Terrain»)

- **Текстуры террейна** (`textures/terrain/`): 9 наборов Poly Haven CC0 2K (`sand`, `wet_sand`, `grass`, `dirt`, `rock`, `moss`, `gravel`, `palm_bark`, `bark`) — исходники JPG в `source/`, рантайм-упаковки в `runtime/` (`<layer>_albedo_rough.webp`: RGB=sRGB albedo, A=roughness; `<layer>_normal_ao.webp`: RGB=normal OpenGL +Y, A=AO), оригинальные процедурные листья (`leaf_*`, `leaf_cluster_*`, атлас 2×2). Формат и provenance — в `textures/terrain/README.md` и `MANIFEST.json`.
- **Библиотека островных пропов** (`models/islands/props/`): 23 GLB (пальмы, широколиственные, хвойные, сухие деревья, папоротники, трава, валуны, скальная плита, коряги, ракушки, камешки), у крупных — узлы `<key>_lod0` / `<key>_lod1`; без встроенных текстур, слоты `mat_*`, UV, COLOR_0; суммарно 33 614 (LOD0) / 6 878 (LOD1) треугольников. Таблица ассетов, привязка текстур к слотам и заметки по интеграции — в `models/islands/props/README.md`; исходник — `blender/island_props.blend`, отчёт — `blender/island_props_report.json`.
- **Террейн 10 островов** (Фаза 2): `models/islands/island_<id>_terrain.glb` (38.6–45.4K треуг., UV0/UV1, COLOR_0, без текстур), `models/islands/scatter/island_<id>_scatter.json` (реальный Geometry Nodes скаттер, ~2 тыс. инстансов всего), `textures/terrain/islands/island_<id>_{splat,normal_ao}.webp` (2048² RGBA; splat lossless, normal+AO Cycles bake), `textures/terrain/islands/height/island_<id>_height.png` (1024² 16-bit), исходники hero-островов в `islands/source/`; hero-сцена `blender/island_terrain_source.blend`; отчёт `blender/island_terrain_report.json` (включая результаты валидации `validate_island_assets.py`); превью `renders/island_*.webp`, `renders/props_library.webp`. Документация — `textures/terrain/islands/README.md`.
- **Стандартные текстуры пропов** (`textures/terrain/runtime/standard/`): 20 WebP 1024² (`*_albedo/normal/rough`, `leaf_*`, `leaf_cluster_*`).
- **Скрипты** (`blender/scripts/`): загрузка/упаковка текстур, стандартные текстуры, генерация листьев, сборка пропов, сборка террейна и скаттера, рендер-превью и валидация — см. `blender/README.md`.

## Правила

- Единицы — **метры**, масштаб 1:1; перед экспортом применяй трансформации (Apply All Transforms).
- Origin: у основания объекта (статичные модели) или в точке крепления (оружие, детали корабля).
- Именование — `snake_case` с префиксом категории: `ship_*`, `island_*`, `rock_*`, `tree_*`, `prop_*`, `weapon_*`, `char_*`.
- Экспорт: **glTF 2.0 Binary (`.glb`)**, `+Y Up`, Apply Modifiers, UV и нормали включены. Один объект = один `.glb` (или согласованная группа с префиксом LOD: `*_lod0`, `*_lod1`, `*_lod2`).
- Текстуры — в `assets/textures/`, размеры 512/1024/2048 (степень двойки), без встроенных в `.blend` абсолютных путей.
- Временные и тестовые объекты Blender после проверок удаляются; мусор в `assets/` не хранится.
- Подключение в игру выполняют `world-specialist` / `character-specialist` через `GLTFLoader` (Three.js r187); исходники игры художник не редактирует.

Подробнее — `Docs/ASSET_PIPELINE.md`.
