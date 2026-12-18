import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js';
import { levelIndex } from './GraphicsPresets.js';

// Bloom tuned per overall preset level (low/medium/high/ultra).
const BLOOM_BY_LEVEL = [
  { strength: 0.2, radius: 0.5, threshold: 0.9 },
  { strength: 0.24, radius: 0.55, threshold: 0.85 },
  { strength: 0.34, radius: 0.62, threshold: 0.82 },
  { strength: 0.42, radius: 0.66, threshold: 0.8 },
];

const VIGNETTE_SHADER = {
  uniforms: { tDiffuse: { value: null }, uStrength: { value: 0.3 } },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float uStrength;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      vec2 q = (vUv - 0.5) * vec2(1.0, 0.86);
      float edge = smoothstep(0.30, 0.72, length(q));
      c.rgb *= 1.0 - edge * uStrength;
      gl_FragColor = c;
    }`,
};

// Post-processing pipeline:
//   RenderPass -> [GTAO] -> [UnrealBloom] -> OutputPass (tone mapping + sRGB)
//              -> [SMAA | FXAA] -> [Vignette]
// MSAA is done by multisampling the composer's render targets (samples = 4).
export class PostProcessing {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.composer = new EffectComposer(renderer);
    this.renderPass = new RenderPass(scene, camera);
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(1280, 720), 0.34, 0.62, 0.82);
    this.outputPass = new OutputPass();
    this.vignettePass = new ShaderPass(VIGNETTE_SHADER);
    this.gtaoPass = null;
    this.smaaPass = null;
    this.fxaaPass = null;
    this._gtaoLevel = -1;
    this._size = { w: 1280, h: 720 };
    this.state = {
      quality: 'high', aa: 'smaa', requestedAA: 'smaa', ao: true,
      bloom: true, vignette: true, samples: 0, level: 2,
    };
  }

  _ensureGtao() {
    if (!this.gtaoPass) {
      const pr = this.renderer.getPixelRatio();
      this.gtaoPass = new GTAOPass(this.scene, this.camera, Math.round(this._size.w * pr), Math.round(this._size.h * pr));
      this.gtaoPass.output = GTAOPass.OUTPUT.Default;
    }
    return this.gtaoPass;
  }

  _ensureSmaa() {
    if (!this.smaaPass) this.smaaPass = new SMAAPass();
    return this.smaaPass;
  }

  _ensureFxaa() {
    if (!this.fxaaPass) this.fxaaPass = new FXAAPass();
    return this.fxaaPass;
  }

  _setSamples(n) {
    const c = this.composer;
    if (!c) return;
    const r1 = c.renderTarget1, r2 = c.renderTarget2;
    if (r1.samples === n && r2.samples === n) return;
    r1.samples = n;
    r2.samples = n;
    // Force the renderer to recreate multisampled framebuffers on next use.
    r1.dispose();
    r2.dispose();
  }

  apply(settings, quality) {
    const level = levelIndex(quality);
    let aa = ['off', 'fxaa', 'smaa', 'msaa'].includes(settings.antiAliasing) ? settings.antiAliasing : 'smaa';
    const maxSamples = this.renderer.capabilities?.maxSamples || 0;
    if (aa === 'msaa' && maxSamples < 4) aa = 'smaa';
    const samples = aa === 'msaa' ? 4 : 0;
    this._setSamples(samples);

    const b = BLOOM_BY_LEVEL[level] || BLOOM_BY_LEVEL[2];
    this.bloomPass.strength = b.strength;
    this.bloomPass.radius = b.radius;
    this.bloomPass.threshold = b.threshold;

    const ao = !!settings.ambientOcclusion;
    if (ao) {
      const g = this._ensureGtao();
      const gLv = level >= 3 ? 3 : level === 2 ? 2 : 1;
      // updateGtaoMaterial always invalidates the shader material; only touch it when AO config changes.
      if (this._gtaoLevel !== gLv || !this.state.ao) {
        g.output = GTAOPass.OUTPUT.Default;
        g.blendIntensity = gLv === 3 ? 0.72 : gLv === 2 ? 0.58 : 0.42;
        g.updateGtaoMaterial({
          radius: 0.32, distanceExponent: 1.2, thickness: 1.15, scale: 1.0,
          samples: gLv >= 2 ? 16 : 8, distanceFallOff: 1.0, screenSpaceRadius: false,
        });
        g.updatePdMaterial({ lumaPhi: 10, depthPhi: 2.2, normalPhi: 3.2, radius: 4, radiusExponent: 1, rings: 2, samples: 8 });
        this._gtaoLevel = gLv;
      }
    }
    this.vignettePass.uniforms.uStrength.value = level >= 2 ? 0.32 : 0.24;

    // Rebuild the pass chain in order.
    const passes = [this.renderPass];
    if (ao) passes.push(this.gtaoPass);
    if (settings.bloom) passes.push(this.bloomPass);
    passes.push(this.outputPass);
    if (aa === 'smaa') passes.push(this._ensureSmaa());
    else if (aa === 'fxaa') passes.push(this._ensureFxaa());
    if (settings.vignette) passes.push(this.vignettePass);

    const c = this.composer;
    c.passes.length = 0;
    for (const p of passes) c.passes.push(p);

    this.state = {
      quality, level, aa, requestedAA: settings.antiAliasing, ao,
      bloom: !!settings.bloom, vignette: !!settings.vignette, samples,
    };
    this.setSize(this._size.w, this._size.h);
    return this.state;
  }

  setSize(w, h) {
    this._size.w = Math.max(1, Math.floor(w));
    this._size.h = Math.max(1, Math.floor(h));
    const c = this.composer;
    if (!c) return;
    c.setPixelRatio(this.renderer.getPixelRatio());
    c.setSize(this._size.w, this._size.h);
  }

  render() {
    this.composer.render();
  }

  dispose() {
    // EffectComposer.dispose() only releases its own render targets and copy pass.
    for (const p of [this.gtaoPass, this.bloomPass, this.smaaPass, this.fxaaPass, this.vignettePass, this.renderPass, this.outputPass]) {
      p?.dispose?.();
    }
    this.gtaoPass = this.bloomPass = this.smaaPass = this.fxaaPass = this.vignettePass = null;
    this.renderPass = this.outputPass = null;
    if (this.composer) {
      this.composer.dispose();
      this.composer = null;
    }
  }
}
