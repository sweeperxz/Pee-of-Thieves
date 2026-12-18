import * as THREE from 'three';
import {
  normalizeQuality, levelIndex, applyPreset, PRESET_TONE_MAPPING, QUALITY_NAMES_RU, GRAPHICS_PRESETS,
} from './GraphicsPresets.js';
import { QualityDetector } from './QualityDetector.js';
import { ShadowManager } from './ShadowManager.js';
import { PostProcessing } from './PostProcessing.js';
import { AdaptiveResolution } from './AdaptiveResolution.js';
import { TextureManager } from './TextureManager.js';
import { setWaveDetail } from '../world/WaterMath.js';

// Scales the two smallest wave harmonics; synced CPU (WaterMath) <-> GPU (Ocean uWaveDetail).
const WAVE_DETAIL = [0.35, 0.7, 1.0, 1.0];
const PIXEL_RATIO_CAP = { low: 1.0, medium: 1.25, high: 2.0, ultra: 2.0 };

// Central graphics coordinator: presets, lighting/shadows, post-processing,
// ocean/sky/texture/particle quality, resolution scaling and adaptive FPS control.
export class GraphicsManager {
  constructor(game) {
    this.game = game;
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.sunLight = null;
    this.sky = null;
    this.ocean = null;
    this.effects = null;
    this.shadows = new ShadowManager();
    this.textures = null;
    this.adaptive = new AdaptiveResolution();
    this.post = null;
    this._hwInfo = null;
    this._onResolutionChange = null;
    this._lastTextureLevel = -1;
    this._effectivePR = 1;
    this._frameAcc = 0;
    this._frameFrames = 0;
    this._lastRenderAt = -1;
    this._limitKey = 0;
    this._limitAcc = 0;
    this.fps = 60;
    this.avgMs = 16.67;
    this.vsync = true;
    this.frameLimitFps = 0;
    this.applied = null;
    this.stats = { fps: 60, avgMs: 16.67, scale: 1, pixelRatio: 1 };
  }

  init({ renderer, scene, camera, sunLight, sky, ocean, effects, onResolutionChange }) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.sunLight = sunLight;
    this.sky = sky;
    this.ocean = ocean;
    this.effects = effects;
    this._onResolutionChange = onResolutionChange || null;
    this.textures = new TextureManager(renderer);
    this.post = new PostProcessing(renderer, scene, camera);
    this._hwInfo = QualityDetector.detect(renderer);
    return this;
  }

  get composer() { return this.post ? this.post.composer : null; }

  applySettings(settings = {}, { resize = true } = {}) {
    if (!this.renderer || !this.post) return this.applied;
    const s = settings;
    const q = normalizeQuality(s.quality);
    const lv = levelIndex(q);
    if (this.applied && this.applied.quality !== q) this.adaptive.reset(1);

    // Tone mapping (OutputPass reads renderer.toneMapping every frame).
    this.renderer.toneMapping = PRESET_TONE_MAPPING[q] === 'agx'
      ? THREE.AgXToneMapping : THREE.ACESFilmicToneMapping;

    // Shadows (single shadow-casting sun light).
    this.shadows.apply(s.shadowQuality, this.sunLight, this.renderer);

    // Texture quality: anisotropic filtering + mipmaps across all PBR materials.
    const texLv = levelIndex(s.textureQuality);
    const texChanged = this.textures.setQuality(texLv);
    if (texChanged || this._lastTextureLevel !== texLv) {
      this.textures.applyToScene(this.scene);
      this._lastTextureLevel = texLv;
    }

    // Particle density.
    const particleLv = levelIndex(s.particleQuality);
    this.effects?.setQuality?.(particleLv);

    // Ocean graphics + wave detail + sky reflections.
    const waterLv = levelIndex(s.waterQuality);
    const reflLv = levelIndex(s.reflectionQuality);
    setWaveDetail(WAVE_DETAIL[waterLv]);
    this.ocean?.setQuality?.({ water: waterLv, reflection: reflLv });
    this.sky?.setQuality?.(reflLv);

    // Post-processing chain (composer is rebuilt from existing passes).
    const postState = this.post.apply(s, q);

    // Adaptive resolution + effective render scale.
    if (!s.adaptiveResolution) this.adaptive.reset(1);
    this.vsync = s.vsync !== false;
    this.frameLimitFps = Math.max(0, parseInt(s.frameLimit, 10) || 0);

    const pr = this._computePixelRatio(s);
    const prChanged = Math.abs(pr - this._effectivePR) > 0.001;
    this._effectivePR = pr;
    if (prChanged) this.renderer.setPixelRatio(pr);
    if (prChanged || resize) this._resize();
    else this.post.setSize(window.innerWidth, window.innerHeight);

    this.stats.scale = s.adaptiveResolution ? this.adaptive.scale : 1;
    this.stats.pixelRatio = pr;
    this.applied = {
      quality: q, level: lv, post: postState,
      shadow: this.shadows.quality, water: waterLv, reflection: reflLv,
      texture: texLv, particles: particleLv,
      toneMapping: PRESET_TONE_MAPPING[q], pixelRatio: pr,
    };
    return this.applied;
  }

  _resize() {
    if (this._onResolutionChange) this._onResolutionChange();
    else this.post?.setSize(window.innerWidth, window.innerHeight);
  }

  _manualScale(settings) {
    return Math.max(0.5, Math.min(1.0, parseFloat(settings.resolutionScale) || 1));
  }

  _computePixelRatio(settings) {
    const q = normalizeQuality(settings.quality);
    const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
    const cap = PIXEL_RATIO_CAP[q] || 2.0;
    const auto = settings.adaptiveResolution ? this.adaptive.scale : 1;
    return Math.max(0.35, Math.min(2, Math.min(dpr, cap) * this._manualScale(settings) * auto));
  }

  // Re-applies anisotropy/mipmap settings after new materials are added at runtime.
  refreshTextures() {
    if (this.textures) this.textures.applyToScene(this.scene);
  }

  // Called once per animation frame before rendering. Returns false when throttled by frameLimit.
  beforeFrame(nowMs, rawDt) {
    if (!this.renderer || !this.game?.settings) return true;
    const s = this.game.settings;

    if (rawDt > 0 && rawDt < 1.0) {
      this._frameAcc += rawDt;
      this._frameFrames++;
      if (this._frameAcc >= 0.5) {
        this.avgMs = (this._frameAcc / this._frameFrames) * 1000;
        this.fps = 1000 / this.avgMs;
        this._frameAcc = 0;
        this._frameFrames = 0;
      }
    }

    const frameLimited = !this.vsync && this.frameLimitFps > 0;
    const limitKey = frameLimited ? this.frameLimitFps : 0;
    if (!frameLimited && s.adaptiveResolution) {
      // Sustained 1-second windows + hysteresis; headless frames >250 ms are ignored.
      if (this.adaptive.sample(rawDt * 1000, true)) {
        const pr = this._computePixelRatio(s);
        if (Math.abs(pr - this._effectivePR) > 0.001) {
          this._effectivePR = pr;
          this.renderer.setPixelRatio(pr);
          this._resize();
        }
      }
    } else if (!s.adaptiveResolution) {
      this.adaptive.reset(1);
    }
    this.stats.fps = this.fps;
    this.stats.avgMs = this.avgMs;
    this.stats.scale = s.adaptiveResolution ? this.adaptive.scale : 1;
    this.stats.pixelRatio = this._effectivePR;

    if (frameLimited) {
      // Accumulator keeps the average rate on par with the limit at any refresh rate (e.g. 60 on 144 Hz).
      if (limitKey !== this._limitKey) {
        this._limitKey = limitKey;
        this._limitAcc = 0;
        this._lastRenderAt = -1;
      }
      const minInterval = 1000 / this.frameLimitFps;
      if (this._lastRenderAt < 0) {
        this._lastRenderAt = nowMs;
        return true;
      }
      this._limitAcc = Math.min(this._limitAcc + Math.max(0, rawDt * 1000), minInterval * 2);
      if (this._limitAcc < minInterval - 0.5) return false;
      this._limitAcc = Math.max(0, this._limitAcc - minInterval);
      this._lastRenderAt = nowMs;
      return true;
    }
    this._limitKey = 0;
    this._lastRenderAt = nowMs;
    return true;
  }

  detectHardware() {
    this._hwInfo = QualityDetector.detect(this.renderer);
    return this._hwInfo;
  }

  autoDetect(settings) {
    const info = this.detectHardware();
    applyPreset(settings, info.recommended);
    this.adaptive.reset(1);
    return info;
  }

  getInfo(settings = this.game?.settings || {}) {
    const info = this._hwInfo || this.detectHardware();
    return {
      recommended: info.recommended,
      recommendedName: QUALITY_NAMES_RU[info.recommended] || info.recommended,
      gpu: info.gpu,
      vendor: info.vendor,
      software: info.software,
      score: info.score,
      webgl2: info.webgl2,
      maxTextureSize: info.maxTextureSize,
      cores: info.cores,
      memory: info.memory,
      dpr: info.dpr,
      preset: normalizeQuality(settings.quality),
      presetName: QUALITY_NAMES_RU[normalizeQuality(settings.quality)],
      fps: Math.round(this.fps),
      avgMs: +this.avgMs.toFixed(2),
      adaptiveScale: this.adaptive.scale,
      pixelRatio: +this._effectivePR.toFixed(2),
      canvas: this.renderer ? [this.renderer.domElement.width, this.renderer.domElement.height] : [0, 0],
      presets: Object.keys(GRAPHICS_PRESETS),
    };
  }

  dispose() {
    if (this.post) {
      this.post.dispose();
      this.post = null;
    }
  }
}
