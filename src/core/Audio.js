// Fully procedural audio: synthesized SFX + generative sea-shanty music (WebAudio, no assets)
import { clamp, lerp } from './utils.js';

const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);

const MOODS = {
  sea: {
    bpm: 132, beatsPerBar: 6, stepsPerBeat: 1, // 6/8 jig feel
    melody: [
      69, 74, 77, 81, 77, 74,
      79, 76, 72, 76, 79, 84,
      70, 74, 77, 82, 77, 74,
      69, 73, 76, 81, 76, 73,
      69, 74, 77, 81, 77, 74,
      72, 76, 79, 84, 79, 76,
      74, 77, 82, 81, 77, 74,
      76, 73, 69, 76, 0, 0,
    ],
    bass: [38, 45, 48, 45, 36, 43, 48, 43, 34, 41, 46, 41, 33, 40, 45, 40],
    bassPerBar: 2,
    bassEvery: 3, // eighth steps
    lead: 'concertina',
    drums: 'jig',
  },
  calm: {
    bpm: 76, beatsPerBar: 4, stepsPerBeat: 2,
    melody: [
      62, 65, 69, 74, 69, 65, 62, 0,
      58, 62, 65, 70, 65, 62, 58, 0,
      65, 69, 72, 77, 72, 69, 65, 0,
      60, 64, 67, 72, 67, 64, 60, 0,
    ],
    bass: [38, 36, 34, 36],
    bassPerBar: 1,
    bassEvery: 8,
    lead: 'flute',
    drums: null,
  },
  boss: {
    bpm: 104, beatsPerBar: 4, stepsPerBeat: 2,
    melody: [
      62, 0, 65, 0, 69, 0, 68, 65,
      62, 0, 65, 0, 70, 0, 69, 65,
      61, 0, 64, 0, 67, 0, 70, 67,
      62, 65, 68, 71, 74, 71, 68, 65,
    ],
    bass: [38, 38, 39, 38, 38, 38, 34, 33],
    bassPerBar: 1,
    bassEvery: 2,
    lead: 'brass',
    drums: 'war',
  },
};
const MOOD_CROSSFADE = 1.2;

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.masterVolume = 0.85;
    this.musicVolume = 0.55;
    this.sfxVolume = 0.9;
    this.mood = 'off';
    this.moodGain = 0.6;
    this.nextStepTime = 0;
    this.stepIndex = 0;
    this.musicTimer = null;
    this.windGain = null;
    this.seaGain = null;
    this.droneGain = null;
    this.lastPlay = {};
    this.muted = false;
  }

  init() {
    if (this.ctx) { this.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
    } catch (e) { return; }
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.masterVolume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 22; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.22;
    this.master.connect(comp); comp.connect(ctx.destination);

    this.sfxBus = ctx.createGain(); this.sfxBus.gain.value = this.sfxVolume; this.sfxBus.connect(this.master);
    this.musicBus = ctx.createGain(); this.musicBus.gain.value = this.musicVolume; this.musicBus.connect(this.master);
    this.ambBus = ctx.createGain(); this.ambBus.gain.value = 0.8; this.ambBus.connect(this.master);

    // Simple stereo-ish delay/reverb send for music
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this._makeImpulse(1.8, 2.6);
    this.reverbGain = ctx.createGain(); this.reverbGain.gain.value = 0.22;
    this.reverb.connect(this.reverbGain); this.reverbGain.connect(this.master);

    // Noise buffer
    const len = ctx.sampleRate * 2;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    this._startAmbient();
    this.ready = true;
    if (this.mood !== 'off') this._startMusic(this.mood);
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  setMasterVolume(v) {
    this.masterVolume = clamp(v, 0, 1);
    if (this.master) this.master.gain.value = this.muted ? 0 : this.masterVolume;
  }
  setMusicVolume(v) {
    this.musicVolume = clamp(v, 0, 1);
    if (this.musicBus) this.musicBus.gain.value = this.musicVolume;
  }
  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : this.masterVolume;
  }

  _makeImpulse(dur, decay) {
    const ctx = this.ctx;
    const rate = ctx.sampleRate;
    const len = Math.floor(rate * dur);
    const buf = ctx.createBuffer(2, len, rate);
    for (let c = 0; c < 2; c++) {
      const ch = buf.getChannelData(c);
      for (let i = 0; i < len; i++) {
        ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
      }
    }
    return buf;
  }

  // -------------------------------------------------------------------------
  // Ambient: sea & wind beds
  // -------------------------------------------------------------------------
  _startAmbient() {
    const ctx = this.ctx;
    // Sea bed: brown-ish noise through lowpass with slow swell LFO
    const sea = ctx.createBufferSource(); sea.buffer = this.noiseBuf; sea.loop = true;
    const seaLp = ctx.createBiquadFilter(); seaLp.type = 'lowpass'; seaLp.frequency.value = 420; seaLp.Q.value = 0.6;
    const seaHp = ctx.createBiquadFilter(); seaHp.type = 'highpass'; seaHp.frequency.value = 90;
    this.seaGain = ctx.createGain(); this.seaGain.gain.value = 0.12;
    sea.connect(seaHp); seaHp.connect(seaLp); seaLp.connect(this.seaGain); this.seaGain.connect(this.ambBus);
    sea.start();
    this.seaLfo = ctx.createOscillator(); this.seaLfo.frequency.value = 0.12;
    this.seaLfoGain = ctx.createGain(); this.seaLfoGain.gain.value = 0.045;
    this.seaLfo.connect(this.seaLfoGain); this.seaLfoGain.connect(this.seaGain.gain);
    this.seaLfo.start();
    // Wind bed: bandpass noise
    const wind = ctx.createBufferSource(); wind.buffer = this.noiseBuf; wind.loop = true;
    wind.playbackRate.value = 0.7;
    const wbp = ctx.createBiquadFilter(); wbp.type = 'bandpass'; wbp.frequency.value = 560; wbp.Q.value = 0.9;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0.03;
    wind.connect(wbp); wbp.connect(this.windGain); this.windGain.connect(this.ambBus);
    wind.start();
    this.windFilter = wbp;
    this.windLfo = ctx.createOscillator(); this.windLfo.frequency.value = 0.19;
    const wl = ctx.createGain(); wl.gain.value = 160;
    this.windLfo.connect(wl); wl.connect(wbp.frequency); this.windLfo.start();
  }

  updateAmbient(dt, { windStrength = 1, seaState = 1, speed = 0, musicMood = null, musicMute = false } = {}) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const targetWind = (0.02 + windStrength * 0.05) * (musicMute ? 0.8 : 1);
    this.windGain.gain.setTargetAtTime(targetWind, t, 0.6);
    this.windFilter.frequency.setTargetAtTime(380 + windStrength * 420 + speed * 14, t, 0.8);
    this.seaGain.gain.setTargetAtTime(0.09 + seaState * 0.04 + Math.abs(speed) * 0.004, t, 0.8);
    if (musicMood && musicMood !== this.mood) this.setMood(musicMood);
  }

  // -------------------------------------------------------------------------
  // SFX primitives
  // -------------------------------------------------------------------------
  _env(gainNode, t, a, d, peak = 1) {
    gainNode.gain.cancelScheduledValues(t);
    gainNode.gain.setValueAtTime(0.0001, t);
    gainNode.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }

  _tone({ freq = 440, freqEnd = null, type = 'sine', dur = 0.2, gain = 0.2, attack = 0.005, delay = 0, dest = null, filter = null }) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime + delay;
    const osc = ctx.createOscillator(); osc.type = type; osc.frequency.setValueAtTime(freq, t);
    if (freqEnd) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + dur);
    const g = ctx.createGain();
    this._env(g, t, attack, dur, gain);
    let node = osc;
    if (filter) {
      const f = ctx.createBiquadFilter(); f.type = filter.type || 'lowpass'; f.frequency.value = filter.freq || 1000; f.Q.value = filter.q ?? 0.8;
      if (filter.freqEnd) f.frequency.exponentialRampToValueAtTime(filter.freqEnd, t + dur);
      osc.connect(f); node = f;
    }
    node.connect(g); g.connect(dest || this.sfxBus);
    osc.start(t); osc.stop(t + dur + attack + 0.05);
  }

  _noise({ dur = 0.2, gain = 0.2, type = 'bandpass', freq = 1200, freqEnd = null, q = 1.0, attack = 0.004, delay = 0, dest = null, playbackRate = 1 }) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime + delay;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true; src.playbackRate.value = playbackRate;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), t + dur);
    const g = ctx.createGain();
    this._env(g, t, attack, dur, gain);
    src.connect(f); f.connect(g); g.connect(dest || this.sfxBus);
    src.start(t, Math.random() * 1.5); src.stop(t + attack + dur + 0.05);
  }

  // -------------------------------------------------------------------------
  // Game SFX
  // -------------------------------------------------------------------------
  play(name, opts = {}) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    // throttle spammy sounds
    const minGap = { hit: 0.03, swing: 0.04, step: 0.12, skeletonHit: 0.03, skelDeath: 0.06, coin: 0.04, dig: 0.05 }[name] || 0.02;
    if (t - (this.lastPlay[name] || -1) < minGap) return;
    this.lastPlay[name] = t;
    switch (name) {
      case 'click':
        this._tone({ freq: 720, freqEnd: 520, type: 'triangle', dur: 0.06, gain: 0.1 });
        break;
      case 'uiOpen':
        this._tone({ freq: 440, freqEnd: 660, type: 'sine', dur: 0.14, gain: 0.14 });
        this._tone({ freq: 880, type: 'sine', dur: 0.18, gain: 0.08, delay: 0.07 });
        break;
      case 'uiClose':
        this._tone({ freq: 560, freqEnd: 360, type: 'sine', dur: 0.12, gain: 0.1 });
        break;
      case 'error':
        this._tone({ freq: 180, freqEnd: 140, type: 'square', dur: 0.14, gain: 0.07, filter: { type: 'lowpass', freq: 600 } });
        break;
      case 'buy':
        [523, 659, 784, 1047].forEach((f, i) => this._tone({ freq: f, type: 'triangle', dur: 0.16, gain: 0.12, delay: i * 0.055 }));
        this._noise({ dur: 0.12, gain: 0.08, type: 'highpass', freq: 4000 });
        break;
      case 'coin':
        this._tone({ freq: 1320, freqEnd: 1760, type: 'triangle', dur: 0.09, gain: 0.1 });
        this._tone({ freq: 1760, type: 'triangle', dur: 0.16, gain: 0.08, delay: 0.05 });
        break;
      case 'goldBig':
        [784, 988, 1175, 1568, 1976].forEach((f, i) => this._tone({ freq: f, type: 'triangle', dur: 0.22, gain: 0.12, delay: i * 0.065 }));
        this._noise({ dur: 0.4, gain: 0.06, type: 'highpass', freq: 5000 });
        break;
      case 'quest':
        this._tone({ freq: 587, type: 'triangle', dur: 0.22, gain: 0.13 });
        this._tone({ freq: 880, type: 'triangle', dur: 0.3, gain: 0.13, delay: 0.13 });
        this._tone({ freq: 1175, type: 'sine', dur: 0.45, gain: 0.1, delay: 0.26 });
        break;
      case 'questBig':
        [392, 523, 659, 784, 1047].forEach((f, i) => {
          this._tone({ freq: f, type: 'triangle', dur: 0.5, gain: 0.13, delay: i * 0.11 });
          this._tone({ freq: f / 2, type: 'sine', dur: 0.6, gain: 0.09, delay: i * 0.11 });
        });
        this._noise({ dur: 0.8, gain: 0.05, type: 'highpass', freq: 6000, delay: 0.2 });
        break;
      case 'journal':
        this._noise({ dur: 0.16, gain: 0.12, type: 'bandpass', freq: 2400, freqEnd: 1200, q: 0.7 });
        break;
      case 'swing':
        this._noise({ dur: 0.2, gain: 0.16, type: 'bandpass', freq: 500 + Math.random() * 300, freqEnd: 1700, q: 1.4 });
        break;
      case 'hit':
        this._noise({ dur: 0.11, gain: 0.3, type: 'lowpass', freq: 900, freqEnd: 200 });
        this._tone({ freq: 150 + Math.random() * 40, freqEnd: 55, type: 'sine', dur: 0.13, gain: 0.28 });
        break;
      case 'skeletonHit':
        this._noise({ dur: 0.07, gain: 0.22, type: 'bandpass', freq: 1900 + Math.random() * 500, q: 1.2 });
        this._tone({ freq: 260 + Math.random() * 80, freqEnd: 120, type: 'square', dur: 0.07, gain: 0.08, filter: { type: 'lowpass', freq: 800 } });
        break;
      case 'skelDeath':
        this._noise({ dur: 0.32, gain: 0.2, type: 'bandpass', freq: 1400, freqEnd: 420, q: 0.8 });
        this._tone({ freq: 220, freqEnd: 70, type: 'sawtooth', dur: 0.3, gain: 0.09, filter: { type: 'lowpass', freq: 600 } });
        this._tone({ freq: 660, freqEnd: 1320, type: 'sine', dur: 0.4, gain: 0.05, delay: 0.05 });
        break;
      case 'pistol':
        this._noise({ dur: 0.28, gain: 0.5, type: 'lowpass', freq: 3200, freqEnd: 300 });
        this._tone({ freq: 180, freqEnd: 45, type: 'sine', dur: 0.2, gain: 0.4 });
        this._noise({ dur: 0.5, gain: 0.12, type: 'bandpass', freq: 900, freqEnd: 400, delay: 0.05 });
        break;
      case 'blunderbuss':
        this._noise({ dur: 0.42, gain: 0.6, type: 'lowpass', freq: 2200, freqEnd: 160 });
        this._tone({ freq: 120, freqEnd: 34, type: 'sine', dur: 0.34, gain: 0.5 });
        this._noise({ dur: 0.8, gain: 0.16, type: 'bandpass', freq: 700, freqEnd: 260, delay: 0.06 });
        break;
      case 'cannon':
        this._noise({ dur: 0.85, gain: 0.9, type: 'lowpass', freq: 1300, freqEnd: 70, q: 1.0 });
        this._tone({ freq: 96, freqEnd: 26, type: 'sine', dur: 0.72, gain: 0.9 });
        this._tone({ freq: 150, freqEnd: 42, type: 'triangle', dur: 0.3, gain: 0.38 });
        this._noise({ dur: 2.0, gain: 0.22, type: 'lowpass', freq: 360, freqEnd: 90, delay: 0.06 });
        break;
      case 'cannonSplash':
        this._noise({ dur: 1.0, gain: 0.5, type: 'bandpass', freq: 950, freqEnd: 170, q: 0.5 });
        this._noise({ dur: 0.42, gain: 0.24, type: 'highpass', freq: 2200, delay: 0.04 });
        this._tone({ freq: 88, freqEnd: 36, type: 'sine', dur: 0.42, gain: 0.36 });
        break;
      case 'reload':
        this._noise({ dur: 0.05, gain: 0.15, type: 'bandpass', freq: 2200, q: 2 });
        this._noise({ dur: 0.06, gain: 0.18, type: 'bandpass', freq: 1400, q: 2, delay: 0.16 });
        this._tone({ freq: 380, freqEnd: 520, type: 'square', dur: 0.045, gain: 0.05, delay: 0.3, filter: { type: 'lowpass', freq: 1200 } });
        break;
      case 'empty':
        this._noise({ dur: 0.04, gain: 0.14, type: 'bandpass', freq: 2600, q: 3 });
        break;
      case 'stepWood':
        this._noise({ dur: 0.07, gain: 0.11 + Math.random() * 0.04, type: 'lowpass', freq: 360 + Math.random() * 120, q: 1.2 });
        break;
      case 'stepSand':
        this._noise({ dur: 0.1, gain: 0.07 + Math.random() * 0.03, type: 'highpass', freq: 1800, q: 0.5, playbackRate: 0.6 });
        break;
      case 'stepWater':
        this._noise({ dur: 0.2, gain: 0.16, type: 'bandpass', freq: 900 + Math.random() * 400, freqEnd: 500, q: 0.8 });
        break;
      case 'jump':
        this._noise({ dur: 0.09, gain: 0.08, type: 'bandpass', freq: 800, q: 0.8 });
        break;
      case 'land':
        this._noise({ dur: 0.1, gain: 0.18, type: 'lowpass', freq: 300 });
        break;
      case 'splash':
        this._noise({ dur: 0.55, gain: 0.3 * (opts.power || 1), type: 'bandpass', freq: 1100, freqEnd: 320, q: 0.6 });
        this._noise({ dur: 0.25, gain: 0.16 * (opts.power || 1), type: 'highpass', freq: 2400, delay: 0.03 });
        break;
      case 'dig':
        this._noise({ dur: 0.16, gain: 0.22, type: 'lowpass', freq: 520, freqEnd: 180, q: 0.8 });
        this._tone({ freq: 95, freqEnd: 50, type: 'sine', dur: 0.14, gain: 0.16 });
        break;
      case 'chestOpen':
        this._tone({ freq: 110, freqEnd: 190, type: 'sawtooth', dur: 0.35, gain: 0.06, filter: { type: 'lowpass', freq: 700 }, });
        this._noise({ dur: 0.3, gain: 0.1, type: 'bandpass', freq: 1000, freqEnd: 1800, delay: 0.05 });
        break;
      case 'pickup':
        this._tone({ freq: 520, freqEnd: 780, type: 'triangle', dur: 0.12, gain: 0.13 });
        break;
      case 'drink':
        this._tone({ freq: 320, freqEnd: 220, type: 'sine', dur: 0.1, gain: 0.16 });
        this._tone({ freq: 280, freqEnd: 200, type: 'sine', dur: 0.1, gain: 0.16, delay: 0.14 });
        this._tone({ freq: 380, freqEnd: 300, type: 'sine', dur: 0.12, gain: 0.16, delay: 0.28 });
        break;
      case 'shipHit':
        this._noise({ dur: 0.5, gain: 0.5, type: 'lowpass', freq: 320, freqEnd: 80 });
        this._tone({ freq: 75, freqEnd: 38, type: 'sine', dur: 0.5, gain: 0.5 });
        this._noise({ dur: 0.25, gain: 0.2, type: 'bandpass', freq: 1300, freqEnd: 700 });
        break;
      case 'creak':
        this._tone({ freq: 70 + Math.random() * 40, freqEnd: 110 + Math.random() * 40, type: 'sawtooth', dur: 0.7, gain: 0.04, attack: 0.2, filter: { type: 'lowpass', freq: 420 } });
        break;
      case 'bell':
        [523, 1046, 1568, 2093].forEach((f, i) => this._tone({ freq: f, type: 'sine', dur: 1.6 - i * 0.25, gain: 0.18 / (i + 1), attack: 0.002 }));
        break;
      case 'bossRoar':
        this._tone({ freq: 85, freqEnd: 42, type: 'sawtooth', dur: 1.5, gain: 0.35, attack: 0.15, filter: { type: 'lowpass', freq: 520, freqEnd: 180, q: 2 } });
        this._tone({ freq: 127, freqEnd: 58, type: 'sawtooth', dur: 1.3, gain: 0.18, attack: 0.2, filter: { type: 'lowpass', freq: 700, freqEnd: 220 } });
        this._noise({ dur: 1.5, gain: 0.26, type: 'bandpass', freq: 320, freqEnd: 140, q: 1.2, attack: 0.15 });
        break;
      case 'bossSlam':
        this._tone({ freq: 64, freqEnd: 28, type: 'sine', dur: 0.7, gain: 0.6 });
        this._noise({ dur: 0.6, gain: 0.4, type: 'lowpass', freq: 400, freqEnd: 90 });
        this._tone({ freq: 190, freqEnd: 60, type: 'sawtooth', dur: 0.3, gain: 0.1, filter: { type: 'lowpass', freq: 600 } });
        break;
      case 'summon':
        this._tone({ freq: 220, freqEnd: 480, type: 'sawtooth', dur: 0.7, gain: 0.1, attack: 0.2, filter: { type: 'lowpass', freq: 900 } });
        this._noise({ dur: 0.9, gain: 0.12, type: 'bandpass', freq: 600, freqEnd: 1600, q: 1.5, attack: 0.3 });
        break;
      case 'keyGet':
        [659, 784, 988, 1319].forEach((f, i) => this._tone({ freq: f, type: 'sine', dur: 0.6, gain: 0.13, delay: i * 0.09 }));
        break;
      case 'death':
        this._tone({ freq: 300, freqEnd: 70, type: 'sawtooth', dur: 1.1, gain: 0.18, filter: { type: 'lowpass', freq: 700, freqEnd: 150 } });
        break;
      case 'hurt':
        this._noise({ dur: 0.16, gain: 0.3, type: 'lowpass', freq: 700, freqEnd: 200 });
        this._tone({ freq: 180, freqEnd: 90, type: 'square', dur: 0.16, gain: 0.12, filter: { type: 'lowpass', freq: 500 } });
        break;
      case 'zap':
        this._tone({ freq: 900, freqEnd: 240, type: 'sawtooth', dur: 0.22, gain: 0.12, filter: { type: 'bandpass', freq: 900, q: 2 } });
        break;
      default:
        this._tone({ freq: 440, type: 'sine', dur: 0.1, gain: 0.1 });
    }
  }

  // -------------------------------------------------------------------------
  // Music
  // -------------------------------------------------------------------------
  setMood(mood) {
    if (mood === this.mood) return;
    this.mood = mood;
    if (!this.ready) return;
    if (this.musicTimer) { clearInterval(this.musicTimer); this.musicTimer = null; }
    if (mood === 'off') return;
    this._startMusic(mood);
  }

  _startMusic(mood) {
    const M = MOODS[mood];
    if (!M) return;
    this.curMood = M;
    this.curMoodName = mood;
    this.stepDur = 60 / M.bpm / M.stepsPerBeat;
    this.stepIndex = 0;
    this.nextStepTime = this.ctx.currentTime + 0.25;
    this.musicTimer = setInterval(() => this._schedule(), 90);
  }

  _schedule() {
    if (!this.ready || !this.curMood) return;
    const ctx = this.ctx;
    // if tab hidden or lag, don't queue huge bursts
    if (this.nextStepTime < ctx.currentTime - 0.5) this.nextStepTime = ctx.currentTime + 0.1;
    let guard = 0;
    while (this.nextStepTime < ctx.currentTime + 0.35 && guard++ < 16) {
      this._playStep(this.stepIndex, this.nextStepTime);
      this.stepIndex++;
      this.nextStepTime += this.stepDur;
    }
  }

  _playStep(i, t) {
    const M = this.curMood;
    const mel = M.melody;
    const m = mel[i % mel.length];
    const dur = this.stepDur;
    const delay = Math.max(0, t - this.ctx.currentTime);
    const dest = this.musicBus;
    if (m) {
      if (M.lead === 'concertina') {
        this._musicNote(m, delay, dur * 1.7, 'sawtooth', 0.075, 1350, dest);
        this._musicNote(m + 0.06, delay, dur * 1.7, 'triangle', 0.05, 2200, dest);
      } else if (M.lead === 'flute') {
        this._musicNote(m, delay, dur * 2.2, 'sine', 0.085, null, dest, 0.03);
        this._musicNote(m, delay, dur * 2.2, 'triangle', 0.025, null, dest, 0.05);
      } else if (M.lead === 'brass') {
        this._musicNote(m, delay, dur * 1.9, 'sawtooth', 0.06, 900, dest, 0.03);
        this._musicNote(m - 12, delay, dur * 1.9, 'square', 0.03, 600, dest, 0.03);
      }
    }
    // Bass
    const bassEvery = M.bassEvery;
    if (i % bassEvery === 0) {
      const bStep = Math.floor(i / bassEvery);
      const b = M.bass[Math.floor(bStep / (M.bassPerBar ? 1 : 1)) % M.bass.length];
      // bass array holds one/two notes per bar; cycle sequentially every bassEvery steps
      const bIndex = Math.floor(i / bassEvery);
      const bn = M.bass[bIndex % M.bass.length];
      void b;
      const len = dur * bassEvery * 0.92;
      this._musicNote(bn + 12, delay, len * 2.2, 'triangle', 0.11, 380, dest, 0.015);
      this._musicNote(bn, delay, len * 2.0, 'sine', 0.1, null, dest, 0.02);
    }
    // Drums
    if (M.drums === 'jig') {
      if (i % 6 === 0) this._perc(delay, 'low');
      if (i % 6 === 3) this._perc(delay, 'low');
      if (i % 3 === 1) this._perc(delay, 'tick');
    } else if (M.drums === 'war') {
      if (i % 4 === 0) this._perc(delay, 'boom');
      if (i % 8 === 6) this._perc(delay, 'boom');
      if (i % 2 === 1) this._perc(delay, 'tick');
    }
  }

  _musicNote(m, delay, dur, type, gain, filterFreq, dest, attack = 0.012) {
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = midi(m);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(gain * 0.72, t + Math.min(dur * 0.4, 0.25) + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + attack);
    let node = osc;
    if (filterFreq) {
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = filterFreq; f.Q.value = 0.7;
      osc.connect(f); node = f;
    }
    node.connect(g);
    g.connect(dest);
    g.connect(this.reverb);
    osc.start(t); osc.stop(t + dur + attack + 0.05);
  }

  _perc(delay, kind) {
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    if (kind === 'low' || kind === 'boom') {
      const osc = ctx.createOscillator(); osc.type = 'sine';
      osc.frequency.setValueAtTime(kind === 'boom' ? 92 : 120, t);
      osc.frequency.exponentialRampToValueAtTime(kind === 'boom' ? 38 : 58, t + 0.22);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(kind === 'boom' ? 0.32 : 0.2, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + (kind === 'boom' ? 0.5 : 0.24));
      osc.connect(g); g.connect(this.musicBus);
      osc.start(t); osc.stop(t + 0.6);
    } else {
      const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 5200; f.Q.value = 1.6;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.055, t + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      src.connect(f); f.connect(g); g.connect(this.musicBus);
      src.start(t, Math.random()); src.stop(t + 0.12);
    }
  }
}
