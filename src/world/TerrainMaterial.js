import * as THREE from 'three';

// 5 tileable PBR layers used by the island terrain shader.
export const TERRAIN_LAYERS = ['sand', 'grass', 'dirt', 'rock', 'moss'];

// Tile size in metres (uv0 is in metres: u ~ lx, v ~ lz).
export const DEFAULT_TERRAIN_TILES = Object.freeze({
  sand: 4.2, grass: 4.6, dirt: 4.0, rock: 7.0, moss: 4.8,
});

// Per-layer colour grading: saturation around luminance, then linear tint * gain.
// Palettes target the Sea of Thieves reference: warm cream sand, lush saturated grass,
// neutral warm grey-beige rock (kills the orange sandstone albedo), dark wet shoreline.
const grade = (tint, sat, gain) => ({ tint, sat, gain });

export const BIOME_TERRAIN_PALETTE = Object.freeze({
  lush: {
    sand: grade([1.16, 0.99, 0.82], 0.78, 1.16),
    grass: grade([0.44, 1.12, 0.72], 1.18, 0.92),
    dirt: grade([1.15, 1.00, 0.84], 0.95, 1.15),
    rock: grade([1.45, 1.40, 1.22], 0.38, 0.98),
    moss: grade([0.45, 1.18, 0.75], 1.10, 0.98),
  },
  rocky: {
    sand: grade([1.14, 0.99, 0.82], 0.76, 1.15),
    grass: grade([0.50, 1.10, 0.76], 1.08, 0.88),
    dirt: grade([1.14, 1.00, 0.82], 0.95, 1.12),
    rock: grade([1.42, 1.36, 1.22], 0.40, 1.0),
    moss: grade([0.50, 1.10, 0.74], 1.0, 0.94),
  },
  black_sand: {
    sand: grade([0.40, 0.38, 0.37], 0.45, 0.95),
    grass: grade([0.44, 1.08, 0.72], 1.12, 0.90),
    dirt: grade([0.72, 0.66, 0.56], 0.90, 1.08),
    rock: grade([1.05, 1.02, 0.98], 0.32, 0.86),
    moss: grade([0.42, 1.02, 0.70], 1.05, 0.95),
  },
  swamp: {
    sand: grade([0.95, 0.90, 0.76], 0.65, 1.12),
    grass: grade([0.55, 1.00, 0.62], 0.95, 0.92),
    dirt: grade([0.92, 0.82, 0.64], 0.85, 1.05),
    rock: grade([1.12, 1.14, 1.05], 0.35, 0.94),
    moss: grade([0.48, 0.95, 0.58], 0.95, 0.95),
  },
  volcanic: {
    sand: grade([0.42, 0.40, 0.39], 0.35, 0.95),
    grass: grade([0.50, 0.48, 0.40], 0.65, 0.82),
    dirt: grade([0.48, 0.45, 0.42], 0.45, 0.92),
    rock: grade([0.72, 0.69, 0.70], 0.28, 0.82),
    moss: grade([0.40, 0.44, 0.36], 0.55, 0.82),
  },
  cursed: {
    sand: grade([1.02, 0.96, 0.82], 0.72, 1.16),
    grass: grade([0.40, 1.10, 0.92], 1.20, 0.98),
    dirt: grade([0.98, 0.93, 0.82], 0.90, 1.10),
    rock: grade([1.05, 1.18, 1.13], 0.38, 0.98),
    moss: grade([0.42, 1.10, 0.92], 1.08, 0.98),
  },
  skull: {
    sand: grade([0.78, 0.77, 0.74], 0.45, 1.02),
    grass: grade([0.80, 0.82, 0.74], 0.38, 0.78),
    dirt: grade([0.78, 0.75, 0.72], 0.48, 0.98),
    rock: grade([1.20, 1.16, 1.14], 0.26, 0.95),
    moss: grade([0.68, 0.70, 0.62], 0.45, 0.85),
  },
  frost: {
    sand: grade([0.92, 1.00, 1.08], 0.55, 1.28),
    grass: grade([0.60, 0.88, 0.92], 0.68, 0.94),
    dirt: grade([0.84, 0.90, 1.00], 0.50, 1.12),
    rock: grade([1.24, 1.32, 1.46], 0.32, 1.12),
    moss: grade([0.60, 0.86, 0.90], 0.58, 0.98),
  },
});

// Backwards-compatible tint-only view (Blender preview scripts mirror this table).
export const BIOME_TERRAIN_TINTS = Object.freeze(
  Object.fromEntries(Object.entries(BIOME_TERRAIN_PALETTE).map(([biome, p]) => [
    biome,
    Object.fromEntries(TERRAIN_LAYERS.map((l) => [l, p[l].tint])),
  ])),
);

const VERT_PARS = /* glsl */`
varying vec2 vTerrainUv;
varying vec2 vTerrainUv1;
varying vec3 vTerrainWorldPos;
`;

const VERT_UV = /* glsl */`
vTerrainUv = uv;
#ifdef USE_UV1
  vTerrainUv1 = uv1;
#else
  vTerrainUv1 = uv;
#endif
`;

const VERT_WORLD = /* glsl */`
vTerrainWorldPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
`;

const FRAG_DECL = /* glsl */`
varying vec2 vTerrainUv;
varying vec2 vTerrainUv1;
varying vec3 vTerrainWorldPos;

uniform sampler2D uSplatMap;
uniform sampler2D uBakedNA;
uniform sampler2D uSandAR;
uniform sampler2D uGrassAR;
uniform sampler2D uDirtAR;
uniform sampler2D uRockAR;
uniform sampler2D uMossAR;
uniform sampler2D uSandNA;
uniform sampler2D uGrassNA;
uniform sampler2D uDirtNA;
uniform sampler2D uRockNA;
uniform sampler2D uMossNA;
uniform vec3 uTintSand;
uniform vec3 uTintGrass;
uniform vec3 uTintDirt;
uniform vec3 uTintRock;
uniform vec3 uTintMoss;
uniform float uSatSand;
uniform float uSatGrass;
uniform float uSatDirt;
uniform float uSatRock;
uniform float uSatMoss;
uniform float uGainSand;
uniform float uGainGrass;
uniform float uGainDirt;
uniform float uGainRock;
uniform float uGainMoss;
uniform float uTileSand;
uniform float uTileGrass;
uniform float uTileDirt;
uniform float uTileRock;
uniform float uTileMoss;
uniform float uSplatNoise;
uniform float uBakedNormalStrength;
uniform float uNormalStrength;
uniform float uBakedAoStrength;
uniform float uWetHeight;
uniform float uWetRoughness;
uniform float uMacroNoise;
uniform vec3 uWetTint;
uniform float uUnderwater;
uniform float uTime;

vec3 gTerrainAlbedo;
float gTerrainRough;
float gTerrainAO;
vec3 gTerrainNormal;

float terrainHash21( vec2 p ) {
  vec3 p3 = fract( vec3( p.xyx ) * 0.1031 );
  p3 += dot( p3, p3.yzx + 33.33 );
  return fract( ( p3.x + p3.y ) * p3.z );
}

float terrainNoise2( vec2 p ) {
  vec2 i = floor( p );
  vec2 f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  float a = terrainHash21( i );
  float b = terrainHash21( i + vec2( 1.0, 0.0 ) );
  float c = terrainHash21( i + vec2( 0.0, 1.0 ) );
  float d = terrainHash21( i + vec2( 1.0, 1.0 ) );
  return mix( mix( a, b, f.x ), mix( c, d, f.x ), f.y );
}

float terrainFbm2( vec2 p ) {
  return terrainNoise2( p ) * 0.62 + terrainNoise2( p * 2.03 + 17.1 ) * 0.27 + terrainNoise2( p * 4.01 - 9.7 ) * 0.11;
}

vec3 terrainDecodeSrgb( vec3 c ) {
  return sRGBTransferEOTF( vec4( c, 1.0 ) ).rgb;
}

vec3 terrainGrade( vec3 c, vec3 tint, float sat, float gain ) {
  float lum = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  c = mix( vec3( lum ), c, sat );
  return max( c, vec3( 0.0 ) ) * tint * gain;
}
`;

const FRAG_MAP = /* glsl */`
{
  vec2 tuv = vTerrainUv;
  vec2 suv = vTerrainUv1;

  float edgeA = terrainFbm2( tuv * 0.14 + 3.7 );
  float edgeB = terrainFbm2( tuv * 0.14 - 8.3 );
  float edgeC = terrainFbm2( tuv * 0.33 + 11.1 );
  float macro = terrainFbm2( tuv * 0.022 + 5.0 );
  float macroFine = smoothstep( 0.15, 0.85, edgeC * 0.55 + edgeA * 0.45 );
  vec2 warp = vec2( edgeA - 0.5, edgeB - 0.5 ) * 0.014;
  vec4 splat = texture2D( uSplatMap, clamp( suv + warp, vec2( 0.002 ), vec2( 0.998 ) ) );

  vec4 w4 = clamp( splat + vec4( edgeA - 0.5, edgeB - 0.5, edgeC - 0.5, edgeA - edgeB ) * uSplatNoise, 0.0, 1.0 );
  float sum4 = w4.r + w4.g + w4.b + w4.a;
  float wSand = max( 1.0 - sum4, 0.0 );
  float wTotal = max( sum4 + wSand, 1e-4 );
  w4 /= wTotal;
  wSand /= wTotal;
  float wGrass = w4.r;
  float wRock = w4.g;
  float wDirt = w4.b;
  float wMoss = w4.a;

  // Low-frequency UV warp breaks the regular tile grid on flat terrain.
  vec2 tuvW = tuv + vec2( edgeA - 0.5, edgeB - 0.5 ) * 1.15 + vec2( macro - 0.5, macroFine - 0.5 ) * 0.9;

  // Sand & grass: two incommensurate scales + offsets to hide albedo repetition.
  vec2 uvSandA = tuvW / uTileSand;
  vec2 uvSandB = tuvW / ( uTileSand * 1.73 ) + vec2( 0.37, 0.61 );
  float mixSand = clamp( 0.18 + 0.50 * smoothstep( 0.25, 0.80, macro ) + 0.16 * ( edgeC - 0.5 ), 0.0, 0.62 );
  vec4 arSand = mix( texture2D( uSandAR, uvSandA ), texture2D( uSandAR, uvSandB ), mixSand );
  vec4 naSand = texture2D( uSandNA, uvSandA );
  vec3 aSand = terrainGrade( terrainDecodeSrgb( arSand.rgb ), uTintSand, uSatSand, uGainSand );
  float rSand = arSand.a;
  vec3 nSand = naSand.rgb * 2.0 - 1.0;
  float aoSand = naSand.a;

  vec2 uvGrassA = tuvW / uTileGrass;
  vec2 uvGrassB = tuvW / ( uTileGrass * 1.59 ) + vec2( 0.19, 0.43 );
  float mixGrass = clamp( 0.22 + 0.50 * smoothstep( 0.75, 0.20, macro ) + 0.16 * ( edgeA - 0.5 ), 0.0, 0.62 );
  vec4 arGrass = mix( texture2D( uGrassAR, uvGrassA ), texture2D( uGrassAR, uvGrassB ), mixGrass );
  vec4 naGrass = texture2D( uGrassNA, uvGrassA );
  vec3 aGrass = terrainGrade( terrainDecodeSrgb( arGrass.rgb ), uTintGrass, uSatGrass, uGainGrass );
  float rGrass = arGrass.a;
  vec3 nGrass = naGrass.rgb * 2.0 - 1.0;
  float aoGrass = naGrass.a;

  vec2 uvDirt = tuvW / uTileDirt;
  vec4 arDirt = texture2D( uDirtAR, uvDirt );
  vec4 naDirt = texture2D( uDirtNA, uvDirt );
  vec3 aDirt = terrainGrade( terrainDecodeSrgb( arDirt.rgb ), uTintDirt, uSatDirt, uGainDirt );
  float rDirt = arDirt.a;
  vec3 nDirt = naDirt.rgb * 2.0 - 1.0;
  float aoDirt = naDirt.a;

  vec2 uvRock = tuvW / uTileRock;
  vec4 arRock = texture2D( uRockAR, uvRock );
  vec4 naRock = texture2D( uRockNA, uvRock );
  vec3 aRock = terrainGrade( terrainDecodeSrgb( arRock.rgb ), uTintRock, uSatRock, uGainRock );
  float rRock = arRock.a;
  vec3 nRock = naRock.rgb * 2.0 - 1.0;
  float aoRock = naRock.a;

  vec2 uvMoss = tuvW / uTileMoss;
  vec4 arMoss = texture2D( uMossAR, uvMoss );
  vec4 naMoss = texture2D( uMossNA, uvMoss );
  vec3 aMoss = terrainGrade( terrainDecodeSrgb( arMoss.rgb ), uTintMoss, uSatMoss, uGainMoss );
  float rMoss = arMoss.a;
  vec3 nMoss = naMoss.rgb * 2.0 - 1.0;
  float aoMoss = naMoss.a;

  vec3 albedo = aSand * wSand + aGrass * wGrass + aDirt * wDirt + aRock * wRock + aMoss * wMoss;
  float rough = rSand * wSand + rGrass * wGrass + rDirt * wDirt + rRock * wRock + rMoss * wMoss;
  float aoL = aoSand * wSand + aoGrass * wGrass + aoDirt * wDirt + aoRock * wRock + aoMoss * wMoss;
  vec3 nL = nSand * wSand + nGrass * wGrass + nDirt * wDirt + nRock * wRock + nMoss * wMoss;

  // Strong low-frequency colour breakup (hides tiling, adds painterly patchiness).
  albedo *= mix( 1.0 - uMacroNoise, 1.0 + uMacroNoise, macro );
  albedo *= mix( vec3( 0.95, 1.0, 1.04 ), vec3( 1.05, 1.01, 0.95 ), macro );
  albedo *= 0.94 + 0.12 * macroFine;

  vec4 baked = texture2D( uBakedNA, suv );
  vec3 nB = baked.rgb * 2.0 - 1.0;
  float aoB = baked.a;

  // Wet shoreline band: dark warm saturated sand, glossy, soft organic boundary.
  float wetN = terrainFbm2( tuv * 0.07 + 21.0 );
  float wetH = vTerrainWorldPos.y + ( wetN - 0.5 ) * 0.55 + ( edgeB - 0.5 ) * 0.22;
  float wet = 1.0 - smoothstep( uWetHeight * 0.35, uWetHeight, wetH );
  float wetCore = smoothstep( 0.10, 0.70, wet );
  albedo = mix( albedo, albedo * uWetTint, wet * 0.90 );
  albedo *= 1.0 + wetCore * 0.12;
  rough = mix( rough, uWetRoughness, wetCore * 0.92 );

  vec3 nMix = vec3( nL.xy * uNormalStrength + nB.xy * uBakedNormalStrength, max( nL.z, 0.2 ) );
  nMix.xy *= 1.0 + wetCore * 0.30;
  nMix.z = max( nMix.z, 0.15 );
  gTerrainNormal = normalize( nMix );

  // Underwater tint + cheap caustic network on sunlit seabed
  if ( uUnderwater > 0.001 ) {
    vec2 cup = tuv * 0.58;
    float cA = 1.0 - abs( 2.0 * terrainNoise2( cup + vec2( uTime * 0.25, -uTime * 0.17 ) ) - 1.0 );
    float cB = 1.0 - abs( 2.0 * terrainNoise2( cup * 1.37 + vec2( -uTime * 0.19, uTime * 0.23 ) + 7.3 ) - 1.0 );
    float caustic = pow( clamp( cA * cB * 1.9, 0.0, 1.0 ), 3.0 );
    albedo = mix( albedo, albedo * vec3( 0.40, 0.74, 0.80 ), uUnderwater * 0.62 );
    albedo += vec3( 0.11, 0.19, 0.19 ) * caustic * uUnderwater * ( 0.35 + 0.65 * smoothstep( -0.2, 0.8, nB.z ) );
  }
  gTerrainRough = clamp( rough, 0.04, 1.0 );
  gTerrainAO = mix( 1.0, aoL, 0.9 ) * mix( 1.0, aoB, uBakedAoStrength );
  gTerrainAlbedo = albedo;

  diffuseColor.rgb *= gTerrainAlbedo;
}
`;

const FRAG_ROUGH = /* glsl */`
float roughnessFactor = clamp( roughness * gTerrainRough, 0.04, 1.0 );
`;

const FRAG_NORMAL = /* glsl */`
normal = normalize( tbn * gTerrainNormal );
`;

const FRAG_AO = /* glsl */`
#ifdef USE_AOMAP
  float ambientOcclusion = ( clamp( gTerrainAO, 0.0, 1.0 ) - 1.0 ) * aoMapIntensity + 1.0;
  reflectedLight.indirectDiffuse *= ambientOcclusion;

  #if defined( USE_CLEARCOAT )
    clearcoatSpecularIndirect *= ambientOcclusion;
  #endif

  #if defined( USE_SHEEN )
    sheenSpecularIndirect *= ambientOcclusion;
  #endif

  #if defined( USE_ENVMAP ) && defined( STANDARD )
    float dotNV = saturate( dot( geometryNormal, geometryViewDir ) );
    reflectedLight.indirectSpecular *= computeSpecularOcclusion( dotNV, ambientOcclusion, material.roughness );
  #endif
#endif
`;

const CACHE_KEY = 'cursed-seas-terrain-pbr-v2';

export function createTerrainMaterial(opts = {}) {
  const {
    biome = 'lush',
    splat,
    bakedNA,
    layerAR = {},
    layerNA = {},
    palette = BIOME_TERRAIN_PALETTE[biome] || BIOME_TERRAIN_PALETTE.lush,
    tiles = DEFAULT_TERRAIN_TILES,
    splatNoise = 0.16,
    bakedNormalStrength = 0.85,
    normalStrength = 1.1,
    bakedAoStrength = 0.88,
    wetHeight = 2.0,
    wetRoughness = 0.26,
    macroNoise = 0.18,
    wetTint = [0.37, 0.34, 0.30],
  } = opts;

  for (const layer of TERRAIN_LAYERS) {
    if (!layerAR[layer] || !layerNA[layer]) {
      throw new Error(`Missing terrain layer textures: ${layer}`);
    }
  }
  if (!splat || !bakedNA) throw new Error('Missing splat or baked normal/AO texture');

  const mat = new THREE.MeshStandardMaterial({
    name: `terrain_${biome}`,
    color: 0xffffff,
    roughness: 1.0,
    metalness: 0.0,
    vertexColors: true,
    dithering: true,
  });
  // Use real textures on standard slots so Three declares uv1 (channel 1), builds
  // tangent frames and TextureManager picks up the anisotropy automatically.
  mat.normalMap = layerNA.rock;
  mat.normalScale = new THREE.Vector2(1, 1);
  mat.aoMap = bakedNA;
  bakedNA.channel = 1;

  const t = (v) => new THREE.Vector3(v[0], v[1], v[2]);
  const p = (layer) => palette[layer];
  const uniforms = {
    uSplatMap: { value: splat },
    uBakedNA: { value: bakedNA },
    uSandAR: { value: layerAR.sand },
    uGrassAR: { value: layerAR.grass },
    uDirtAR: { value: layerAR.dirt },
    uRockAR: { value: layerAR.rock },
    uMossAR: { value: layerAR.moss },
    uSandNA: { value: layerNA.sand },
    uGrassNA: { value: layerNA.grass },
    uDirtNA: { value: layerNA.dirt },
    uRockNA: { value: layerNA.rock },
    uMossNA: { value: layerNA.moss },
    uTintSand: { value: t(p('sand').tint) },
    uTintGrass: { value: t(p('grass').tint) },
    uTintDirt: { value: t(p('dirt').tint) },
    uTintRock: { value: t(p('rock').tint) },
    uTintMoss: { value: t(p('moss').tint) },
    uSatSand: { value: p('sand').sat },
    uSatGrass: { value: p('grass').sat },
    uSatDirt: { value: p('dirt').sat },
    uSatRock: { value: p('rock').sat },
    uSatMoss: { value: p('moss').sat },
    uGainSand: { value: p('sand').gain },
    uGainGrass: { value: p('grass').gain },
    uGainDirt: { value: p('dirt').gain },
    uGainRock: { value: p('rock').gain },
    uGainMoss: { value: p('moss').gain },
    uTileSand: { value: tiles.sand },
    uTileGrass: { value: tiles.grass },
    uTileDirt: { value: tiles.dirt },
    uTileRock: { value: tiles.rock },
    uTileMoss: { value: tiles.moss },
    uSplatNoise: { value: splatNoise },
    uBakedNormalStrength: { value: bakedNormalStrength },
    uNormalStrength: { value: normalStrength },
    uBakedAoStrength: { value: bakedAoStrength },
    uWetHeight: { value: wetHeight },
    uWetRoughness: { value: wetRoughness },
    uMacroNoise: { value: macroNoise },
    uWetTint: { value: t(wetTint) },
    uUnderwater: { value: 0 },
    uTime: { value: 0 },
  };

  const textureList = [splat, bakedNA];
  for (const layer of TERRAIN_LAYERS) {
    textureList.push(layerAR[layer], layerNA[layer]);
  }
  mat.userData.terrainUniforms = uniforms;
  mat.userData.terrainTextures = textureList;

  mat.customProgramCacheKey = () => CACHE_KEY;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_PARS)
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n' + VERT_UV)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_WORLD);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_DECL)
      .replace('#include <map_fragment>', FRAG_MAP)
      .replace('#include <roughnessmap_fragment>', FRAG_ROUGH)
      .replace('#include <normal_fragment_maps>', FRAG_NORMAL)
      .replace('#include <aomap_fragment>', FRAG_AO);
  };
  return mat;
}
