// Central graphics preset definitions shared by GraphicsManager and UI.
export const QUALITY_ORDER = ['low', 'medium', 'high', 'ultra'];

export const QUALITY_NAMES_RU = {
  low: 'Низкое',
  medium: 'Среднее',
  high: 'Высокое',
  ultra: 'Ультра',
};

// Keys copied into settings whenever an overall quality preset is selected.
export const GRAPHICS_KEYS = [
  'resolutionScale', 'adaptiveResolution',
  'shadowQuality', 'waterQuality', 'reflectionQuality',
  'antiAliasing', 'ambientOcclusion', 'bloom', 'vignette',
  'textureQuality', 'particleQuality',
  'vsync', 'frameLimit',
];

export const GRAPHICS_PRESETS = {
  low: {
    resolutionScale: 0.75,
    adaptiveResolution: true,
    shadowQuality: 'low',
    waterQuality: 'low',
    reflectionQuality: 'low',
    antiAliasing: 'off',
    ambientOcclusion: false,
    bloom: false,
    vignette: false,
    textureQuality: 'low',
    particleQuality: 'low',
    vsync: true,
    frameLimit: 0,
  },
  medium: {
    resolutionScale: 1.0,
    adaptiveResolution: true,
    shadowQuality: 'medium',
    waterQuality: 'medium',
    reflectionQuality: 'medium',
    antiAliasing: 'fxaa',
    ambientOcclusion: false,
    bloom: true,
    vignette: true,
    textureQuality: 'medium',
    particleQuality: 'medium',
    vsync: true,
    frameLimit: 0,
  },
  high: {
    resolutionScale: 1.0,
    adaptiveResolution: true,
    shadowQuality: 'high',
    waterQuality: 'high',
    reflectionQuality: 'high',
    antiAliasing: 'smaa',
    ambientOcclusion: true,
    bloom: true,
    vignette: true,
    textureQuality: 'high',
    particleQuality: 'high',
    vsync: true,
    frameLimit: 0,
  },
  ultra: {
    resolutionScale: 1.0,
    adaptiveResolution: true,
    shadowQuality: 'ultra',
    waterQuality: 'ultra',
    reflectionQuality: 'ultra',
    antiAliasing: 'msaa',
    ambientOcclusion: true,
    bloom: true,
    vignette: true,
    textureQuality: 'ultra',
    particleQuality: 'ultra',
    vsync: true,
    frameLimit: 0,
  },
};

// Tone mapping per overall preset. ACES keeps the contrast/colour of all presets consistent
// (AgX on Ultra alone washed the scene out in QA captures); OutputPass supports both.
export const PRESET_TONE_MAPPING = {
  low: 'aces',
  medium: 'aces',
  high: 'aces',
  ultra: 'aces',
};

export function normalizeQuality(q) {
  return GRAPHICS_PRESETS[q] ? q : 'high';
}

export function levelIndex(q) {
  const i = QUALITY_ORDER.indexOf(q);
  return i < 0 ? 2 : i;
}

export function applyPreset(settings, quality) {
  const q = normalizeQuality(quality);
  settings.quality = q;
  const p = GRAPHICS_PRESETS[q];
  for (const k of GRAPHICS_KEYS) settings[k] = p[k];
  return settings;
}
