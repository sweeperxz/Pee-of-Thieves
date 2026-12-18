# ARCHITECTURE.md — архитектура «Проклятых морей»

> Источник фактов — исходный код (`src/**`, 32 модуля, ~12 600 строк) и граф Graphify (`graphify-out/graph.json`). Схема обновляется командой `graphify update .`.

## 1. Общая схема

```
index.html ── /src/main.js (boot)
                  │  создаёт new Game(); window.__game = game; await game.init(progress)
                  ▼
              Game (src/Game.js)  ──extends──▶  GameBase (src/core/GameBase.js)
                  │                               │
   flow / экономика / панели / сейв             создаёт и связывает подсистемы, крутит rAF-цикл _frame → _update(dt)
                  │                               │
                  ▼                               ▼
   Story, Contracts, Upgrades, Save       Sky, World(+Ocean,WaterMath), Ship, Player, WeaponSystem,
   (через this.game)                      CombatSystem, SkeletonManager, Effects, AudioEngine, UI, InputBindings
```

- Единственная точка входа — `src/main.js` (`boot()`), которая импортирует шрифты, CSS, создаёт `Game` и вызывает `game.init()`.
- `GameBase` — «движковый» слой (renderer, composer, камера, свет, мир, цикл, состояние, сейв-хуки, колбэки боя/боссов). `Game` — пользовательский слой (меню, пролог, панели, экономика, смерть, финал, `_bindState`).
- Обратных зависимостей от `GameBase` к `Game` нет: `GameBase` вызывает только хуки-колбэки и методы подсистем, а `Game` использует публичные поля/методы `GameBase`. Циклов импортов нет (`graphify cycles` — пусто).

## 2. Модули и зоны ответственности

| Файл | Строк | Роль |
|---|---:|---|
| `src/main.js` | 40 | boot, прогресс загрузки, `window.__game` |
| `src/core/GameBase.js` | 862 | ядро: `init` (WebGLRenderer, сцена, свет, мир, композер), `_frame/_update`, `_applyQuality/applySettings`, `_bindState`, `saveGame`, пул сундуков/ящиков, колбэки `on*`, орбитальная камера меню |
| `src/Game.js` | 446 | `continueGame`, `startNewGame`, `onPrologueDone`, `pauseGame/closePanel`, `onPanelOpened/Closed`, `returnToMenu`, `respawnFromDeath`, `showEndingScreen/dismissEnding`, `acceptContractOffer/abandonContract/completeContract`, `buyUpgrade/repairShip/buySkin/equipSkin`, `get currentObjective/getMenuInfo` |
| `src/core/InputBindings.js` | 177 | `bindInput(game)`: keydown/keyup, мышь/pointer lock, колесо, Escape/пауза, `_ePressed/_eDown`, ресайз |
| `src/core/utils.js` | 156 | `clamp`, `lerp`, `smoothstep`, `damp`, `moveTowardDamp`, `wrapAngle`, `normAngle`, `dirFromBearing`, `yawFromBearing`, шум `hash2`, `fbm2D`, `snoise2D`, `deepClone`, `formatGold` и др. |
| `src/core/Audio.js` | 506 | `AudioEngine`: WebAudio SFX + генеративная музыка (`updateAmbient`, `play(name)`, громкости) |
| `src/core/Effects.js` | 322 | пулы частиц (`smokePool`), брызги, пыль, души, золото, вспышки, плавающий текст (`floatText`), тряска |
| `src/world/islands.js` | 301 | `ISLAND_DEFS`, `BIOME_COLORS`, `createIslands()` (рельеф, пирсы, `hub`, `anchor`, `arena`, `campSpots`, `digSpots`, `heightAt`) |
| `src/world/World.js` | 595 | `World`: heightmap-текстура (`heightTexture`, `heightData`), сборка островов, террейн, `groundInfo`, `heightAt`, `islandForPoint`, `nearestDock`, маяк (`setBeacon`), пул света, маркеры, `update(dt,time,camera,night)` |
| `src/world/Ocean.js` | 355 | `Ocean`: шейдеры `OCEAN_VERT/FRAG` (волны, глубина, пена, отражения), радиальная сетка, `update({...})` |
| `src/world/WaterMath.js` | 68 | `WAVES`, `DETAIL_WAVES`, `waterHeight`, `waterHeightGradient`, `waveDepthFactor` — CPU-синхрон с шейдером |
| `src/world/Sky.js` | 348 | `Sky`: скай-шейдер, солнце/луна/звёзды/облака, `time/day/night/twilight`, `sunLightIntensity/sunLightColor`, cubemap отражений (`cubeTexture`), туман |
| `src/world/Structures.js` | 784 | `Builder` (склейка геометрий по материалам) + генерация построек, пирсов, арен, руин, маяка, вулкана и т.п. |
| `src/world/EnvironmentProps.js` | 470 | пальмы, скалы, кусты, трава, факелы и пр. |
| `src/world/textures.js` | 457 | процедурные canvas-текстуры и `getTextures()` (кеш) |
| `src/world/materials.js` | 84 | `initMaterials(renderer)` — общие материалы сцены |
| `src/ship/Ship.js` | 545 | `Ship`: ветер/паруса/руль/скорость, столкновения, `updateBuoyancy`, `syncTransform`, `updateWake`, `WakeRibbon`, `nearestDock`, `dockedIsland`, `applyUpgrades`, `damage`; загрузка Dutch-визуала (`ready`) |
| `src/ship/ShipModel.js` | 834 | процедурная модель корабля (`buildShipModel(mats)`) — fallback и источник динамических деталей (флаг, вымпел, фонари, колёсный штурвал) |
| `src/ship/DutchShip.js` | 124 | загрузка внешней модели корабля (`dutch_ship_medium_1k.glb`, GLTFLoader, WebP) и адаптация: скрытие процедурной оболочки, перенос флага/вымпела/фонарей, флагшток, паруса (`dutchSails`), `refs.helm`, `refs.deckProfile`, `refs.colliders` |
| `src/entities/Player.js` | 586 | `Player`: режимы `foot | ship | helm`, `placeOnLand/placeAtIsland/placeAtDockEnd/boardShip/disembark/enterHelm/exitHelm`, `updateFoot/updateShipWalk/updateHelm`, `takeDamage/die/reviveAt/drinkRum`, `getWeaponSwayState`; раскладка штурвала из `ship.model.helm` |
| `src/entities/Weapons.js` | 494 | `WEAPONS` (каталог + скины), `WeaponSystem` (viewmodel, `setWeapon`, `equipSkin`, `applyAllSkins`, `trigger`, `update`, `doMeleeHit`, `getHudState`) |
| `src/entities/Skeleton.js` | 1101 | `Skeleton` (модель, анимации, ИИ, атаки, урон), `Projectile`, конфиги боссов |
| `src/entities/SkeletonManager.js` | 163 | `SkeletonManager`: лагеря и боссы по островам, `spawn`, `removeQuiet`, `update`, `onStageChanged`, `onBossKilled`, `finalDelay` |
| `src/gameplay/Story.js` | 240 | `STAGES`, `LORD_KEYS`, `STAGE_TITLES`, `PROLOGUE`, `BILL_DIALOGUE`, класс `Story` (стадии, ключи, цель, могила) |
| `src/gameplay/Contracts.js` | 266 | `Contracts`: офферы (до 3), активные (до 3), `accept`, `abandon`, `targetPos`, `progressText`, `entries`, `tracked`, `onSkeletonKill/onDig/onCargoPicked/onCargoDelivered`, `pickupDeliveryAt/deliverAt` |
| `src/gameplay/Interactions.js` | 270 | `updateInteractions(game, dt)`: контекстные `E`-действия (штурвал, дух, доска, верфь, оружейная, посадка/высадка, клад, могила, ящик) + удержание `E`; радиус штурвала из `ship.model.wheelCenter` |
| `src/gameplay/Combat.js` | 120 | `CombatSystem`: `rayShot`, `melee`, `spawnProjectile`, `update`; массив `enemies` |
| `src/gameplay/Upgrades.js` | 44 | `UPGRADES`, `UPGRADE_BY_ID`, `upgradeCost`, `repairCost` |
| `src/gameplay/Save.js` | 124 | `SAVE_KEY`, `SETTINGS_KEY`, `defaultState`, `defaultSettings`, `loadState/saveState/clearSave/hasSave`, `loadSettings/saveSettings` |
| `src/ui/UI.js` | 1557 | `UI`: экраны, панели, HUD-рендер, компас (canvas), маркеры, тосты, баннеры, диалоги, пролог, финал |
| `src/ui/HudBridge.js` | 167 | `updateGameHud(game, dt)` — покадровая синхронизация HUD/маркеров/компаса/маяка |
| `src/styles/*.css` | — | `base.css`, `hud.css`, `panels.css` |

## 3. Порядок кадра (`GameBase._update(dt)`)

1. Проверка заморозки: `panelOpen || screen in {dead, ending, loading}` → `return` (симуляция стоит; рендер продолжается).
2. `elapsed += dt`; расчёт ветра/шторма/`seaState` (детерминированно от `elapsed`) → `this.wind`.
3. Орбитальная камера вокруг корабля в меню/прологе (`orbit`).
4. Таймеры смерти (`_deathPending → _showDeadScreen`) и финала (`_endingTimer → showEndingScreen`).
5. Ввод: `W/S` паруса и `A/D` руль на штурвале; `input = {fwd, right, sprint}` только в активном геймплее.
6. Небо и свет: `sky.update(dt, camera, focus, wind)`, синхронизация `sunLight`, `hemiLight`, `ambientLight`, `toneMappingExposure`.
7. `ship.update(dt, env)` → `ocean.update({...})` → `world.update(dt, t, cam, night)` → `audio.updateAmbient(...)`.
8. Если `orbit` — выход (мир живёт, игрок/бой не обновляются).
9. `playTime`, `distanceSailed`; `player.update(dt, input)`; `updateInteractions(game, dt)` (только в активном геймплее); `combat.update`; `skeletonManager.update`; `_pruneEnemies()`.
10. `weaponSystem.update(dt, sway)` и `setHidden(...)`.
11. `effects.update`; видимость ящика; `_updateHubCrates`; `_updateChests`; автосейв каждые 20 с; `updateGameHud(this, dt)`; сброс `_ePressed`.
12. Рендер: `composer.render()` (RenderPass → UnrealBloomPass → OutputPass).

## 4. Публичные контракты (используются другими модулями и тестами)

### GameBase / Game
- Поля: `renderer`, `scene`, `camera`, `composer`, `mats`, `sky`, `world`, `ocean`, `ship`, `player`, `weaponSystem`, `combat`, `skeletonManager`, `effects`, `audio`, `ui`, `state`, `story`, `contracts`, `settings`, `wind`, `elapsed`, `keys`, `_eDown`, `_ePressed`, `_hint`, `_carrying`, `activeBoss`, `_panelPaused`, `_saveEnabled`.
- Методы: `init(onProgress)`, `applySettings(save)`, `resetSettings()`, `saveGame(force)`, `lockPointer/unlockPointer`, `spawnProjectileInternal(opts)`, `camShake(v)`, `setCarrying(v)`, `spawnDugChest(x,gy,z)`, `_clearCombat()`, `getMenuInfo()`, `startNewGame()`, `onPrologueDone(skip)`, `continueGame()`, `pauseGame()`, `closePanel()`, `returnToMenu()`, `respawnFromDeath()`, `showEndingScreen()`, `dismissEnding()`, `acceptContractOffer(id)`, `abandonContract(id)`, `completeContract(c, reward)`, `buyUpgrade(id)`, `repairShip()`, `buySkin(weaponId, skinId)`, `equipSkin(weaponId, skinId)`.
- Хуки: `onPlayerDamaged(dmg, kind)`, `onPlayerDied(fromPos)`, `onSkeletonKilled(skel, opts)`, `onBossSpawned(b, isl)`, `onBossDespawned(b, isl)`, `onStoryStageChanged(stage, info)`, `onWeaponFired(w, info)`, `onMeleeSwing(res)`.

### Ship
- Конструктор: `new Ship(scene, world, mats, renderer)`; `ship.ready` — Promise загрузки GLB (`GameBase.init` делает `await this.ship.ready`; при ошибке — `console.warn` и процедурная модель).
- Поля: `object`, `x/z/yaw/speed/yawRate`, `steerInput`, `rudderAngle`, `sailTarget/sailAmount/sailEff/windFill`, `pitch/roll/heave`, `grounded`, `upgrades`, `hp/maxHp`, `model` (`refs`).
- `model` (`refs`): `root`, `sails`, `furled`, `flags`, `lanternGlows`, `wheel`, `wheelCenter`, `upgradeVisuals`, `colliders`, `uTime`; расширения Dutch-визуала — `helm` (`{ deckY, camY, camZ, standY, standZ, wheelX, wheelZ, boardLz, exitLz }`), `deckProfile` (`{ minZ, maxZ, deckY, halfWidth(z) }`), `dutchSails`, `dutchRoot`, `dutchVisual`. Их читают `Ship.deckInfo/syncTransform`, `Player.boardShip/exitHelm/updateHelm/updateShipWalk`, `Interactions` (радиус штурвала).
- Методы: `setPosition(x,z,yaw)`, `applyUpgrades(up, keepRatio)`, `damage(amount)`, `repairFull()`, `seabedAt(x,z)`, `waterYAt(x,z)`, `deckInfo(lx,lz)`, `localToWorldXZ`, `worldToLocalXZ`, `update(dt, env)`, `nearestDock(maxDist)`, `dockedIsland()`; геттеры `forwardX/forwardZ/forwardBearing/speedKnots`.

### Player
- Поля: `mode`, `alive`, `hp/maxHp`, `rum/maxRum`, `pos`, `eyePos`, `forwardDir`, `yaw/pitch`, `invuln`, `onGround`, `currentIsland`, `lx/ly/lz`.
- Методы: `placeOnLand(x,z,yaw)`, `placeAtIsland(isl, which)`, `placeAtDockEnd(isl, yaw)`, `boardShip()`, `disembark(isl)`, `enterHelm()`, `exitHelm()`, `takeDamage(amount, fromPos, kind)`, `die(fromPos)`, `reviveAt(isl)`, `drinkRum()`, `addRecoil`, `applyLook(dx,dy,sensMul)`, `update(dt, input)`.

### World / Ocean / Sky
- `World`: `islands`, `islandById`, `interactables`, `obstacles`, `heightTexture`, `heightData`, `groundInfo(x,z)`, `heightAt(x,z)` (см. также `isl.heightAt`), `islandForPoint(x,z,margin)`, `nearestDock(x,z)`, `getIslandById(id)`, `getStartIsland()`, `setBeacon(pos,color,visible)`, `update(dt,time,camera,night)`.
- Остров (`isl`): `id`, `cx/cz/R`, `outpost`, `out/right`, `shorePoint`, `dockAngle`, `dockEnd`, `anchor{x,z,yaw}`, `plaza`, `hub{board,armory,shipwright,ghost,spawn,crate,delivery}`, `spawnPoint`, `campSpots`, `digSpots`, `arena{x,y,z,r}`, `arenaGroup`, `boss`, `heightAt(wx,wz)`.
- `Ocean`: `mesh`, `material`, `uniforms`, `update({time,camera,windAngle,seaState,windStrength,storm,sky,lightDir,lightColor,ambientColor,lightIntensity})`.
- `Sky`: `time`, `dayLength`, `day/night/twilight`, `sunLightIntensity`, `sunLightColor`, `lightDir`, `horizon`, `zenith`, `cubeTexture`, `update(dt, camera, targetPos, wind)`, `updateEnvironment(force)`.

### UI
- Поля: `currentScreen` (`loading|menu|prologue|game|dead|ending`), `currentPanel` (`null|board|journal|shipwright|armory|map|pause|settings|controls|about|confirm`), `panelData`, `dialogueOpen`, `prologueOpen`, `armoryTab`.
- Методы: `setScreen(name)`, `showMenu()`, `hideLoading()`, `startPrologue()`, `advancePrologue()`, `hidePrologue()`, `showDead(info)`, `hideDead()`, `showEnding(stats)`, `hideEnding()`, `fadeThrough(cb)`, `openPanel(name, data)`, `closePanel()`, `renderPanel()`, `startDialogue(lines, opts)`, `advanceDialogue()`, `hideDialogue()`, `toast(title, text, opts)`, `banner(title, subtitle, opts)`, `hideBanner()`, `setHint(hint)`, `hideHint()`, `updateMarkers(camera, list)`, `clearMarkers()`, `updateHUD(dt, d)`, `drawCompass(heading, windFrom, markers)`, `drawMap()`.

### Contracts / Story / Save
- `contracts.offers`, `contracts.active`, `contracts.completed`; `ensureOffers(boardIsl)`, `accept(id)`, `abandon(id)`, `targetPos(c)`, `progressText(c)`, `entries()`, `tracked(playerPos)`, `onSkeletonKill(islandId, skel)`, `onDig(islandId, digIndex)`, `onCargoPicked(islandId)`, `onCargoDelivered(islandId)`, `pickupDeliveryAt(islandId)`, `deliverAt(islandId)`.
- `story.stage`, `setStage(st)`, `keysCount()`, `nextLord(playerPos)`, `tombPosition()`, `objective(playerPos)`, `billLines()`, `onBillTalkFinished(first)`, `onBossDefeated(bossId, islandId)`, `openTomb()`, `isBossDefeated(id)`.
- `loadState()`, `saveState(state)`, `clearSave()`, `hasSave()`, `loadSettings()`, `saveSettings(settings)`.

### Тестовые хуки
- `window.__game` — экземпляр `Game`. В тестах активно используются `g._update(0.05)`, `g.settings.quality='low'; g.applySettings(false)`, `g.player.placeOnLand(...)`, `g.player.boardShip/enterHelm()`, `g.ship.setPosition(...)`, `g.skeletonManager.spawn({...})`, `g.contracts.c.active.push(...)`, `g._eDown=true`, `g.ui.*`.

## 5. Координаты, время и математика

- Мир: Y вверх, север = −Z, восток = +X; `bearing = atan2(x, -z)`; `yaw = -bearing`; локальный «вперёд» = −Z.
- Ветер: `windFromBearing` (откуда дует), `windAngle = windFromBearing + π`, `dirX = sin(windAngle)`, `dirZ = -cos(windAngle)` (куда дует).
- `Sky.time`: 0 — полночь, 0.25 — рассвет, 0.5 — полдень, 0.75 — закат; `dayLength = 600` с.
- Цикл суток и ветер детерминированы от `elapsed`, поэтому тесты могут воспроизводить состояние, задавая `g.sky.time` и прокручивая `g._update(0.05)`.

## 6. Рендер и производительность

- `THREE.WebGLRenderer` (antialias, high-performance, `stencil: false`), `outputColorSpace = SRGBColorSpace`, `toneMapping = ACESFilmicToneMapping`, тени `PCFShadowMap`, `DirectionalLight` с картой 2048 и ортокамерой ±72.
- `EffectComposer`: `RenderPass` + `UnrealBloomPass(resolution, 0.35, 0.62, 0.82)` + `OutputPass`. Качество (`_applyQuality`) меняет pixel ratio, тени, bloom, сегменты сетки океана и пр.
- Крупные потребители: `UI.js` (1557 строк, DOM-рендер панелей), `Skeleton.js` (процедурные меши и анимации), `ShipModel.js`/`Structures.js` (Builder), океан (шейдер с heightmap).
- «Узкие» места, известные из кода: `Ocean.js` фрагментный шейдер (fbm/пена/отражения), теневой проход 2048, bloom, процедурные текстуры при старте. При optimизациях проверять `quality: low` и счётчики `renderer.info`.
- **TODO:** формальных замеров FPS на целевом железе нет (в headless SwiftShader ~0.5–1.5 с/кадр); бюджет draw calls не измерялся.

## 7. Сохранение и состояние

- `state` создаётся `defaultState()` и привязывается `_bindState(state)` (создаёт `Story`, `Contracts`, применяет улучшения/скины, размещает корабль/игрока; после `boardShip()` в `Game.continueGame()` восстанавливаются `player.hp`/`rum`).
- `saveGame(force)` синхронизирует корабль/игрока/сюжет в `state`, пишет в `localStorage` (`SAVE_KEY`), обновляет `savedAt`.
- Смерть/возрождение и финал не удаляют прогресс; «Новая игра» при существующем сейве требует подтверждения (`confirm`).

## 8. Расширение архитектуры

- Новая механика: определить слой и владельца (см. `Docs/AGENT_WORKFLOW.md`), при необходимости добавить колбэк в `GameBase` (архитектор) и поле в `state` + `defaultState` (gameplay) с сохранением обратной совместимости `version: 1`.
- Новый UI: разметка/стили — `ui-specialist` (`index.html`, `src/ui/**`, `src/styles/**`), данные — через `HudBridge`/`UI.openPanel(name, data)`.
- Новый остров/босс: `ISLAND_DEFS` (`world-specialist`) + `Skeleton` конфиг (`character-specialist`) + при необходимости `Story.LORD_KEYS` (`gameplay-specialist`); контракт согласует архитектор.
- Внешние ассеты: см. `Docs/ASSET_PIPELINE.md` — подключён корабль Dutch Ship Medium (`assets/models/dutch_ship_medium_1k.glb`, `src/ship/DutchShip.js`), остальное процедурное; исходники `.blend` хранятся локально в `assets/models/dutch_ship_medium_1k.blend/` (в `.gitignore`).

## 9. Диаграмма зависимостей (верхний уровень)

```
main.js ─▶ Game.js ─▶ GameBase.js
                         ├─▶ world/materials.js ─▶ world/textures.js
                         ├─▶ world/Sky.js
                         ├─▶ world/World.js ─▶ world/islands.js, world/Ocean.js (─▶ WaterMath.js), Structures.js, EnvironmentProps.js
                         ├─▶ ship/Ship.js (─▶ ShipModel.js, WaterMath.js)
                         ├─▶ entities/Player.js, entities/Weapons.js, entities/SkeletonManager.js (─▶ Skeleton.js)
                         ├─▶ core/Audio.js, core/Effects.js, core/utils.js
                         ├─▶ gameplay/Combat.js
                         ├─▶ gameplay/Interactions.js ─▶ (Story, Contracts, Upgrades через game)
                         ├─▶ gameplay/Story.js, gameplay/Contracts.js, gameplay/Save.js
                         ├─▶ ui/UI.js, ui/HudBridge.js
                         └─▶ core/InputBindings.js
Game.js ─▶ gameplay/Upgrades.js, Story.js, Save.js; entities/Weapons.js (WEAPONS)
```

> Точные рёбра и вызовы: `graphify query "<вопрос>"`, `graphify path "A" "B"`, `graphify callers <имя>`, `graphify affected <модуль>`, `graphify god-nodes`. Граф — в `graphify-out/` (генерируется заново, в git не коммитится).
