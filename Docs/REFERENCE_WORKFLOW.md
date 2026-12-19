# REFERENCE_WORKFLOW.md — рабочая организация по видео-референсу

Базовый разбор: `Docs/REFERENCE_ANALYSIS.md` (таймлайн 642 с, палитра, материалы, UI, контракты ассетов). Кадры: `/tmp/opencode/ref-hi/`, листы `/tmp/opencode/ref-sheets/`.

## Волна 1 (параллельно, зоны не пересекаются)

| Агент | Зона записи | Задача | Критерии приёмки |
|---|---|---|---|
| `world-specialist` | `src/world/**` | Палитра/грейд террейна (кремовый песок, сочная зелень, нейтральный камень, мокрый берег, анти-тайлинг); небо и кучевые облака (день/закат/ночь), свет/дымка; океан (бирюза/синий/пена/кильватер) и подводный режим (`world.underwater`, `scene.fog`); расширение `IslandAssets` под новые слоты материалов и хелпер `createPropModel` | `npm run build`; `test-ocean`; `test-island` (GPU) OK; скриншоты день/закат/ночь/под водой; 0 ошибок консоли |
| `blender-3d-artist` | `assets/**` | Новый набор GLB (дома/лавка/фонарь/указатель/бочка/ящики/канат/сундук/пушка/кусты с цветами/высокая трава) + скрипт `build_outpost_props.py`; более плотный скаттер (+`plant_bush_a/b`, `grass_tall_a`) и его перегенерация; отчёт | GLB с LOD, origin в основании, слоты `mat_*`, tri-бюджеты; scatter JSON всех 10 островов обновлён; отчёт `island_outpost_props_report.json`; превью |
| `ui-specialist` | `index.html`, `src/ui/**`, `src/styles/**` | HUD боя (HP-полоса с якорем, тёмные уведомления, таблички врагов/лут-фид); карта-пергамент A–L/5–10; Vanity Chest с 3D-превью; voyage-доска; Ferry of the Damned; оверлеи проклятия и подводного вида | Все старые id/селекторы сохранены; `npm run build`; e2e 5/5; скриншоты новых экранов; 3D-превью корректно освобождает WebGL-ресурсы |

## Волна 2 (после старта/завершения Волны 1)

| Агент | Зона записи | Задача | Критерии приёмки |
|---|---|---|---|
| `gameplay-specialist` | `src/ship/**`, `src/gameplay/**`, `src/Game.js`, `src/core/{InputBindings,Audio,Effects,utils}.js` | Кремовые паруса/тёплое дерево/фонари/пушки на палубе/команда; интерактивные пушки (E → прицел → ЛКМ выстрел → E выход) + снаряд/вспышка/дым/всплеск/звук; ныряние (Shift в воде) и подводный режим; Vanity API `getVanity/setVanity` + сохранение + сундук-интерактив; Ferry-хук / баннер DEFEATED; эффект проклятия `player.curse` | Существующие сценарии `test-sail`, `test-flow2`, `test-combat`, `test-boss`; новые механики проверены скриптом; FPS ≥45 на GTX 1060 high |
| `character-specialist` | `src/entities/**` | Визуал скелетов-пиратов (череп/кости/лохмотья/банданы/свечение глаз, gunner/blunderbuss, боссы) и анимации боя/смерти; viewmodel оружия от первого лица с руками (флинтлок/мушкетон/сабля-швабра) и анимациями; команда на корабле (пираты-матросы, статичные/с лёгкой анимацией) через `src/entities/**` | `npm run build`; `test-combat`, `test-boss`; скриншоты боя/оружия/палубы; без утечек и ошибок |

## Волна 3 (интеграция и QA)

1. `game-architect`: связать новые ассеты с `Structures.js`/`IslandAssets.js` (интеграция форпоста: замена процедурных домиков/лавок, фонари, бочки, сундук `vanity`, пушки на корабле/пристани), хук `world.underwater` → HUD/UI, `player.curse` → оверлей, `DEFEATED`-баннер, API `getVanity/setVanity`.
2. `qa-reviewer`: read-only аудит регрессий/производительности; прогон e2e, регрессий, GPU-замеров.
3. Скриншоты «как в референсе» → `/tmp/opencode/ref-work/final-*.png`; сравнение ключевых сцен (форпост на закате, карта, Vanity, палуба днём, пляж/бой, под водой, Ferry).
4. Обновление документации: `Docs/ARCHITECTURE.md`, `Docs/GAME_DESIGN.md`, `Docs/ASSET_PIPELINE.md`, `Docs/TESTING.md`, `Docs/DECISIONS.md` (ADR-019), `Docs/REFERENCE_IMPLEMENTATION.md`, `AGENTS.md`, `README.md`; `graphify update .`; чистка размеров ассетов и коммит.
