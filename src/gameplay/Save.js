import { deepClone } from '../core/utils.js';

export const SAVE_KEY = 'cursed_seas_save_v1';
export const SETTINGS_KEY = 'cursed_seas_settings_v1';

export function defaultState() {
  return {
    version: 1,
    createdAt: Date.now(),
    gold: 120,
    ship: {
      upgrades: { sails: 0, hull: 0, rudder: 0, hold: 0 },
      hp: 100,
      x: null, z: null, yaw: 0,
    },
    player: { hp: 100, rum: 3 },
    skins: { sabre: 'standard', pistol: 'standard', blunderbuss: 'standard' },
    ownedSkins: { sabre: ['standard'], pistol: ['standard'], blunderbuss: ['standard'] },
    story: {
      stage: 'wake',
      keys: { rotten: false, ashen: false, temple: false },
      bossesDefeated: {},
      billMet: false,
      introSeen: false,
      endingSeen: false,
    },
    contracts: { offers: [], offersBoardId: null, active: [], completed: 0 },
    discovered: {},
    stats: {
      skeletonsKilled: 0, chestsDug: 0, contractsDone: 0, goldEarned: 0,
      bossesDefeated: 0, deaths: 0, distanceSailed: 0,
    },
    playTime: 0,
    wasOnShip: false,
    lastOutpostId: 'black_sand',
    savedAt: 0,
  };
}

export function defaultSettings() {
  return {
    master: 0.85,
    music: 0.55,
    sfx: 0.9,
    sensitivity: 1.0,
    inversion: false,
    muteMusic: false,
    fov: 74,
    quality: 'high',
  };
}

function mergeDefaults(def, loaded) {
  if (!loaded || typeof loaded !== 'object') return deepClone(def);
  const out = deepClone(def);
  const walk = (d, l) => {
    for (const k of Object.keys(l)) {
      if (l[k] === undefined || l[k] === null) continue;
      if (Array.isArray(l[k])) { d[k] = l[k]; continue; }
      if (typeof l[k] === 'object' && d[k] && typeof d[k] === 'object' && !Array.isArray(d[k])) {
        walk(d[k], l[k]);
      } else if (typeof l[k] === typeof d[k]) {
        d[k] = l[k];
      }
    }
  };
  if (loaded.version === 1) walk(out, loaded);
  return out;
}

export function loadState() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.version !== 1) return null;
    const st = mergeDefaults(defaultState(), parsed);
    // ensure baseline skins are owned
    for (const w of ['sabre', 'pistol', 'blunderbuss']) {
      if (!st.ownedSkins[w]) st.ownedSkins[w] = ['standard'];
      if (!st.ownedSkins[w].includes('standard')) st.ownedSkins[w].push('standard');
      if (!st.ownedSkins[w].includes(st.skins[w])) st.skins[w] = 'standard';
    }
    if (!Array.isArray(st.contracts.active)) st.contracts.active = [];
    if (!Array.isArray(st.contracts.offers)) st.contracts.offers = [];
    return st;
  } catch (e) {
    console.warn('Failed to load save', e);
    return null;
  }
}

export function saveState(state) {
  try {
    state.savedAt = Date.now();
    localStorage.setItem(SAVE_KEY, JSON.stringify(state));
    return true;
  } catch (e) {
    console.warn('Failed to save', e);
    return false;
  }
}

export function clearSave() {
  try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* ignore */ }
}

export function hasSave() {
  try { return !!localStorage.getItem(SAVE_KEY); } catch (e) { return false; }
}

export function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return defaultSettings();
    const p = JSON.parse(raw);
    const d = defaultSettings();
    return { ...d, ...p };
  } catch (e) { return defaultSettings(); }
}

export function saveSettings(settings) {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) { /* ignore */ }
}
