import * as THREE from 'three';

// Camera-facing additive/alpha glow quad. Used instead of THREE.Sprite because sprites
// render with an opaque square background on some ANGLE/WebGL2 builds.
export const BILLBOARD_QUAD = new THREE.PlaneGeometry(1, 1);
const _parentQ = new THREE.Quaternion();

export function makeBillboardMaterial(map, opts = {}) {
  const {
    color = 0xffffff,
    opacity = 0.85,
    blending = THREE.AdditiveBlending,
    depthWrite = false,
    depthTest = true,
    fog = false,
  } = opts;
  return new THREE.MeshBasicMaterial({
    map, color, opacity, transparent: true, blending, depthWrite, depthTest, fog, side: THREE.DoubleSide,
  });
}

export function makeBillboard(map, opts = {}) {
  const mesh = new THREE.Mesh(BILLBOARD_QUAD, makeBillboardMaterial(map, opts));
  mesh.frustumCulled = false;
  if (opts.scale) mesh.scale.setScalar(opts.scale);
  mesh.onBeforeRender = function (renderer, scene, camera) {
    if (this.parent) this.parent.getWorldQuaternion(_parentQ);
    else _parentQ.identity();
    _parentQ.invert();
    this.quaternion.copy(_parentQ).multiply(camera.quaternion);
    this.updateMatrixWorld();
  };
  return mesh;
}
