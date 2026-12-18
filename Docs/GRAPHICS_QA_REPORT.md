# GRAPHICS_QA_REPORT.md — графическая система AAA-уровня и отчёт о проверке

Дата: 2026-12-18. Стек: Three.js r187, Vite 7, чистый JS (ESM). Все проверки — headless Chrome с программным WebGL (SwiftShader), поэтому время кадра в QA-скриншотах не отражает реальную GPU-производительность (см. §7).

## 1. Архитектура

```
src/graphics/
  GraphicsPresets.js    — пресеты low/medium/high/ultra, список ключей, applyPreset/levelIndex, тонмаппинг
  GraphicsManager.js    — центральный координатор: применяет настройки к тону, теням, текстурам, частицам,
                          воде/отражениям, post-processing, pixel ratio; FPS-мониторинг, адаптивное разрешение,
                          frame limiter, авто-детект, getInfo()
  PostProcessing.js     — EffectComposer-цепочка: RenderPass → [GTAO] → [Bloom] → OutputPass → [SMAA|FXAA] → [Vignette];
                          MSAA через samples=4 у render target композера; пересборка цепочки на лету
  ShadowManager.js      — качество теней единственного солнца (PCFShadowMap + shadow.radius, map 1024/2048/4096)
  AdaptiveResolution.js — динамический масштаб рендера: окна 1 с, down >19 мс ×3 окна (≈3 с), up <17.8 мс ×4 окна (≈4 с),
                          шаг 5%, диапазон 0.65–1.0, кадры >250 мс игнорируются
  TextureManager.js     — анизотропия (1/2/8/16, clamp по GPU) и mipmap-сохраняющая перезагрузка текстур всех PBR-материалов
  QualityDetector.js    — эвристика авто-пресета (WebGL2, GPU-строка WEBGL_debug_renderer_info, max texture size,
                          MSAA samples, ядра, память, DPR; software-рендер → low)
```

Точка интеграции — `src/core/GameBase.js`:
- `init()`: создаёт `GraphicsManager`, заменяет старый композер на `graphics.post.composer`, сохраняет алиасы `composer/renderPass/bloomPass/outputPass`.
- `_applyQuality()` → `graphics.applySettings(this.settings, { resize: true })`.
- `applySettings(save)`: при смене `settings.quality` раскрывает пресет в per-option поля (`applyPreset`), первый вызов/загрузка сохраняют пользовательские опции; сохраняет в `localStorage` (`cursed_seas_settings_v1`).
- `_frame(nowMs)`: `graphics.beforeFrame(nowMs, rawDt)` → FPS-статистика, адаптивное разрешение (при изменении — `renderer.setPixelRatio` + `_onResize`), VSync/лимит FPS; при троттлинге кадр не рендерится.
- `autoDetectGraphics()` / `resetGraphicsSettings()` / `getGraphicsInfo()` — для UI.
- Настройки и санитизация: `GameBase` конструктор принимает `quality ∈ {low,medium,high,ultra}` и проверяет все графические ключи; `defaultSettings()` в `src/gameplay/Save.js` содержит 21 ключ.

UI настроек (двухпанельные «Настройки» → «Графика»): пресет, автоопределение, сброс графики, масштаб разрешения (50–100%), адаптивное разрешение, VSync, лимит FPS, тени, вода, отражения, сглаживание (Off/FXAA/SMAA/MSAA 4×), AO (GTAO), Bloom, виньетка, текстуры, частицы; строка с GPU и рекомендацией; всё применяется без перезапуска.

## 2. Пресеты (фактически применённые значения)

| Параметр | Low | Medium | High (по умолчанию) | Ultra |
|---|---|---|---|---|
| Масштаб разрешения | 0.75 (canvas 960×540 при DPR 1) | 1.0 | 1.0 | 1.0 |
| Адаптивное разрешение | вкл | вкл | вкл | вкл |
| Тени (`PCFShadowMap`) | 1024, radius 1.2, extent 58 | 2048, radius 1.8, extent 66 | 2048, radius 2.6, extent 72 | 4096, radius 3.4, extent 84 |
| Вода (`ocean.setQuality`) | 0: 96×48 сетка, 2 detail-волны, без micro-noise, 2 окт. fbm пены, LOD 34–180, `uWaveDetail 0.35` | 1: 144×76, 3 волны, 3 окт., LOD 46–260, `uWaveDetail 0.7` | 2: 192×102 (26 441 верш.), 4 волны + micro-noise, 4–5 окт., LOD 55–330, `uWaveDetail 1` | 3: 256×132 (45 489 верш.), 5 волн, 2 слоя micro-noise, 5 окт., LOD 66–420, `uWaveDetail 1` |
| Отражения (`ocean`/`sky`) | 1 выборка cubemap, cap 0.46, fresnel×0.52, cube 128, env 12 с | 2 выборки, cube 256, env 9 с | 2 выборки (0.35), cap 0.50, fresnel×0.58, cube 256, env 7 с | 3 выборки, cap 0.58, fresnel×0.64, cube 512, env 5 с |
| Сглаживание | off | FXAA | SMAA | MSAA 4× (samples=4 у RT композера) |
| AO (GTAO) | выкл | выкл | вкл (16 сэмплов, denoise, blend 0.58) | вкл (blend 0.72) |
| Bloom | выкл | вкл (0.24/0.55/0.85) | вкл (0.34/0.62/0.82) | вкл (0.42/0.66/0.80) |
| Виньетка | выкл | вкл (0.24) | вкл (0.32) | вкл (0.32) |
| Текстуры (анизотропия) | ×1 | ×2 | ×8 | ×16 (clamp по GPU) |
| Частицы (`Effects.setQuality`) | ×0.35 | ×0.65 | ×1.0 | ×1.35 |
| Тонмаппинг | ACES | ACES | ACES | ACES |
| Цепочка проходов | Render → Output | Render → Bloom → Output → FXAA → Vignette | Render → GTAO → Bloom → Output → SMAA → Vignette | Render → GTAO → Bloom → Output → Vignette (MSAA в RT) |

> Тонмаппинг: во всех пресетах оставлен **ACES Filmic** (`OutputPass`, `ACESFilmicToneMapping`); вариант `AgX` поддерживается кодом (`PRESET_TONE_MAPPING`), но на Ultra в headless-QA давал заметно более «вымытую» картинку и был отключён для консистентности.

## 3. Сравнительные скриншоты

Сценарии идентичны для всех пресетов (адаптивное разрешение на время съёмки отключено, чтобы масштаб был детерминированным). Снимались `tools/graphics-qa.mjs`:

| Сцена | Low | Medium | High | Ultra |
|---|---|---|---|---|
| Меню (орбита у пирса) | `/tmp/opencode/quality-low-menu.png` | `quality-medium-menu.png` | `quality-high-menu.png` | `quality-ultra-menu.png` |
| Море, штурвал, полные паруса, полдень | `/tmp/opencode/quality-low-helm.png` | `quality-medium-helm.png` | `quality-high-helm.png` | `quality-ultra-helm.png` |

Наблюдения по скриншотам:
- **Low**: мягче картинка (0.75 scale без AA), нет bloom/виньетки/GTAO; вода заметно спокойнее (2 detail-волны, без микро-шума, меньше пены), отражения упрощены (1 выборка, cube 128), тени 1024 с меньшим радиусом. Время кадра в SwiftShader ~330–370 мс.
- **Medium**: полное разрешение + FXAA, лёгкий bloom и виньетка; вода детальнее (3 волны, 3 окт. fbm), 2 выборки отражений, тени 2048. GTAO ещё выключен.
- **High**: SMAA, GTAO (контактные затемнения на палубе/парусах/корпусе), 4 detail-волны + micro-noise, 4–5 окт. пены, 2048 тени с radius 2.6, cube 256; вода с богатой рябью и белыми гребнями.
- **Ultra**: MSAA 4× (чистые тонкие снасти/ванты), GTAO 16 сэмплов с усиленным blend, 4096 тени, 5 detail-волн + двухслойный micro-noise, 5 окт. fbm и увеличенный LOD (66–420 м), 3 выборки cubemap + cube 512, плотность частиц ×1.35.
- Артефактов (NaN/чёрные кадры/битые проходы/утечки) не обнаружено; `errors: (none)` в QA-скрипте.

## 4. Адаптивное качество и производительность

- **Бюджет кадра**: 16.67 мс (60 FPS). `AdaptiveResolution` копит кадры в 1-секундные окна; если среднее > 19 мс три окна подряд (≈3 с) — масштаб рендера уменьшается на 5%; если < 17.8 мс четыре окна подряд (≈4 с) — увеличивается на 5%. Мёртвая зона 17.8–19 мс и счётчики удерживания дают гистерезис и исключают «дрожание» качества; один шаг — не более 5% за 3–4 с (никаких резких сбросов). Диапазон 0.65–1.0, перемножается с ручным `resolutionScale` (0.5–1.0) и DPR (cap: low 1.0, medium 1.25, high/ultra 2.0). Кадры длиннее 250 мс (переключение вкладки, headless-рендер) игнорируются.
- **Frame limiter / VSync**: при `vsync=true` рендер синхронизируется с rAF; при `vsync=false` и `frameLimit ∈ {30,60,120}` кадры троттлятся по реальному времени (при троттлинге адаптивное разрешение не обучается на заниженном FPS).
- **LOD/оптимизация**: сетка океана 6 499 → 45 489 вершин по качеству; LOD-затухание деталей воды; `TextureManager` не создаёт копий текстур; `GraphicsManager.beforeFrame` не аллоцирует объекты; пересборка проходов/сетки/env-карты происходит только при изменении соответствующей настройки.
- **Бандл**: JS ~1.09 МБ (gzip ~328 КБ) + отдельный чанк `GLTFLoader` 46 КБ + GLB корабля 4.2 МБ (WebP); CSS 115.5 КБ (gzip 35.9 КБ).
- **Headless-замеры** (SwiftShader, 1280×720, не репрезентативны для реальной GPU): меню/штурвал ~0.25–0.45 с/кадр; `tools/graphics-qa.mjs` фиксирует времена в `/tmp/opencode/quality-report.json`. На реальной GPU целевой ориентир — 60 FPS; при просадке подключается адаптивное разрешение (ступенчато до 0.65).

## 5. Детектор железа и автонастройка

`QualityDetector.detect(renderer)`:
- Проверяет WebGL2, `WEBGL_debug_renderer_info` (GPU/vendor), `MAX_TEXTURE_SIZE`, `MAX_SAMPLES`, `getMaxAnisotropy`, `hardwareConcurrency`, `deviceMemory`, `devicePixelRatio`.
- Балльная эвристика: software-рендер (SwiftShader/llvmpipe/basic render) → безусловно `low`; дискретные GPU (RTX/RX 4-цифры/Apple M/Arc) + фичи → `high`/`ultra`; встроенные (Iris/Intel HD/UHD/Vega) → `medium`/`low`; DPR ≥ 2.5 снижает балл, малые DPR/большие ядра/память повышают.
- Кнопка «Определить автоматически» применяет рекомендованный пресет, сохраняет его и показывает GPU + рекомендацию; в headless-QA определено: `ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)`, `software: true`, `score: -100`, `recommended: "low"`.

## 6. Текстурное качество и PBR

- `TextureManager` обходит все материалы сцены (процедурные canvas-текстуры, GLB/WebP-текстуры корабля, скай-карты) и выставляет `anisotropy` по уровню (1/2/8/16, ограничение `renderer.capabilities.getMaxAnisotropy()`), сохраняя mipmap-фильтры; при смене качества текстуры помечаются `needsUpdate`.
- `sRGB`/`NoColorSpace` для карт уже задаются при создании/загрузке (GLTFLoader r187 корректно назначает colorSpace для baseColor/emissive vs normal/roughness/metal); `renderer.outputColorSpace = SRGBColorSpace`, `OutputPass` выполняет тонмаппинг и перевод в sRGB.
- **KTX2**: в проекте не используется — все текстуры (включая GLB корабля) поставляются в WebP/PNG; `KTX2Loader`/Basis-транскодер не бандлятся, чтобы не увеличивать бандл без реальных KTX2-ассетов. При появлении KTX2-ассетов достаточно добавить `KTX2Loader` в загрузчик.

## 7. Проверки

| Проверка | Результат |
|---|---|
| `npm run build` | ✅ OK (~1.4 с; бандл см. §4) |
| `npm run test:e2e` (dev 5173) | ✅ **5/5** (`smoke.spec.js` 3 + `graphics.spec.js` 2), 2.7 мин, 0 ошибок консоли/404 |
| `GAME_URL=http://127.0.0.1:4173/ npx playwright test tests/e2e/graphics.spec.js` (preview) | ✅ 2/2 (после фикса определения проходов по ссылкам, а не по минифицированным именам классов) |
| `GAME_URL=http://127.0.0.1:4173/ node tools/test-build.mjs` | ✅ `errors: (none)`, WebGL2, helm |
| `node tools/test-flow2.mjs` (после интеграции) | ✅ без ошибок (клад, доставка, охота, сохранение/продолжение, настройки/сброс, пауза, меню) |
| `node tools/test-sail.mjs` | ✅ без ошибок (штурвал, паруса, скорость, высадка, панели, закат/ночь) |
| `node tools/graphics-qa.mjs` | ✅ 8 скриншотов + `quality-report.json`, `errors: (none)` |
| Ручные/скриптовые проверки корабля | ✅ паруса 0→1 (scale.y 0.06→1.0 у 4 частей), штурвал вращается (`rotation.z≈-2.345` при rudder 1), кабестан: W опускает/поднимает якорь (3.4 с цикл), при `anchorT=1` скорость 0 даже с парусами, `anchorT` сохраняется (`state.ship.anchorT`), HUD-чип «⚓ опущен», вход/выход E, `boardShipAt(0.7, 2.3)` ставит на палубу вне коллайдеров |
| QA-субагент `qa-reviewer` + исправления | ✅ P0/P1 нет; исправлены P2/P3: миграция легаси-настроек на пресет, сброс adaptive при смене пресета/`resetSettings`/авто-детекте, порог подъёма 17.8 мс (восстановление на 60 Гц), аккумуляторный frame limiter (60 на 144 Гц), Bloom на Low (0.2 при ручном включении), GTAO-материал обновляется только при смене AO, `dispose` проходов, синхронизация `PostProcessing._size` при ресайзе, лог ошибок `beforeFrame`, приоритет ближайшего интерактива штурвал/кабестан, паруса не сворачиваются на кабестане (`_capstanSailTarget`), одноразовый `jumpPressed` для запрыгивания из воды, экранирование GPU в тосте, `mergeDefaults` для `ship.x/z` и восстановление `anchorT` после reposition. Повторно: e2e 5/5, preview 2/2, flow2/sail OK, `graphics-qa` OK |

## 8. Известные ограничения

- FPS на реальной GPU не измерялся (в песочнице только SwiftShader); адаптивное разрешение в headless не тренируется, т.к. кадры >250 мс игнорируются намеренно.
- GTAO и MSAA 4× дорогие: на Ultra headless-кадр самый тяжёлый; на слабых GPU авто-детект выберет Low/Medium. При `maxSamples < 4` MSAA автоматически заменяется на SMAA.
- `AgX` не включён ни в одном пресете (см. примечание в §2).
- Кильватер/брызги и пена вокруг корпуса остаются ленточными/частичными (без depth-buffer intersection foam) — см. `Docs/WATER_PHYSICS.md`.
- Корабль: стаксель у бушприта входит в mesh rigging и остаётся видимым при свёрнутых парусах; опущенный якорь скрыт под водой (видна цепь и всплеск).
- Размер основного JS-чанка вырос до ~1.09 МБ (gzip ~328 КБ) из-за шейдеров GTAO/SMAA/FXAA; при необходимости их можно вынести в lazy-чанки.
