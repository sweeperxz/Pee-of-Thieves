import * as THREE from 'three';

import { GraphicsManager } from '../graphics/GraphicsManager.js';
import { applyPreset, GRAPHICS_KEYS, QUALITY_NAMES_RU } from '../graphics/GraphicsPresets.js';
import { initMaterials } from '../world/materials.js';
import { Sky } from '../world/Sky.js';
import { World } from '../world/World.js';
import { Ship } from '../ship/Ship.js';
import { Effects } from './Effects.js';
import { AudioEngine } from './Audio.js';
import { Player } from '../entities/Player.js';
import { WeaponSystem, WEAPONS } from '../entities/Weapons.js';
import { SkeletonManager } from '../entities/SkeletonManager.js';
import { Projectile } from '../entities/Skeleton.js';
import { attachShipCrew } from '../entities/Crew.js';
import { CombatSystem } from '../gameplay/Combat.js';
import { Story, STAGE_TITLES, LORD_KEYS } from '../gameplay/Story.js';
import { Contracts } from '../gameplay/Contracts.js';
import {
  defaultState, loadState, saveState as writeSaveState, loadSettings, saveSettings, defaultSettings,
} from '../gameplay/Save.js';
import { clamp, damp, wrapAngle, TAU } from './utils.js';
import { UI } from '../ui/UI.js';
import { bindInput } from './InputBindings.js';
import { updateInteractions } from '../gameplay/Interactions.js';
import { updateGameHud } from '../ui/HudBridge.js';

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));

// ---------------------------------------------------------------------------
// GameBase — engine shell: renderer, world, frame loop, state binding,
// saving and low-level gameplay callbacks. Game.js (subclass) handles flow,
// menus, panels, economy and progression.
// ---------------------------------------------------------------------------
export class GameBase {
  constructor() {
    this.canvas = document.getElementById('game-canvas');
    this.settings = loadSettings();
    // sanitise settings
    this.settings.master = clamp(parseFloat(this.settings.master ?? 0.85), 0, 1);
    this.settings.music = clamp(parseFloat(this.settings.music ?? 0.55), 0, 1);
    this.settings.sfx = clamp(parseFloat(this.settings.sfx ?? 0.9), 0, 1);
    this.settings.sensitivity = clamp(parseFloat(this.settings.sensitivity ?? 1), 0.2, 3);
    this.settings.fov = clamp(parseFloat(this.settings.fov ?? 74), 55, 105);
    this.settings.inversion = !!this.settings.inversion;
    this.settings.muteMusic = !!this.settings.muteMusic;
    // Sanitise graphics settings (all four presets + per-option overrides).
    if (!['low', 'medium', 'high', 'ultra'].includes(this.settings.quality)) this.settings.quality = 'high';
    const gs = this.settings;
    gs.resolutionScale = clamp(parseFloat(gs.resolutionScale ?? 1) || 1, 0.5, 1.0);
    gs.adaptiveResolution = gs.adaptiveResolution !== false;
    for (const k of ['shadowQuality', 'waterQuality', 'reflectionQuality', 'textureQuality', 'particleQuality']) {
      if (!['low', 'medium', 'high', 'ultra'].includes(gs[k])) gs[k] = 'high';
    }
    if (!['off', 'fxaa', 'smaa', 'msaa'].includes(gs.antiAliasing)) gs.antiAliasing = 'smaa';
    gs.ambientOcclusion = gs.ambientOcclusion !== false;
    gs.bloom = gs.bloom !== false;
    gs.vignette = gs.vignette !== false;
    gs.vsync = gs.vsync !== false;
    const fl = parseInt(gs.frameLimit, 10);
    gs.frameLimit = [0, 30, 60, 120].includes(fl) ? fl : 0;

    this.state = null;
    this.story = null;
    this.contracts = null;

    this._saveEnabled = false;
    this._saveAccum = 0;
    this._panelPaused = false;
    this._prologueActive = false;

    this.keys = new Set();
    this._eDown = false;
    this._ePressed = false;
    this._hint = null;
    this._holdT = 0;
    this._holdKey = null;
    this._digFxT = 0;

    this._deathPending = false;
    this._deathTimer = 0;
    this._endingTimer = 0;
    this._lockLostAt = 0;

    this._carrying = false;
    this._carryCrate = null;
    this._chests = [];
    this.activeBoss = null;
    this._discoveryDirty = false;

    this._raf = 0;
    this._lastTime = 0;
    this.elapsed = 0;
    this._errLogged = false;
    this._fovCur = this.settings.fov;
    this._wheelAt = 0;

    this._v1 = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._v3 = new THREE.Vector3();
    this._v4 = new THREE.Vector3();

    this.wind = {
      time: 0, windFromBearing: 0.9, windAngle: 0.9 + Math.PI, windStrength: 1,
      storm: 0, seaState: 1, dirX: 0.7, dirZ: 0.7,
    };
  }

  // =========================================================================
  // Boot
  // =========================================================================
  async init(onProgress) {
    const step = async (pct, text) => {
      try { onProgress?.(pct, text); } catch (e) { /* ignore */ }
      await nextFrame();
    };

    await step(4, 'Пробуждаем древние чернила…');
    const renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer = renderer;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.setSize(window.innerWidth, window.innerHeight, false);

    const scene = new THREE.Scene();
    this.scene = scene;
    this.camera = new THREE.PerspectiveCamera(this.settings.fov, window.innerWidth / Math.max(1, window.innerHeight), 0.12, 12000);
    this.camera.rotation.order = 'YXZ';
    scene.add(this.camera);

    // ---- Lights ----
    this.hemiLight = new THREE.HemisphereLight(0xbcd8ff, 0x3a2c1e, 0.65);
    scene.add(this.hemiLight);
    this.ambientLight = new THREE.AmbientLight(0x4b6a86, 0.22);
    scene.add(this.ambientLight);

    const sun = new THREE.DirectionalLight(0xfff0d8, 3.0);
    sun.name = 'SunLight';
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -72; sc.right = 72; sc.top = 72; sc.bottom = -72; sc.near = 1; sc.far = 430;
    sc.updateProjectionMatrix();
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.05;
    scene.add(sun);
    scene.add(sun.target);
    this.sunLight = sun;

    // ---- Materials & sky ----
    await step(9, 'Смешиваем смолу, соль и лунный свет…');
    this.mats = initMaterials(renderer);
    this.sky = new Sky(scene, renderer);
    this.sky.update(0.0001, this.camera, new THREE.Vector3(), { dirX: 0.7, dirZ: 0.7, strength: 1 });

    // ---- World ----
    await step(16, 'Поднимаем острова из пучины…');
    this.world = new World(scene, renderer, this.mats);
    this.ocean = this.world.ocean;
    this._buildHubCrates();
    await step(34, 'Наполняем моря солью и ветром…');
    await nextFrame();
    await step(44, 'Поднимаем флаг «Морской Швабры»…');

    // ---- Ship ----
    this.ship = new Ship(scene, this.world, this.mats, renderer);
    await this.ship.ready;

    // ---- Effects, audio, player, weapons, combat, skeletons ----
    await step(52, 'Свиваем такелаж «Морской Швабры»…');
    this.effects = new Effects(scene, this.camera);
    this.audio = new AudioEngine();
    this.audio.setMasterVolume(this.settings.master);
    this.audio.setMusicVolume(this.settings.muteMusic ? 0 : this.settings.music);
    this.audio.sfxVolume = this.settings.sfx;
    this.player = new Player(this);
    this.weaponSystem = new WeaponSystem(this, this.camera);
    this.combat = new CombatSystem(this);
    this.skeletonManager = new SkeletonManager(this);
    this.crew = attachShipCrew(this.ship, this, this.mats);
    this._buildCarryCrate();

    await step(66, 'Будим боцмана Билла…');
    await nextFrame();

    // ---- UI ----
    this.ui = new UI(this);
    this._bindState(defaultState());
    const startIsl = this.world.getStartIsland();
    this.player.placeAtIsland(startIsl, 'spawn');

    // ---- Graphics quality system & post-processing ----
    await step(80, 'Наливаем чернила в компас…');
    this.graphics = new GraphicsManager(this);
    this.graphics.init({
      renderer, scene, camera: this.camera, sunLight: this.sunLight, sky: this.sky,
      ocean: this.ocean, effects: this.effects,
      onResolutionChange: () => this._onResize(),
    });
    this.composer = this.graphics.composer;
    this.renderPass = this.graphics.post.renderPass;
    this.bloomPass = this.graphics.post.bloomPass;
    this.outputPass = this.graphics.post.outputPass;
    this._applyQuality();
    this.applySettings(false);
    if (import.meta.env.DEV) {
      import('../world/OceanDebug.js').then((m) => m.attachOceanDebug(this)).catch(() => {});
    }

    // Blender island terrain/props load asynchronously; stay on the loading screen briefly so
    // the menu opens with final terrain. On timeout/failure the procedural fallback stays.
    if (this.world?.assetsReady) {
      let assetTimer = 0;
      await Promise.race([
        this.world.assetsReady,
        new Promise((res) => { assetTimer = setTimeout(res, 15000); }),
      ]);
      clearTimeout(assetTimer);
      const aniso = this.graphics?.textures?.anisotropy;
      if (aniso) this.world.setIslandTextureAnisotropy?.(aniso);
      this.graphics?.refreshTextures?.();
    }

    await step(92, 'Сверяем карты и поднимаем флаг…');
    this.sky.updateEnvironment(true);
    bindInput(this);
    window.addEventListener('resize', () => this._onResize());

    await step(99, 'Отдаём швартовы…');
    this.ui.hideLoading();
    this.ui.showMenu();

    this._lastTime = performance.now() * 0.001;
    this._raf = requestAnimationFrame((t) => this._frame(t));
  }

  // =========================================================================
  // Resize / quality / settings
  // =========================================================================
  _onResize() {
    if (!this.renderer) return;
    const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    if (this.graphics?.post) {
      this.graphics.post.setSize(w, h);
    } else if (this.composer) {
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(w, h);
    }
  }

  _applyQuality() {
    if (!this.renderer) return;
    if (this.graphics) {
      this.graphics.applySettings(this.settings, { resize: true });
      return;
    }
    // Pre-graphics fallback (settings applied before GraphicsManager exists).
    const q = this.settings.quality || 'high';
    const dpr = window.devicePixelRatio || 1;
    const pr = q === 'ultra' ? Math.min(dpr, 2) : q === 'high' ? Math.min(dpr, 2) : q === 'medium' ? Math.min(dpr, 1.25) : 1;
    this.renderer.setPixelRatio(pr);
    if (this.sunLight) {
      const size = q === 'high' || q === 'ultra' ? 2048 : 1024;
      const sh = this.sunLight.shadow;
      if (sh.mapSize.x !== size) {
        sh.mapSize.set(size, size);
        if (sh.map) { sh.map.dispose(); sh.map = null; }
      }
    }
    this._onResize();
  }

  applySettings(save = true) {
    const s = this.settings;
    // Selecting another overall preset expands it into the per-option graphics fields.
    // First call / loaded settings keep any custom per-option values untouched.
    if (this._lastQuality !== undefined && s.quality !== this._lastQuality) {
      applyPreset(s, s.quality);
    }
    this._lastQuality = s.quality;
    if (this.audio) {
      this.audio.setMasterVolume(clamp(parseFloat(s.master), 0, 1) || 0);
      this.audio.setMusicVolume(s.muteMusic ? 0 : clamp(parseFloat(s.music), 0, 1) || 0);
      this.audio.sfxVolume = clamp(parseFloat(s.sfx), 0, 1) || 0;
      if (this.audio.sfxBus) this.audio.sfxBus.gain.value = this.audio.sfxVolume;
    }
    if (this.camera) {
      this._fovCur = clamp(parseFloat(s.fov) || 74, 55, 105);
      const orbit = this.ui && (this.ui.currentScreen === 'menu' || this.ui.currentScreen === 'prologue');
      if (!orbit) {
        this.camera.fov = this._fovCur;
        this.camera.updateProjectionMatrix();
      }
    }
    this._applyQuality();
    if (save) saveSettings(s);
  }

  resetSettings() {
    this.settings = defaultSettings();
    this._lastQuality = this.settings.quality;
    this.graphics?.adaptive?.reset(1);
    this.applySettings(true);
  }

  resetGraphicsSettings() {
    const def = defaultSettings();
    for (const k of GRAPHICS_KEYS) this.settings[k] = def[k];
    this.settings.quality = def.quality;
    this._lastQuality = def.quality;
    if (this.graphics) this.graphics.adaptive.reset(1);
    this.applySettings(true);
    this.ui?.toast?.('Графика', 'Настройки графики сброшены к значениям по умолчанию', { icon: '⚙', type: 'teal' });
    return this.settings;
  }

  autoDetectGraphics() {
    let info;
    if (this.graphics) {
      info = this.graphics.autoDetect(this.settings);
    } else {
      info = { recommended: 'high', gpu: 'unknown' };
      applyPreset(this.settings, info.recommended);
    }
    this._lastQuality = this.settings.quality;
    this.graphics?.adaptive?.reset(1);
    this.applySettings(true);
    const name = QUALITY_NAMES_RU[info.recommended] || info.recommended;
    const gpuSafe = String(info.gpu || 'GPU').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    this.ui?.toast?.('Автонастройка графики', `Рекомендовано: <b>${name}</b> · ${gpuSafe}`, { icon: '⚙', type: 'teal' });
    return info;
  }

  getGraphicsInfo() {
    if (this.graphics) return this.graphics.getInfo(this.settings);
    return {
      recommended: 'high', recommendedName: QUALITY_NAMES_RU.high, gpu: 'unknown', vendor: 'unknown',
      preset: this.settings.quality, presetName: QUALITY_NAMES_RU[this.settings.quality] || this.settings.quality,
      fps: 60, avgMs: 16.67, adaptiveScale: 1, pixelRatio: 1, canvas: [0, 0], presets: Object.keys(QUALITY_NAMES_RU),
    };
  }

  unlockAudio() {
    if (!this.audio) return;
    try {
      if (!this.audio.ctx) this.audio.init();
      this.audio.resume();
    } catch (e) { /* ignore */ }
  }

  // =========================================================================
  // Pointer lock helpers
  // =========================================================================
  lockPointer() {
    try {
      if (document.pointerLockElement === this.canvas) return;
      const ae = document.activeElement;
      if (ae && ae !== document.body && typeof ae.blur === 'function') ae.blur();
      const p = this.canvas.requestPointerLock?.();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (e) { /* ignore */ }
  }

  unlockPointer() {
    try {
      if (document.pointerLockElement) document.exitPointerLock?.();
    } catch (e) { /* ignore */ }
  }

  _onWindowBlur() {
    this.keys.clear();
    this._eDown = false;
    this._ePressed = false;
    if (this._saveEnabled && this.player?.alive && !this._deathPending) this.saveGame();
  }

  // =========================================================================
  // State binding & saving
  // =========================================================================
  _bindState(state) {
    this.state = state;
    if (!state.ship) state.ship = { upgrades: {}, hp: 100, x: null, z: null, yaw: 0 };
    if (!state.ship.upgrades) state.ship.upgrades = { sails: 0, hull: 0, rudder: 0, hold: 0 };
    if (!state.player) state.player = { hp: 100, rum: 3 };
    if (!state.contracts) state.contracts = { offers: [], offersBoardId: null, active: [], completed: 0 };
    if (!state.discovered) state.discovered = {};

    const ship = this.ship;
    const up = state.ship.upgrades;
    for (const k of ['sails', 'hull', 'rudder', 'hold']) up[k] = clamp(up[k] | 0, 0, 4);
    ship.applyUpgrades(up, false);
    ship.hp = clamp(Math.round(state.ship.hp ?? ship.maxHp), 1, ship.maxHp);
    ship.sailTarget = 0; ship.sailAmount = 0; ship.steerInput = 0; ship.rudderAngle = 0;
    if (state.ship.x == null || state.ship.z == null) {
      const isl = this.world.getStartIsland();
      ship.setPosition(isl.anchor.x, isl.anchor.z, isl.anchor.yaw);
    } else {
      ship.setPosition(state.ship.x, state.ship.z, state.ship.yaw || 0);
    }

    this.contracts = new Contracts(this, state);
    this.story = new Story(this, state);

    // skins
    const ws = this.weaponSystem;
    if (!state.ownedSkins) state.ownedSkins = {};
    if (!state.skins) state.skins = {};
    for (const w of WEAPONS) {
      let owned = state.ownedSkins[w.id];
      if (!Array.isArray(owned)) owned = ['standard'];
      if (!owned.includes('standard')) owned.unshift('standard');
      // drop unknown ids
      owned = owned.filter((id) => w.skins.some((s) => s.id === id));
      state.ownedSkins[w.id] = owned;
      let sk = state.skins[w.id];
      if (!owned.includes(sk)) sk = 'standard';
      state.skins[w.id] = sk;
      ws.skinByWeapon[w.id] = sk;
    }
    ws.applyAllSkins();
    ws.setWeapon(0, true);

    // transient gameplay state
    this._carrying = this.contracts.active.some((c) => c.type === 'delivery' && c.stage === 1);
    this._syncCarryVisual();
    this._hint = null;
    this._holdT = 0;
    this._holdKey = null;
    this._digFxT = 0;
    this._ePressed = false;
    this._eDown = false;
    this._deathPending = false;
    this._deathTimer = 0;
    this._endingTimer = 0;
    this._saveAccum = 0;
    this.activeBoss = null;
    this._clearChests();
    if (this.ui) this.ui.hideHint();
    if (this.world) this.world.setBeacon(null, '#ffffff', false);
  }

  syncState() {
    if (!this.state) return;
    const s = this.state, ship = this.ship, p = this.player;
    s.ship.upgrades = { ...ship.upgrades };
    s.ship.hp = Math.max(1, Math.round(ship.hp));
    s.ship.x = ship.x; s.ship.z = ship.z; s.ship.yaw = ship.yaw;
    if (p) {
      s.player.hp = Math.max(1, Math.round(p.hp));
      s.player.rum = Math.max(0, p.rum | 0);
      s.wasOnShip = p.mode !== 'foot';
      const px = p.mode === 'foot' ? p.px : p.pos.x;
      const pz = p.mode === 'foot' ? p.pz : p.pos.z;
      let best = null, bd = Infinity;
      for (const isl of this.world.islands) {
        if (!isl.outpost) continue;
        const d = Math.hypot(px - isl.cx, pz - isl.cz);
        if (d < bd) { bd = d; best = isl; }
      }
      if (best) s.lastOutpostId = best.id;
    }
    if (this.weaponSystem) s.skins = { ...this.weaponSystem.skinByWeapon };
  }

  saveGame(force = false) {
    if (!this.state) return false;
    if (!this._saveEnabled && !force) return false;
    if (this.player && !this.player.alive) return false;
    this.syncState();
    return writeSaveState(this.state);
  }

  // =========================================================================
  // World dressing helpers
  // =========================================================================
  _buildHubCrates() {
    for (const isl of this.world.islands) {
      const c = isl.hub && isl.hub.crate;
      if (!c) continue;
      const g = this.world.createCargoCrate();
      g.position.set(c.x, c.y ?? 1.62, c.z);
      g.rotation.y = Math.atan2(isl.plaza.x - c.x, isl.plaza.z - c.z) + 0.25;
      g.visible = false;
      this.scene.add(g);
      isl._crateObj = g;
    }
  }

  _buildCarryCrate() {
    const crate = this.world.createCargoCrate();
    crate.scale.setScalar(0.5);
    crate.position.set(-0.36, -0.44, -0.98);
    crate.rotation.set(0.08, 0.42, -0.05);
    crate.visible = false;
    crate.traverse((o) => {
      if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; o.frustumCulled = false; }
      if (o.isSprite) o.frustumCulled = false;
    });
    this.camera.add(crate);
    this._carryCrate = crate;
  }

  setCarrying(v) {
    this._carrying = !!v;
    this._syncCarryVisual();
  }

  _syncCarryVisual() {
    const show = this._carrying && !!this.player?.alive && this.ui?.currentScreen === 'game' && !this.ui?.currentPanel;
    if (this._carryCrate) this._carryCrate.visible = show;
  }

  spawnDugChest(x, gy, z) {
    const obj = this.world.createChest();
    obj.position.set(x, gy - 0.75, z);
    obj.rotation.y = Math.random() * TAU;
    this.scene.add(obj);
    this._chests.push({ obj, t: 0, baseY: gy, opened: false });
    return obj;
  }

  _clearChests() {
    if (!this._chests) { this._chests = []; return; }
    for (const c of this._chests) { try { this.scene.remove(c.obj); } catch (e) { /* ignore */ } }
    this._chests.length = 0;
  }

  _updateChests(dt) {
    const arr = this._chests;
    if (!arr.length) return;
    for (let i = arr.length - 1; i >= 0; i--) {
      const c = arr[i];
      c.t += dt;
      const rise = clamp(c.t / 0.75, 0, 1);
      const e = 1 - Math.pow(1 - rise, 3);
      c.obj.position.y = c.baseY - 0.75 + e * 0.72;
      const ud = c.obj.userData;
      if (rise > 0.62 && !c.opened) {
        c.opened = true;
        if (ud.gold) ud.gold.visible = true;
        if (ud.glow) ud.glow.visible = true;
        if (this.effects) this.effects.goldSparkle(c.obj.position.x, c.baseY + 0.55, c.obj.position.z, 14);
      }
      if (c.opened) {
        if (ud.lid) ud.lid.rotation.x = damp(ud.lid.rotation.x, -1.95, 6, dt);
        if (ud.glow) ud.glow.material.opacity = 0.42 + 0.18 * Math.sin(c.t * 5.5);
      }
      if (c.t > 11) {
        this.scene.remove(c.obj);
        arr.splice(i, 1);
      }
    }
  }

  _updateHubCrates(t) {
    if (!this.contracts) return;
    for (const isl of this.world.islands) {
      const g = isl._crateObj;
      if (!g) continue;
      const show = !!this.contracts.pickupDeliveryAt(isl.id);
      if (g.visible !== show) g.visible = show;
      if (show) {
        const glow = g.userData.glow;
        if (glow) glow.material.opacity = 0.44 + 0.18 * Math.sin(t * 3 + isl.cx);
        g.position.y = (isl.hub.crate.y ?? 1.62) + 0.025 * Math.sin(t * 2.1 + isl.cz);
      }
    }
  }

  // =========================================================================
  // Gameplay callbacks (called by entities / combat / contracts / story)
  // =========================================================================
  spawnSkeleton(opts) { return this.skeletonManager.spawn(opts); }

  spawnProjectile(opts) { return this.spawnProjectileInternal(opts); }

  spawnProjectileInternal(opts) {
    const p = new Projectile(this, opts);
    this.combat.projectiles.push(p);
    return p;
  }

  hurtPlayer(amount, fromPos = null, kind = 'melee') { this.player.takeDamage(amount, fromPos, kind); }

  camShake(v) { this.player.addShake(v); }

  onPlayerDamaged(_dmg, _kind) {
    // feedback (flash, shake, sparks) is handled inside Player.takeDamage
  }

  onPlayerDied(_fromPos) {
    if (this._deathPending) return;
    if (this.state?.stats) this.state.stats.deaths = (this.state.stats.deaths | 0) + 1;
    this._deathPending = true;
    this._deathTimer = 1.15;
    this._holdT = 0; this._holdKey = null; this._hint = null;
    this._endingTimer = 0;
    this.ship.steerInput = 0; this.ship.sailTarget = 0;
    this.keys.clear(); this._eDown = false; this._ePressed = false;
    if (this._carryCrate) this._carryCrate.visible = false;
    this.unlockPointer();
  }

  _showDeadScreen() {
    this._deathPending = false;
    this._holdT = 0; this._holdKey = null;
    if (this._carryCrate) this._carryCrate.visible = false;
    const p = this.player.pos;
    let best = this.world.getStartIsland(), bd = Infinity;
    for (const isl of this.world.islands) {
      if (!isl.outpost) continue;
      const d = Math.hypot(p.x - isl.cx, p.z - isl.cz);
      if (d < bd) { bd = d; best = isl; }
    }
    this.unlockPointer();
    this.ui.showDead({
      kills: this.state.stats.skeletonsKilled | 0,
      gold: this.state.gold | 0,
      stageTitle: STAGE_TITLES[this.story.stage] || '',
      island: best,
    });
  }

  onSkeletonKilled(skel, _opts) {
    if (!this.state || !this.effects) return;
    const st = this.state;
    const hold = st.ship.upgrades.hold || 0;
    const fx = this.effects;
    const p = skel.pos;

    if (skel.isBoss) {
      const res = this.story.onBossDefeated(skel.bossId, skel.homeIsland) || {};
      this.skeletonManager.onBossKilled(skel);
      st.stats.bossesDefeated = (st.stats.bossesDefeated | 0) + 1;
      const base = skel.bossId === 'final' ? 1500 : 320;
      const gold = Math.round(base * (1 + 0.12 * hold));
      st.gold += gold;
      st.stats.goldEarned += gold;
      fx.goldSparkle(p.x, p.y + 2.0 * skel.scale, p.z, 36);
      fx.floatText(`+${gold}`, new THREE.Vector3(p.x, p.y + 2.9 * skel.scale, p.z), '#ffd76a', 1.55);
      this.audio?.play('goldBig');
      if (res.key) this.audio?.play('keyGet');
      const isl = this.world.getIslandById(skel.homeIsland);
      const bossName = isl?.boss?.name || 'Владыкой';
      this.ui?.toast('Золото', `<b>+${gold}</b> золота за победу над «${bossName}»`.replace(/«|»/g, ''), { icon: '💰', type: 'teal' });
      if (res.final) {
        this._endingTimer = 2.8;
        this.ui?.banner('Адмирал пал', 'Проклятые моря свободны', { icon: '👑' });
      } else if (res.key) {
        const lord = LORD_KEYS.find((k) => k.id === skel.bossId);
        this.ui?.toast('Ключ Мертвецов', `Получен <b>${lord?.keyName || res.keyName || 'ключ'}</b>`, { icon: '🗝', type: 'teal' });
      }
      this.activeBoss = null;
      this.saveGame();
      return;
    }

    const gold = Math.round((14 + Math.random() * 10) * (1 + 0.12 * hold));
    st.gold += gold;
    st.stats.goldEarned += gold;
    st.stats.skeletonsKilled = (st.stats.skeletonsKilled | 0) + 1;
    const contractDone = this.contracts.onSkeletonKill(skel.homeIsland, skel);
    void contractDone;
    fx.goldSparkle(p.x, p.y + 0.95, p.z, 8);
    fx.floatText(`+${gold}`, new THREE.Vector3(p.x, p.y + 2.0, p.z), '#ffd76a', 1.05);
    this.audio?.play('coin');
  }

  onBossSpawned(b, isl) {
    this.activeBoss = b;
    this.audio?.play('bossRoar');
    if (isl?.boss) this.ui?.banner(isl.boss.name, isl.boss.title, { icon: '☠' });
    this.camShake(0.22);
  }

  onBossDespawned(b, _isl) {
    if (this.activeBoss === b) this.activeBoss = null;
  }

  onStoryStageChanged(stage, info) {
    this.skeletonManager?.onStageChanged(stage);
    if (stage === 'keys') {
      // wake -> keys banner is fired by Story.onBillTalkFinished itself
    } else if (stage === 'tomb') {
      this.ui?.banner('Все ключи собраны', 'Могила Костяного Когтя ждёт на Острове Черепа', { icon: '💀' });
      this.audio?.play('questBig');
    } else if (stage === 'final') {
      this.ui?.banner('Могила открыта', 'Адмирал Костяной Коготь восстаёт из тьмы', { icon: '☠' });
      this.audio?.play('bossRoar');
      void info;
    }
    this.saveGame();
  }

  onWeaponFired(w, info) {
    if (info?.anyHit) this.ui?.flashHit();
    if (w && w.type !== 'melee') {
      this.player.recoilPitch = Math.min(0.2, this.player.recoilPitch + (w.type === 'cone' ? 0.075 : 0.045));
      this.player.addShake(w.type === 'cone' ? 0.26 : 0.18);
    }
  }

  onMeleeSwing(res) {
    if (res && res.hit) {
      this.ui?.flashHit();
      this.player.addShake(0.1);
    }
  }

  // =========================================================================
  // Combat cleanup
  // =========================================================================
  _clearCombat() {
    if (!this.combat) return;
    for (const e of [...this.combat.enemies]) {
      try { e.remove(); } catch (err) { /* ignore */ }
    }
    this.combat.enemies.length = 0;
    for (const p of this.combat.projectiles) {
      try { p.dead = true; this.scene.remove(p.mesh); } catch (err) { /* ignore */ }
    }
    this.combat.projectiles.length = 0;
    if (this.skeletonManager) {
      this.skeletonManager.states.clear();
      this.skeletonManager.finalDelay = 0;
    }
    this.activeBoss = null;
    this._endingTimer = 0;
    this._holdT = 0; this._holdKey = null; this._hint = null;
  }

  _pruneEnemies() {
    const arr = this.combat.enemies;
    for (let i = arr.length - 1; i >= 0; i--) {
      const e = arr[i];
      if (e.removed) {
        arr.splice(i, 1);
        if (this.activeBoss === e) this.activeBoss = null;
      }
    }
  }

  // =========================================================================
  // Main loop
  // =========================================================================
  _frame(nowMs) {
    this._raf = requestAnimationFrame((tt) => this._frame(tt));
    const now = nowMs * 0.001;
    let dt = now - this._lastTime;
    this._lastTime = now;
    if (!(dt > 0)) dt = 1 / 60;
    const rawDt = dt;
    if (dt > 0.05) dt = 0.05;

    try { this._update(dt); } catch (e) {
      if (!this._errLogged) { this._errLogged = true; console.error('Game update error:', e); }
    }
    let shouldRender = true;
    if (this.graphics) {
      try { shouldRender = this.graphics.beforeFrame(nowMs, rawDt); } catch (e) {
        if (!this._frameErr) { this._frameErr = true; console.error('Graphics frame error:', e); }
        shouldRender = true;
      }
    }
    if (!shouldRender) return;
    try { this.composer.render(); } catch (e) {
      if (!this._renderErr) { this._renderErr = true; console.error('Render error:', e); }
    }
  }

  _musicMood(orbit) {
    if (orbit) return 'calm';
    if (this.activeBoss && this.activeBoss.alive && !this.activeBoss.removed) return 'boss';
    return 'sea';
  }

  _update(dt) {
    const ui = this.ui;
    if (!ui) return;
    const screen = ui.currentScreen;
    const panelOpen = !!ui.currentPanel || this._panelPaused;
    const orbit = screen === 'menu' || screen === 'prologue';
    const frozen = panelOpen || screen === 'dead' || screen === 'ending' || screen === 'loading';
    if (frozen) return;

    this.elapsed += dt;
    const t = this.elapsed;

    // ---- Wind & weather (deterministic, shared with CPU water math) ----
    const windFromBearing = wrapAngle(-1.5 + Math.sin(t * 0.012) * 1.6 + Math.sin(t * 0.029 + 1) * 0.6);
    const windStrength = clamp(0.92 + 0.28 * Math.sin(t * 0.05 + 0.4) + 0.14 * Math.sin(t * 0.13), 0.5, 1.45);
    const night = this.sky.night;
    const storm = orbit ? 0.1 : clamp(0.16 + 0.16 * Math.sin(t * 0.017 + 1.3) + 0.1 * Math.sin(t * 0.043 + 0.5) + 0.14 * night, 0, 1);
    const windAngle = windFromBearing + Math.PI;
    const dirX = Math.sin(windAngle), dirZ = -Math.cos(windAngle);
    const seaState = 0.78 + windStrength * 0.32 + storm * 0.4;
    const wind = this.wind;
    wind.time = t; wind.windFromBearing = windFromBearing; wind.windAngle = windAngle;
    wind.windStrength = windStrength; wind.storm = storm; wind.seaState = seaState;
    wind.dirX = dirX; wind.dirZ = dirZ;

    const cam = this.camera, ship = this.ship, player = this.player, state = this.state;

    // ---- Orbit camera for menu / prologue (world stays alive) ----
    if (orbit) {
      ship.object.updateMatrixWorld(true);
      this._v1.set(11 + Math.sin(t * 0.08) * 4, 7.2 + Math.sin(t * 0.13) * 1.1, 25 + Math.cos(t * 0.06) * 3);
      ship.object.localToWorld(this._v1);
      cam.position.copy(this._v1);
      this._v2.set(0, 5.4, 0);
      ship.object.localToWorld(this._v2);
      cam.up.set(0, 1, 0);
      cam.lookAt(this._v2);
      if (this._carryCrate) this._carryCrate.visible = false;
      const fovT = Math.max(52, (parseFloat(this.settings.fov) || 74) - 6);
      if (Math.abs(this._fovCur - fovT) > 0.03) {
        this._fovCur = damp(this._fovCur, fovT, 4, dt);
        cam.fov = this._fovCur;
        cam.updateProjectionMatrix();
      }
    }

    // ---- Death / ending timers ----
    if (!orbit) {
      if (this._deathPending) {
        this._deathTimer -= dt;
        if (this._deathTimer <= 0) { this._deathPending = false; this._deathTimer = 0; this._showDeadScreen(); return; }
      }
      if (this._endingTimer > 0) {
        this._endingTimer -= dt;
        if (this._endingTimer <= 0) { this._endingTimer = 0; this.showEndingScreen(); return; }
      }
    }

    // ---- Gameplay input ----
    const alive = player.alive;
    const gameplayActive = !orbit && ui.currentScreen === 'game' && !panelOpen && !ui.dialogueOpen
      && alive && !this._deathPending && this._endingTimer <= 0 && this._saveEnabled;
    const k = this.keys;
    const fwd = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const right = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const sprint = k.has('ShiftLeft') || k.has('ShiftRight');

    if (!orbit && player.mode === 'helm' && alive) {
      if (gameplayActive) {
        if (k.has('KeyW') || k.has('ArrowUp')) ship.sailTarget = clamp(ship.sailTarget + dt * 0.75, 0, 1);
        if (k.has('KeyS') || k.has('ArrowDown')) ship.sailTarget = clamp(ship.sailTarget - dt * 0.75, 0, 1);
        const steer = (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0) - (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0);
        ship.steerInput = damp(ship.steerInput, steer, 10, dt);
      } else {
        ship.steerInput = damp(ship.steerInput, 0, 10, dt);
      }
    }
    const input = gameplayActive
      ? { fwd, right, sprint }
      : { fwd: 0, right: 0, sprint: false };

    // ---- Sky & light sync ----
    const focus = this._v3;
    if (orbit) {
      focus.copy(this._v2);
    } else {
      focus.copy(cam.position);
      focus.y = Math.max(0, focus.y - 2);
    }
    const sky = this.sky;
    sky.update(dt, cam, orbit ? this._v2 : cam.position, {
      dirX, dirZ, strength: windStrength, turbulence: storm * 0.8,
    });
    this.sunLight.color.copy(sky.sunLightColor);
    this.sunLight.intensity = sky.sunLightIntensity;
    this.sunLight.position.copy(focus).addScaledVector(sky.lightDir, 175);
    this.sunLight.target.position.copy(focus);
    this.sunLight.target.updateMatrixWorld();
    this.hemiLight.color.copy(sky.horizon);
    this.hemiLight.intensity = 0.34 + 0.5 * sky.day;
    this.ambientLight.color.copy(sky.zenith).lerp(sky.horizon, 0.5);
    this.ambientLight.intensity = 0.16 + 0.14 * sky.day;
    this.renderer.toneMappingExposure = sky.exposure;

    // ---- Ship / ocean / world ----
    ship.update(dt, { time: t, windAngle, windStrength, seaState, night: sky.night });
    this.ocean.update({
      time: t, camera: cam, windAngle, seaState, windStrength, storm, sky,
      lightDir: sky.lightDir, lightColor: sky.sunLightColor, ambientColor: sky.horizon,
      lightIntensity: sky.sunLightIntensity,
    });
    this.world.update(dt, t, cam, sky.night);
    this.crew?.update(dt, t);
    this.audio.updateAmbient(dt, {
      windStrength, seaState, speed: Math.abs(ship.speed),
      musicMood: this._musicMood(orbit), musicMute: !!this.settings.muteMusic,
    });

    if (orbit) return;

    // ---- Play time & distance ----
    if (this._saveEnabled) {
      state.playTime = (state.playTime || 0) + dt;
      state.stats.distanceSailed = (state.stats.distanceSailed || 0) + Math.abs(ship.speed) * dt;
    }

    // ---- Player, interactions, combat, skeletons ----
    player.update(dt, input);
    if (gameplayActive) {
      updateInteractions(this, dt);
    } else {
      this._hint = null;
      this._holdT = 0;
      this._holdKey = null;
    }

    this.combat.update(dt, player);
    this.skeletonManager.update(dt, player);
    this._pruneEnemies();

    // ---- Weapons & viewmodel ----
    const wState = player.getWeaponSwayState();
    this.weaponSystem.update(dt, wState);
    const hideWeapon = player.mode === 'helm' || !player.alive || !!ui.currentPanel || ui.dialogueOpen || ui.currentScreen !== 'game';
    this.weaponSystem.setHidden(hideWeapon);

    // ---- Effects & props ----
    this.effects.update(dt, cam);
    if (this._carryCrate) {
      this._carryCrate.visible = this._carrying && player.alive && ui.currentScreen === 'game' && !ui.currentPanel;
    }
    this._updateHubCrates(t);
    this._updateChests(dt);

    // ---- Autosave ----
    if (this._saveEnabled && player.alive) {
      this._saveAccum += dt;
      if (this._saveAccum >= 20) { this._saveAccum = 0; this.saveGame(); }
    }

    // ---- HUD, markers, compass, beacon, discovery ----
    if (ui.currentScreen === 'game') updateGameHud(this, dt);

    this._ePressed = false;
  }
}
