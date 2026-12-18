import * as THREE from 'three';

// Quality levels for the single shadow-casting sun light.
// PCFShadowMap in three r187 samples with shadow.radius, giving soft filtered edges.
const SHADOW_LEVELS = {
  low: {
    map: 1024, radius: 1.2, extent: 58, near: 1, far: 360,
    bias: -0.0008, normalBias: 0.06,
  },
  medium: {
    map: 2048, radius: 1.8, extent: 66, near: 1, far: 400,
    bias: -0.0007, normalBias: 0.055,
  },
  high: {
    map: 2048, radius: 2.6, extent: 72, near: 1, far: 430,
    bias: -0.0006, normalBias: 0.05,
  },
  ultra: {
    map: 4096, radius: 3.4, extent: 84, near: 1, far: 480,
    bias: -0.0005, normalBias: 0.045,
  },
};

export class ShadowManager {
  constructor() {
    this.quality = 'high';
    this.config = SHADOW_LEVELS.high;
  }

  apply(quality, sunLight, renderer) {
    if (!sunLight) return null;
    const name = SHADOW_LEVELS[quality] ? quality : 'high';
    const cfg = SHADOW_LEVELS[name];
    const sh = sunLight.shadow;

    if (renderer?.shadowMap) {
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFShadowMap;
    }
    sunLight.castShadow = true;

    const sizeChanged = sh.mapSize.x !== cfg.map || sh.mapSize.y !== cfg.map;
    if (sizeChanged) {
      sh.mapSize.set(cfg.map, cfg.map);
      if (sh.map) { sh.map.dispose(); sh.map = null; }
    }
    sh.radius = cfg.radius;
    sh.bias = cfg.bias;
    sh.normalBias = cfg.normalBias;

    const cam = sh.camera;
    if (cam.left !== -cfg.extent || cam.top !== cfg.extent || cam.far !== cfg.far) {
      cam.left = -cfg.extent;
      cam.right = cfg.extent;
      cam.top = cfg.extent;
      cam.bottom = -cfg.extent;
      cam.near = cfg.near;
      cam.far = cfg.far;
      cam.updateProjectionMatrix();
    }

    this.quality = name;
    this.config = cfg;
    return { quality: name, mapSize: cfg.map, radius: cfg.radius, extent: cfg.extent };
  }
}
