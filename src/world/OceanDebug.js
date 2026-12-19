// Dev-only water tuning panel (lil-gui). Loaded dynamically behind import.meta.env.DEV.
import GUI from 'lil-gui';
import { WEATHER_PRESETS } from './OceanTuning.js';

export function attachOceanDebug(game) {
  const ocean = game?.ocean;
  if (!ocean) return null;
  const gui = new GUI({ title: 'Water (dev)' });
  gui.close();
  const state = { preset: ocean.weatherPreset };
  const wave = {
    amp: ocean.uniforms.uWaveAmp.value,
    chop: ocean.uniforms.uWaveChop.value,
    len: ocean.uniforms.uLenScale.value,
  };
  const refresh = () => {
    state.preset = ocean.weatherPreset;
    wave.amp = ocean.uniforms.uWaveAmp.value;
    wave.chop = ocean.uniforms.uWaveChop.value;
    wave.len = ocean.uniforms.uLenScale.value;
    gui.controllersRecursive().forEach(c => c.updateDisplay());
  };
  gui.add(state, 'preset', Object.keys(WEATHER_PRESETS)).name('Weather').onChange((name) => {
    ocean.setWeatherPreset(name);
    refresh();
  });
  const ff = gui.addFolder('Foam & Light');
  ff.add(ocean.tuning, 'foamDensity', 0.2, 2.5, 0.01).name('Foam density').onChange(() => ocean.syncTuning());
  ff.add(ocean.tuning, 'fresnelMul', 0.5, 1.5, 0.01).name('Fresnel x').onChange(() => ocean.syncTuning());
  ff.add(ocean.tuning, 'scatterStrength', 0, 2.5, 0.01).name('SSS strength').onChange(() => ocean.syncTuning());
  ff.add(ocean.tuning, 'specMul', 0.5, 1.3, 0.01).name('Spec x');
  const color = (key, label) => ff.addColor(ocean.tuning, key).name(label).onChange(() => ocean.syncTuning());
  color('deepColor', 'Deep color');
  color('shallowColor', 'Shallow color');
  color('scatterColor', 'SSS color');
  color('foamColor', 'Foam color');
  const wf = gui.addFolder('Waves');
  const onWave = () => ocean.setWaveScales({ amp: wave.amp, chop: wave.chop, len: wave.len });
  wf.add(wave, 'amp', 0.3, 2.0, 0.01).name('Amplitude').onChange(onWave);
  wf.add(wave, 'chop', 0.3, 2.0, 0.01).name('Choppiness').onChange(onWave);
  wf.add(wave, 'len', 0.5, 1.8, 0.01).name('Wavelength x').onChange(onWave);
  gui.controllersRecursive().forEach(c => c.updateDisplay());
  return gui;
}
