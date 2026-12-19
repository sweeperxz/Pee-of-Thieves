// Water look tuning (uniform-backed) and weather presets.
// Wave scales (waveAmp / waveChop / waveLen) are applied to WaterMath too, so physics follows visuals.
export const WEATHER_PRESETS = {
  calm: {
    waveAmp: 0.58, waveChop: 0.55, waveLen: 0.88,
    foamDensity: 0.35, fresnelMul: 1.05, scatterStrength: 0.85, specMul: 0.95,
    deepColor: '#0a466e', shallowColor: '#2ad9cf', scatterColor: '#43efd9',
  },
  breeze: {
    waveAmp: 1.0, waveChop: 1.0, waveLen: 1.0,
    foamDensity: 1.0, fresnelMul: 1.0, scatterStrength: 1.15, specMul: 1.0,
    deepColor: '#073e63', shallowColor: '#22cfc2', scatterColor: '#3ee9d4',
  },
  storm: {
    waveAmp: 1.55, waveChop: 1.35, waveLen: 1.18,
    foamDensity: 1.85, fresnelMul: 0.92, scatterStrength: 1.25, specMul: 0.82,
    deepColor: '#0a2f4a', shallowColor: '#1aa6a3', scatterColor: '#2fd3c5',
  },
};

export const WATER_TUNING_DEFAULT = {
  preset: 'breeze',
  deepColor: '#073e63',
  shallowColor: '#22cfc2',
  scatterColor: '#3ee9d4',
  foamColor: '#eef9ff',
  foamDensity: 1.0,
  fresnelMul: 1.0,
  scatterStrength: 1.15,
  specMul: 1.0,
};
