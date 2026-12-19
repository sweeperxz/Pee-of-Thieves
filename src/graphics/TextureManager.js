// Texture quality: anisotropic filtering, mipmap-preserving uploads and color-space-safe
// application to all PBR materials (procedural canvas textures and GLB/WebP textures).
// KTX2 is not used: the project ships WebP/PNG textures and the KTX2/Basis transcoder is not bundled.
const TEXTURE_SLOTS = [
  'map', 'emissiveMap', 'normalMap', 'bumpMap', 'roughnessMap', 'metalnessMap',
  'aoMap', 'alphaMap', 'specularMap', 'clearcoatMap', 'clearcoatNormalMap',
  'clearcoatRoughnessMap', 'sheenColorMap', 'sheenRoughnessMap', 'transmissionMap', 'thicknessMap',
];
// low, medium, high, ultra
const ANISOTROPY_TARGET = [1, 2, 8, 16];

export class TextureManager {
  constructor(renderer) {
    this.renderer = renderer;
    this.scene = null;
    this.maxAnisotropy = Math.max(1, renderer?.capabilities?.getMaxAnisotropy?.() || 1);
    this.level = 2;
    this.anisotropy = Math.min(8, this.maxAnisotropy);
    this.applied = new WeakSet();
  }

  setQuality(level) {
    const lv = Math.max(0, Math.min(3, Number.isFinite(level) ? Math.round(level) : 2));
    const target = Math.min(this.maxAnisotropy, ANISOTROPY_TARGET[lv]);
    const changed = lv !== this.level || target !== this.anisotropy;
    this.level = lv;
    this.anisotropy = target;
    return changed;
  }

  applyToTexture(tex) {
    if (!tex || !tex.isTexture) return;
    if (tex.anisotropy === this.anisotropy && this.applied.has(tex)) return;
    this.applied.add(tex);
    if (tex.anisotropy !== this.anisotropy) {
      tex.anisotropy = this.anisotropy;
      tex.needsUpdate = true;
    }
  }

  applyToMaterial(mat) {
    if (!mat) return;
    for (const slot of TEXTURE_SLOTS) {
      const tex = mat[slot];
      if (tex && tex.isTexture) this.applyToTexture(tex);
    }
    // Custom shaders (terrain splat material) expose their samplers here.
    const extra = mat.userData?.terrainTextures || mat.userData?.extraTextures;
    if (Array.isArray(extra)) {
      for (const tex of extra) if (tex && tex.isTexture) this.applyToTexture(tex);
    }
  }

  applyToScene(scene) {
    this.scene = scene || this.scene;
    if (!this.scene) return;
    this.scene.traverse((o) => {
      const m = o.material;
      if (!m) return;
      if (Array.isArray(m)) { for (const mm of m) this.applyToMaterial(mm); }
      else this.applyToMaterial(m);
    });
  }

  refreshScene() {
    this.applyToScene(this.scene);
  }

  getInfo() {
    return {
      level: this.level,
      anisotropy: this.anisotropy,
      maxAnisotropy: this.maxAnisotropy,
    };
  }
}
