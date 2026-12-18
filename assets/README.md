# Ассеты «Проклятых морей»

Сейчас игра использует **процедурную графику**: модели, текстуры и звук генерируются в коде (`src/world/textures.js`, `materials.js`, `Structures.js`, `ShipModel.js`, `EnvironmentProps.js`, `Skeleton.js`, `Weapons.js`, `src/core/Audio.js`). Внешних ассетов в игре пока нет — этот каталог предназначен для ассетов, созданных через Blender MCP.

## Структура

| Каталог | Назначение |
|---|---|
| `assets/blender/` | Исходники Blender (`.blend`) и вспомогательные файлы сцены |
| `assets/models/` | Экспортированные модели для Three.js: `.glb` (glTF 2.0 Binary) |
| `assets/textures/` | Текстуры (PNG/JPG/WebP; PBR: basecolor, normal, roughness/metallic, emissive) |
| `assets/anims/` | Отдельные анимационные клипы (если не встроены в `.glb`) |

## Правила

- Единицы — **метры**, масштаб 1:1; перед экспортом применяй трансформации (Apply All Transforms).
- Origin: у основания объекта (статичные модели) или в точке крепления (оружие, детали корабля).
- Именование — `snake_case` с префиксом категории: `ship_*`, `island_*`, `rock_*`, `tree_*`, `prop_*`, `weapon_*`, `char_*`.
- Экспорт: **glTF 2.0 Binary (`.glb`)**, `+Y Up`, Apply Modifiers, UV и нормали включены. Один объект = один `.glb` (или согласованная группа с префиксом LOD: `*_lod0`, `*_lod1`, `*_lod2`).
- Текстуры — в `assets/textures/`, размеры 512/1024/2048 (степень двойки), без встроенных в `.blend` абсолютных путей.
- Временные и тестовые объекты Blender после проверок удаляются; мусор в `assets/` не хранится.
- Подключение в игру выполняют `world-specialist` / `character-specialist` через `GLTFLoader` (Three.js r187); исходники игры художник не редактирует.

Подробнее — `Docs/ASSET_PIPELINE.md`.
