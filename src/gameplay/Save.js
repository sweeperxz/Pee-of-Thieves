import { deepClone } from '../core/utils.js';
import { applyPreset } from '../graphics/GraphicsPresets.js';

export const SAVE_KEY = 'cursed_seas_save_v1';
export const SETTINGS_KEY = 'cursed_seas_settings_v1';

// Vanity Chest wardrobe: ids match src/ui/UI.js (locked items are excluded here).
export const VANITY_DEFAULT = Object.freeze({
  hair: 'short', beard: 'none', hat: 'none', clothes: 'shirt', tattoos: 'none',
});
export const VANITY_ITEMS = Object.freeze({
  hair: ['short', 'long', 'bun', 'bald', 'curly', 'silver', 'braid'],
  beard: ['none', 'stubble', 'full', 'goatee', 'braids', 'grey'],
  hat: ['none', 'bandana', 'bandana_teal', 'tricorn', 'straw', 'feather'],
  clothes: ['shirt', 'red_sash', 'navy', 'emerald', 'striped'],
  tattoos: ['none', 'anchor', 'skull', 'compass', 'serpent'],
});
export function isValidVanity(cat, id) {
  return Array.isArray(VANITY_ITEMS[cat]) && VANITY_ITEMS[cat].includes(id);
}
export function sanitizeVanity(raw) {
  const out = { ...VANITY_DEFAULT };
  if (!raw || typeof raw !== 'object') return out;
  for (const cat of Object.keys(VANITY_DEFAULT)) {
    if (isValidVanity(cat, raw[cat])) out[cat] = raw[cat];
  }
  return out;
}

export function defaultState() {
  return {
    version: 1,
    createdAt: Date.now(),
    gold: 120,
    ship: {
      upgrades: { sails: 0, hull: 0, rudder: 0, hold: 0 },
      hp: 100,
      x: null, z: null, yaw: 0,
      anchorT: 0,
    },
    player: { hp: 100, rum: 3 },
    skins: { sabre: 'standard', pistol: 'standard', blunderbuss: 'standard' },
    ownedSkins: { sabre: ['standard'], pistol: ['standard'], blunderbuss: ['standard'] },
    vanity: { ...VANITY_DEFAULT },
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
    // Overall preset: low | medium | high | ultra. Graphics keys below follow the HIGH preset.
    quality: 'high',
    resolutionScale: 1.0,       // manual render-scale multiplier 0.5..1.0
    adaptiveResolution: true,   // dynamic render-scale within hysteresis bounds
    shadowQuality: 'high',      // low | medium | high | ultra
    waterQuality: 'high',       // low | medium | high | ultra
    reflectionQuality: 'high',  // low | medium | high | ultra
    antiAliasing: 'smaa',       // off | fxaa | smaa | msaa
    ambientOcclusion: true,     // GTAO
    bloom: true,
    vignette: true,
    textureQuality: 'high',     // low | medium | high | ultra
    particleQuality: 'high',    // low | medium | high | ultra
    vsync: true,
    frameLimit: 0,              // 0 = unlimited; 30 | 60 | 120 (used when vsync is off)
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
      } else if (d[k] === null ? (typeof l[k] === 'number' || typeof l[k] === 'string' || typeof l[k] === 'boolean') : typeof l[k] === typeof d[k]) {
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
    st.vanity = sanitizeVanity(st.vanity);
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
    const merged = { ...d, ...p };
    // Files saved before the 4-preset graphics system only have `quality`; expand it
    // into the per-option fields so an old "low" really means the Low preset.
    if (!('antiAliasing' in p) && !('shadowQuality' in p)) applyPreset(merged, merged.quality);
    return merged;
  } catch (e) { return defaultSettings(); }
}

export function saveSettings(settings) {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) { /* ignore */ }
}
