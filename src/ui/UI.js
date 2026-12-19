import * as THREE from 'three';
import {
  clamp, lerp, wrapAngle, normAngle, compassLabel, compassName, formatGold, formatTime, TAU, mulberry32, bearingFromDir,
} from '../core/utils.js';
import { WEAPONS } from '../entities/Weapons.js';
import { STAGE_TITLES, LORD_KEYS, PROLOGUE } from '../gameplay/Story.js';
import { UPGRADES, UPGRADE_BY_ID, upgradeCost, repairCost } from '../gameplay/Upgrades.js';
import { getTextures } from '../world/textures.js';

const TYPE_META = {
  hunt: { icon: '⚔', label: 'Охота', color: '#ff8a7a' },
  treasure: { icon: '🗺', label: 'Клад', color: '#f6d98a' },
  delivery: { icon: '📦', label: 'Доставка', color: '#5fe6da' },
};
const WEAPON_GLYPHS = { sabre: '⚔', pistol: '➤', blunderbuss: '✦' };
const TIPS = [
  'Ветер в борт — самый быстрый ход. При встречном ветре паруса бесполезны: смените галс.',
  'Ром (Q) лечит 45 единиц здоровья. Запас пополняется, когда вы поднимаетесь на борт корабля.',
  'Третий удар сабли в серии — сокрушительный: он бьёт по двум целям сразу.',
  'Попадание в череп из пистоля наносит повышенный урон.',
  'Улучшенный трюм увеличивает золото с добычи и контрактов. Корабельный мастер ждёт на каждом острове.',
  'Если корпус корабля повреждён, почините его у корабельного мастера — иначе рифы добьют.',
  'На доске контрактов всегда есть три предложения: охота, клад и доставка.',
  'Ключи Мертвецов выпадают только с трёх Владык Костей. Без них Могила на Острове Черепа не откроется.',
];
const QUALITY_LABELS = { low: 'Низкое', medium: 'Среднее', high: 'Высокое', ultra: 'Ультра' };
const AA_LABELS = { off: 'Выкл', fxaa: 'FXAA', smaa: 'SMAA', msaa: 'MSAA 4×' };
const FRAME_LIMIT_LABELS = { 0: 'Без ограничения', 30: '30 FPS', 60: '60 FPS', 120: '120 FPS' };
const SETTINGS_TABS = [
  { id: 'controls', glyph: '◎', label: 'Управление и мышь' },
  { id: 'sound', glyph: '♪', label: 'Звук' },
  { id: 'graphics', glyph: '❖', label: 'Графика' },
  { id: 'keys', glyph: '⌨', label: 'Управление (клавиши)' },
];

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function distText(m) {
  if (m == null) return '';
  if (m < 1000) return `${Math.round(m)} м`;
  return `${(m / 1000).toFixed(1)} км`;
}
const COIN = '<span class="coin-icon" style="width:15px;height:15px;flex-basis:15px"></span>';

// ---------------------------------------------------------------------------
// Vanity Chest data (categories, items, preview looks)
// ---------------------------------------------------------------------------
const VANITY_CATS = [
  { id: 'hair', label: 'Причёска' },
  { id: 'beard', label: 'Борода' },
  { id: 'hat', label: 'Шляпа' },
  { id: 'clothes', label: 'Одежда' },
  { id: 'tattoos', label: 'Татуировки' },
];
const VANITY_DEFAULT = { hair: 'short', beard: 'none', hat: 'none', clothes: 'shirt', tattoos: 'none' };
const VANITY_ICON_PATHS = {
  all: '<circle cx="12" cy="8" r="3.6"/><path d="M5 20c.9-3.8 3.6-5.6 7-5.6s6.1 1.8 7 5.6"/>',
  hair: '<path d="M4 13c0-5 3.4-8.2 8-8.2s8 3.2 8 8.2c-1.8-2.2-3.8-3.2-6-3.4-1 .8-3 .8-4 0-2.2.2-4.2 1.2-6 3.4z"/><path d="M7 12.5c-.4 1.8-.2 3 .6 4.2M17 12.5c.4 1.8.2 3-.6 4.2"/>',
  beard: '<path d="M6 6c.2 2 2.4 3.2 6 3.2S17.8 8 18 6M5.2 10.5c0 5 2.8 9.2 6.8 9.2s6.8-4.2 6.8-9.2c-1.8 1.8-4 2.8-6.8 2.8s-5-1-6.8-2.8z"/>',
  hat: '<path d="M3 16.4c3-1.9 6-2.8 9-2.8s6 .9 9 2.8c-2.2 1.1-5.2 1.7-9 1.7s-6.8-.6-9-1.7z"/><path d="M8 14.2 10.2 7h3.6L16 14.2"/>',
  clothes: '<path d="M9 4.2 12 6l3-1.8 4.8 2.8-1.8 3.8L15.5 10v9.4h-7V10L6 10.8 4.2 7z"/>',
  tattoos: '<circle cx="12" cy="5" r="2"/><path d="M12 7v12.4M7.4 11.2h9.2M4.4 15c.9 3 3.8 5 7.6 5s6.7-2 7.6-5"/>',
  random: '<rect x="4" y="4" width="16" height="16" rx="3.4"/><circle cx="8.6" cy="8.6" r="1.15" fill="currentColor" stroke="none"/><circle cx="15.4" cy="15.4" r="1.15" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.15" fill="currentColor" stroke="none"/>',
  lock: '<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7.4a4 4 0 0 1 8 0V10"/>',
  nail: '<path d="M9 4.2 12 6l3-1.8 4.8 2.8-1.8 3.8L15.5 10v9.4h-7V10L6 10.8 4.2 7z"/>',
};
function vanityIcon(name) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${VANITY_ICON_PATHS[name] || VANITY_ICON_PATHS.all}</svg>`;
}
const VANITY_ITEMS = {
  hair: [
    { id: 'short', name: 'Бриолин и ветер', desc: 'Короткая стрижка, не боящаяся солёных брызг.', glyph: 'hair', color: '#3b2a1e', look: { type: 'short', color: '#3b2a1e' } },
    { id: 'long', name: 'Косматая грива', desc: 'Волосы до плеч — как у настоящего морского волка.', glyph: 'hair', color: '#2e2118', look: { type: 'long', color: '#2e2118' } },
    { id: 'bun', name: 'Пучок боцмана', desc: 'Собраны на затылке, чтобы не лезли в глаза в абордаже.', glyph: 'hair', color: '#5a3b22', look: { type: 'bun', color: '#5a3b22' } },
    { id: 'bald', name: 'Лысина солёного пса', desc: 'Никаких лишних волос на палубе.', glyph: 'hair', color: '#c98f66', look: { type: 'none' } },
    { id: 'curly', name: 'Медные кудри', desc: 'Рыжие кудри — примета удачи... или мишень для врагов.', glyph: 'hair', color: '#a8502a', look: { type: 'curly', color: '#a8502a' } },
    { id: 'silver', name: 'Пепельные пряди', desc: 'Серебро прожитых штормов.', glyph: 'hair', color: '#b9c0c4', look: { type: 'long', color: '#b9c0c4' } },
    { id: 'braid', name: 'Пиратская коса', desc: 'Коса с медным кольцом — гордость старого боцмана.', glyph: 'hair', color: '#2c1e14', look: { type: 'braid', color: '#2c1e14' } },
  ],
  beard: [
    { id: 'none', name: 'Чистый подбородок', desc: 'Гладко выбрит перед выходом в море.', glyph: 'beard', color: '#c98f66', look: { type: 'none' } },
    { id: 'stubble', name: 'Щетина моряка', desc: 'Три дня в море без бритвы.', glyph: 'beard', color: '#4a3527', look: { type: 'stubble', color: '#4a3527' } },
    { id: 'full', name: 'Окладистая борода', desc: 'Густая борода, в которой гуляет ветер.', glyph: 'beard', color: '#3a2819', look: { type: 'full', color: '#3a2819' } },
    { id: 'goatee', name: 'Козлиная бородка', desc: 'Остроконечная бородка для коварного вида.', glyph: 'beard', color: '#2c1e14', look: { type: 'goatee', color: '#2c1e14' } },
    { id: 'braids', name: 'Двойная коса', desc: 'Борода заплетена в две косы с золотыми кольцами.', glyph: 'beard', color: '#5a3b22', look: { type: 'braids', color: '#5a3b22' } },
    { id: 'grey', name: 'Седой патриарх', desc: 'Седые усы и борода — признак пережитых штормов.', glyph: 'beard', color: '#c2c7c9', look: { type: 'full', color: '#c2c7c9' } },
  ],
  hat: [
    { id: 'none', name: 'Непокрытая голова', desc: 'Ветер в волосах — что ещё нужно пирату?', glyph: 'hat', color: '#c98f66', look: { type: 'none' } },
    { id: 'bandana', name: 'Красная бандана', desc: 'Красная косынка, повязанная узлом на затылке.', glyph: 'hat', color: '#9b2f25', look: { type: 'bandana', color: '#9b2f25' } },
    { id: 'bandana_teal', name: 'Бирюзовая бандана', desc: 'Цвет глубин — в тон проклятым морям.', glyph: 'hat', color: '#1f7a78', look: { type: 'bandana', color: '#1f7a78' } },
    { id: 'tricorn', name: 'Треуголка капитана', desc: 'Потёртая треуголка с золотой окантовкой.', glyph: 'hat', color: '#2c2420', look: { type: 'tricorn', color: '#2c2420' } },
    { id: 'straw', name: 'Соломенная шляпа', desc: 'Лёгкая шляпа для солнечных островов.', glyph: 'hat', color: '#c9a86a', look: { type: 'straw', color: '#c9a86a' } },
    { id: 'feather', name: 'Шляпа с пером', desc: 'Широкополая шляпа с пёстрым пером.', glyph: 'hat', color: '#3b2a22', look: { type: 'feather', color: '#3b2a22', feather: '#d8573a' } },
    { id: 'admiral', name: 'Адмиральская треуголка', desc: 'Легендарный головной убор. Скоро в продаже.', glyph: 'hat', color: '#141a20', locked: true, look: { type: 'tricorn', color: '#141a20', feather: '#e8c26a' } },
  ],
  clothes: [
    { id: 'shirt', name: 'Походная рубаха', desc: 'Кремовая рубаха, тёмный жилет и алый кушак.', glyph: 'clothes', color: '#e4d6b8', look: { shirt: '#e4d6b8', vest: '#2a2420', sash: '#8a2c22' } },
    { id: 'red_sash', name: 'Кушак бывалого пирата', desc: 'Широкий алый кушак и тёмный жилет.', glyph: 'clothes', color: '#b5332a', look: { shirt: '#ecdfc4', vest: '#1f1b18', sash: '#b5332a' } },
    { id: 'navy', name: 'Морской синий кафтан', desc: 'Синий кафтан с медными пуговицами.', glyph: 'clothes', color: '#1d3b5c', look: { shirt: '#d9d2c0', vest: '#16283a', sash: '#c49a3e', coat: '#1d3b5c' } },
    { id: 'emerald', name: 'Изумрудный жилет', desc: 'Жилет цвета глубоких вод и белая рубаха.', glyph: 'clothes', color: '#1e5a4a', look: { shirt: '#efe6d0', vest: '#1e5a4a', sash: '#c49a3e' } },
    { id: 'striped', name: 'Полосатая роба', desc: 'Роба в сине-белую полоску — как у юнги.', glyph: 'clothes', color: '#3b5f86', look: { shirt: '#d8e2e6', vest: '#2b3a4f', sash: '#7a2c20' } },
    { id: 'captain', name: 'Капитанский сюртук', desc: 'Бордовый сюртук с золотом. Скоро в продаже.', glyph: 'clothes', color: '#6d1f24', locked: true, look: { shirt: '#efe6d0', vest: '#5a1e22', sash: '#c49a3e', coat: '#6d1f24' } },
  ],
  tattoos: [
    { id: 'none', name: 'Без татуировок', desc: 'Чистая кожа — пока что.', glyph: 'tattoos', color: '#c98f66', look: { type: 'none' } },
    { id: 'anchor', name: 'Якорь на предплечье', desc: 'Якорь — символ дома, который всегда с тобой.', glyph: 'tattoos', color: '#2c2a33', look: { type: 'anchor' } },
    { id: 'skull', name: 'Череп с саблей', desc: 'Напоминание, что жизнь пирата коротка.', glyph: 'tattoos', color: '#2c2a33', look: { type: 'skull' } },
    { id: 'compass', name: 'Компас на шее', desc: 'Даже в тумане указывает, где юг.', glyph: 'tattoos', color: '#2c2a33', look: { type: 'compass' } },
    { id: 'serpent', name: 'Морской змей', desc: 'Змей обвивает руку — знак удачи в бою.', glyph: 'tattoos', color: '#2c2a33', look: { type: 'serpent' } },
    { id: 'stripes', name: 'Полосы глубин', desc: 'Три полосы цвета морской пучины. Скоро в продаже.', glyph: 'tattoos', color: '#2c2a33', locked: true, look: { type: 'stripes' } },
  ],
};
const VANITY_BY_ID = new Map();
for (const cat of VANITY_CATS) for (const it of VANITY_ITEMS[cat.id]) VANITY_BY_ID.set(`${cat.id}:${it.id}`, it);
function vanityItem(cat, id) {
  return VANITY_BY_ID.get(`${cat}:${id}`) || VANITY_BY_ID.get(`${cat}:${VANITY_DEFAULT[cat]}`) || VANITY_ITEMS[cat][0];
}

export class UI {
  constructor(game) {
    this.game = game;
    this.$ = (id) => document.getElementById(id);
    this.currentScreen = 'loading';
    this.currentPanel = null;
    this.panelData = {};
    this.armoryTab = 0;
    this.settingsTab = 'graphics';

    // dom refs
    this.hud = this.$('hud');
    this.panel = this.$('panel');
    this.panelCard = this.$('panel-card');
    this.compCanvas = this.$('compass-canvas');
    this.compCtx = this.compCanvas.getContext('2d');
    this.hint = this.$('hint');
    this.bannerEl = this.$('banner');
    this.toasts = this.$('toasts');
    this.dialogue = this.$('dialogue');
    this.markersLayer = this.$('markers');
    this.enemyPlatesLayer = this.$('enemy-plates');
    this.panelBody = this.$('panel-body');
    this.panelFoot = this.$('panel-foot');

    // state
    this._gold = 0; this._goldInit = false;
    this._rumCount = -1;
    this._keysSig = '';
    this._contractsSig = '';
    this._weaponSlot = -1;
    this._hintVisible = false;
    this._markers = new Map();
    this._plates = new Map();
    this._dialogue = null;
    this._bannerBusy = false;
    this._bannerQueue = [];
    this._hitT = 0;
    this._compassDpr = Math.min(2, window.devicePixelRatio || 1);
    this._v = { x: 0, y: 0, z: 0 };
    this._proj = { x: 0, y: 0, front: false };
    this._lastRumStr = '';
    this._bossName = null;
    this._objIcon = null;
    this._fadeCbs = [];
    this._vanity = null;
    this._vanityDisposed = true;
    this._defeatTimer = 0;
    this._uwOn = false;
    this._curseShown = -1;

    // prologue state
    this.prologueStep = 0;

    this._bindStatic();
    this._initCompassCanvas();
    window.addEventListener('resize', () => this._initCompassCanvas());
  }

  // =========================================================================
  // Static bindings
  // =========================================================================
  _bindStatic() {
    const g = this.game;
    this.$('btn-continue').addEventListener('click', () => g.continueGame());
    this.$('btn-new').addEventListener('click', () => g.requestNewGame());
    this.$('btn-settings').addEventListener('click', () => this.openPanel('settings', { from: 'menu' }));
    this.$('btn-controls').addEventListener('click', () => this.openPanel('controls', { from: 'menu' }));
    this.$('btn-about').addEventListener('click', () => this.openPanel('about', { from: 'menu' }));

    this.$('btn-prologue-next').addEventListener('click', () => this.advancePrologue());
    this.$('btn-prologue-skip').addEventListener('click', () => g.onPrologueDone(true));

    this.$('btn-respawn').addEventListener('click', () => g.respawnFromDeath());
    this.$('btn-ferry-fine')?.addEventListener('click', () => g.respawnFromDeath());
    this.$('btn-ending-continue').addEventListener('click', () => g.dismissEnding());

    this.$('panel-close').addEventListener('click', () => g.closePanel());
    this.panel.addEventListener('mousedown', (e) => { if (e.target === this.panel && this.currentPanel !== 'pause') g.closePanel(); });

    this.dialogue.addEventListener('click', () => this.advanceDialogue());

    this.panelCard.addEventListener('click', (e) => {
      const el = e.target.closest('[data-action]');
      if (!el || el.disabled) return;
      this._handleAction(el.dataset.action, el.dataset);
    });
    this.panelCard.addEventListener('input', (e) => {
      const el = e.target.closest('[data-setting]');
      if (!el) return;
      this._handleSetting(el);
    });
    this.panelCard.addEventListener('change', (e) => {
      const el = e.target.closest('[data-setting]');
      if (!el) return;
      this._handleSetting(el);
    });
  }

  _handleAction(action, ds) {
    const g = this.game;
    switch (action) {
      case 'close': g.closePanel(); break;
      case 'accept-offer': g.acceptContractOffer(ds.id); break;
      case 'ask-abandon': {
        const c = g.contracts.active.find(x => x.id === ds.id);
        if (!c) break;
        this.openPanel('confirm', {
          kind: 'abandon', id: c.id, icon: '📜', kicker: 'Контракт', title: 'Отказаться от контракта?',
          text: `Вы действительно хотите разорвать контракт «${esc(c.title)}»? Прогресс будет потерян.`,
          yes: 'Разорвать контракт', danger: true, fromPanel: 'journal', from: g.isPaused ? 'pause' : undefined,
        });
        break;
      }
      case 'confirm-yes': this._confirmYes(); break;
      case 'confirm-no': this._confirmNo(); break;
      case 'buy-upgrade': g.buyUpgrade(ds.id); break;
      case 'repair-ship': g.repairShip(); break;
      case 'armory-tab': this.armoryTab = clamp(parseInt(ds.idx, 10) || 0, 0, WEAPONS.length - 1); this.renderPanel(); break;
      case 'buy-skin': g.buySkin(ds.weapon, ds.skin); break;
      case 'equip-skin': g.equipSkin(ds.weapon, ds.skin); break;
      case 'vanity-tab': this._vanityTab(ds.id); break;
      case 'vanity-item': this._vanitySelect(ds.cat, ds.id); break;
      case 'vanity-equip': this._vanityEquip(); break;
      case 'vanity-random': this._vanityRandom(); break;
      case 'vanity-page': {
        const grid = this.$('vanity-grid');
        if (grid) grid.scrollBy({ top: (parseInt(ds.dir, 10) || 1) * Math.max(80, grid.clientHeight * 0.85), behavior: 'smooth' });
        break;
      }
      case 'pause-resume': g.closePanel(); break;
      case 'pause-journal': this.openPanel('journal', { from: 'pause' }); break;
      case 'pause-map': this.openPanel('map', { from: 'pause' }); break;
      case 'pause-settings': this.openPanel('settings', { from: 'pause' }); break;
      case 'pause-controls': this.openPanel('controls', { from: 'pause' }); break;
      case 'pause-menu': this.openPanel('confirm', {
        kind: 'exitToMenu', icon: '⚓', kicker: 'Главное меню', title: 'Покинуть корабль?',
        text: 'Прогресс будет сохранён. Вы сможете продолжить плавание с этого места.', yes: 'Выйти в меню', danger: true, fromPanel: 'pause', from: 'pause',
      }); break;
      case 'back': this._goBack(); break;
      case 'reset-settings': g.resetSettings(); this.renderPanel(); break;
      case 'settings-tab':
        this.settingsTab = ds.id || 'controls';
        this.renderPanel();
        break;
      case 'auto-graphics': {
        const hasMethod = typeof g.autoDetectGraphics === 'function';
        const res = g.autoDetectGraphics?.();
        this.renderPanel();
        if (!hasMethod) {
          const info = { ...(g.getGraphicsInfo?.() || {}), ...(res && typeof res === 'object' ? res : {}) };
          const recRaw = typeof res === 'string' ? res : (info.recommended || info.preset || g.settings.quality);
          const recKey = typeof recRaw === 'string' ? recRaw : g.settings.quality;
          const recLabel = QUALITY_LABELS[recKey] || recKey;
          const gpu = info.gpu ? ` · GPU: ${esc(info.gpu)}` : '';
          this.toast('Автоподбор графики', `Рекомендовано: <b>${esc(recLabel)}</b>${gpu}`, { icon: '⚙', type: 'teal' });
        }
        break;
      }
      case 'reset-graphics':
        g.resetGraphicsSettings?.();
        this.renderPanel();
        break;
      default: break;
    }
  }

  _confirmYes() {
    const d = this.panelData;
    const g = this.game;
    if (d.kind === 'newGame') { g.startNewGame(); }
    else if (d.kind === 'abandon') {
      g.abandonContract(d.id);
      this.openPanel('journal', { from: d.from });
    } else if (d.kind === 'exitToMenu') {
      this.currentPanel = null;
      g.returnToMenu();
    }
  }

  _confirmNo() {
    const d = this.panelData;
    if (d.kind === 'abandon') this.openPanel('journal', { from: d.from });
    else if (d.kind === 'exitToMenu') this.openPanel('pause');
    else if (d.kind === 'newGame' && d.fromPanel) this.openPanel(d.fromPanel, { from: d.from });
    else { this.currentPanel = null; this.panel.classList.add('hidden'); g_onMenu(this); }
  }

  _goBack() {
    const d = this.panelData;
    if (d.from === 'pause') { this.openPanel('pause'); return; }
    this.closePanel();
  }

  _handleSetting(el) {
    const g = this.game;
    const key = el.dataset.setting;
    let val;
    if (el.type === 'checkbox') val = el.checked;
    else if (el.type === 'range' || el.type === 'number') val = parseFloat(el.value);
    else if (key === 'frameLimit') val = parseInt(el.value, 10) || 0;
    else val = el.value;
    g.settings[key] = val;
    if (el.type === 'range') {
      const min = parseFloat(el.min || 0), max = parseFloat(el.max || 1);
      const pct = clamp((val - min) / Math.max(1e-6, max - min), 0, 1) * 100;
      el.style.setProperty('--fill', `${pct}%`);
      const valEl = el.closest('.set-control')?.querySelector('.set-val');
      if (valEl) {
        const fmt = el.dataset.fmt;
        valEl.textContent = fmt === 'pct' ? `${Math.round(val * 100)}%` : (fmt === 'x' ? `${Number(val).toFixed(2)}×` : `${Math.round(val)}°`);
      }
    }
    g.applySettings(true);
    if (key === 'quality') this.renderPanel();
  }

  // =========================================================================
  // Screens
  // =========================================================================
  setScreen(name) {
    const prev = this.currentScreen;
    this.currentScreen = name;
    const ids = { loading: 'screen-loading', menu: 'screen-menu', prologue: 'screen-prologue', game: null, dead: 'screen-dead', ending: 'screen-ending' };
    for (const [k, id] of Object.entries(ids)) {
      if (!id) continue;
      const el = this.$(id);
      if (!el) continue;
      el.classList.toggle('hidden', k !== name || k === 'loading');
    }
    if (name !== 'loading') { const l = this.$('screen-loading'); l.classList.add('hidden'); l.classList.remove('fade-out'); }
    this.hud.classList.toggle('soft-hide', name !== 'game');
    this.hud.classList.toggle('hidden', name !== 'game');
    if (name !== 'game') {
      this.hideHint(); this.hideDialogue();
      this.clearMarkers(); this._clearPlates();
      this._setOverlays(0, false, false);
      this.hideDefeat();
      this.enemyPlatesLayer?.classList.add('hidden');
      if (prev === 'game') this._disposeVanity();
    } else {
      this.enemyPlatesLayer?.classList.toggle('hidden', !!this.currentPanel);
    }
    if (name === 'menu') { this.hideBanner(); }
  }

  setLoading(pct, text) {
    const fill = this.$('loading-bar-fill');
    if (fill) fill.style.width = `${clamp(pct, 0, 100)}%`;
    if (text) this.$('loading-status').textContent = text;
  }
  hideLoading() {
    const l = this.$('screen-loading');
    l.classList.add('fade-out');
    setTimeout(() => l.classList.add('hidden'), 750);
  }

  showMenu() {
    this.setScreen('menu');
    const info = this.game.getMenuInfo();
    const btn = this.$('btn-continue');
    const infoEl = this.$('continue-info');
    const saveEl = this.$('menu-save-info');
    if (info.hasSave) {
      btn.disabled = false; btn.classList.remove('disabled');
      infoEl.textContent = `${formatGold(info.gold)} зол. · ${formatTime(info.playTime)}`;
      saveEl.innerHTML = `
        <div class="menu-save-row"><span>Глава</span><b>${esc(STAGE_TITLES[info.stage] || '—')}</b></div>
        <div class="menu-save-row"><span>Золото</span><b>${formatGold(info.gold)}</b></div>
        <div class="menu-save-row"><span>Ключи Мертвецов</span><b>${info.keys} / 3</b></div>
        <div class="menu-save-row"><span>Контрактов выполнено</span><b>${info.contractsDone}</b></div>
        <div class="menu-save-row"><span>Время в плавании</span><b>${formatTime(info.playTime)}</b></div>`;
    } else {
      btn.disabled = true; btn.classList.add('disabled');
      infoEl.textContent = 'нет сохранения';
      saveEl.innerHTML = 'Сохранений пока нет. Начните новое плавание — <b>«Морская Швабра»</b> уже ждёт у пирса Чёрной Отмели!';
    }
  }

  hideMenu() { this.$('screen-menu').classList.add('hidden'); }

  startPrologue() {
    this.prologueStep = 0;
    this.$('screen-prologue').classList.remove('hidden');
    this.renderPrologue();
  }
  renderPrologue() {
    const step = PROLOGUE[this.prologueStep];
    const total = PROLOGUE.length;
    const dots = PROLOGUE.map((_, i) => `<i class="${i === this.prologueStep ? 'on' : ''}"></i>`).join('');
    this.$('prologue-dots').innerHTML = dots;
    this.$('prologue-title').textContent = step.title;
    const txt = this.$('prologue-text');
    txt.innerHTML = step.html;
    txt.classList.remove('step-anim'); void txt.offsetWidth; txt.classList.add('step-anim');
    this.$('btn-prologue-next').innerHTML = (this.prologueStep >= total - 1 ? 'Начать плавание' : 'Далее') + ' <span class="btn-glyph">➤</span>';
  }
  advancePrologue() {
    this.prologueStep++;
    if (this.prologueStep >= PROLOGUE.length) {
      this.hidePrologue();
      this.game.onPrologueDone(false);
    } else this.renderPrologue();
  }
  hidePrologue() { this.$('screen-prologue').classList.add('hidden'); }

  showDead(info) {
    this.setScreen('dead');
    this.$('dead-stats').innerHTML = `
      <div class="end-stat"><b>${info.kills}</b><span>Скелетов повержено</span></div>
      <div class="end-stat"><b>${formatGold(info.gold)}</b><span>Золота при вас</span></div>
      <div class="end-stat"><b>${info.stageTitle}</b><span>Текущая глава</span></div>`;
    const isl = info.island;
    if (isl) this.$('dead-text').textContent = `Море оказалось сильнее… Но Дух боцмана Билла не отпустит капитана «Морской Швабры» так просто. Вы очнётесь на форпосте «${isl.name}» — корабль уже ждёт у пирса.`;
  }
  hideDead() { this.$('screen-dead').classList.add('hidden'); }

  showEnding(stats) {
    this.setScreen('ending');
    const st = stats;
    this.$('ending-stats').innerHTML = `
      <div class="end-stat"><b>${st.kills}</b><span>Скелетов повержено</span></div>
      <div class="end-stat"><b>${st.bosses}</b><span>Владык и Адмирал</span></div>
      <div class="end-stat"><b>${st.contracts}</b><span>Контрактов выполнено</span></div>
      <div class="end-stat"><b>${formatGold(st.goldEarned)}</b><span>Всего добыто золота</span></div>
      <div class="end-stat"><b>${st.chests}</b><span>Сундуков выкопано</span></div>
      <div class="end-stat"><b>${formatTime(st.playTime)}</b><span>Время в плавании</span></div>`;
  }
  hideEnding() { this.$('screen-ending').classList.add('hidden'); }

  fadeThrough(cb) {
    const f = this.$('fade');
    f.classList.add('on');
    setTimeout(() => {
      try { cb(); } catch (e) { console.error(e); }
      setTimeout(() => f.classList.remove('on'), 80);
    }, 580);
  }
  hideFade() { this.$('fade').classList.remove('on'); }

  // =========================================================================
  // Panels
  // =========================================================================
  openPanel(name, data = {}) {
    const prev = this.currentPanel;
    if (prev === 'vanity' && name !== 'vanity') this._disposeVanity();
    if (name === 'confirm' && data.fromPanel === undefined && prev && prev !== 'confirm') data.fromPanel = prev;
    this.panelData = data;
    this.currentPanel = name;
    this.panel.dataset.panel = name;
    if (name === 'settings') {
      this.settingsTab = data.from === 'pause' ? 'controls' : 'graphics';
    }
    this.renderPanel();
    this.panel.classList.remove('hidden');
    this.hud.classList.add('dimmed');
    this.markersLayer.classList.add('hidden');
    this.enemyPlatesLayer?.classList.add('hidden');
    this.hideHint();
    this.armoryTab = Math.min(this.armoryTab, WEAPONS.length - 1);
    this.game.onPanelOpened?.(name);
  }

  closePanel() {
    if (!this.currentPanel) return;
    const name = this.currentPanel;
    if (name === 'vanity') this._disposeVanity();
    this.currentPanel = null;
    this.panelData = {};
    this.panel.classList.add('hidden');
    this.hud.classList.remove('dimmed');
    this.markersLayer.classList.remove('hidden');
    this.enemyPlatesLayer?.classList.toggle('hidden', this.currentScreen !== 'game');
    this.game.onPanelClosed?.(name);
  }

  renderPanel() {
    const name = this.currentPanel;
    if (!name) return;
    const g = this.game;
    let head = { icon: '✦', kicker: '', title: '' };
    let body = '', foot = '';
    if (name === 'board') ({ head, body, foot } = this._renderBoard(this.panelData));
    else if (name === 'journal') ({ head, body, foot } = this._renderJournal());
    else if (name === 'shipwright') ({ head, body, foot } = this._renderShipwright());
    else if (name === 'armory') ({ head, body, foot } = this._renderArmory());
    else if (name === 'map') ({ head, body, foot } = this._renderMap());
    else if (name === 'vanity') ({ head, body, foot } = this._renderVanity());
    else if (name === 'barrel') ({ head, body, foot } = this._renderBarrel(this.panelData));
    else if (name === 'pause') ({ head, body, foot } = this._renderPause());
    else if (name === 'settings') ({ head, body, foot } = this._renderSettings());
    else if (name === 'controls') ({ head, body, foot } = this._renderControls());
    else if (name === 'about') ({ head, body, foot } = this._renderAbout());
    else if (name === 'confirm') ({ head, body, foot } = this._renderConfirm(this.panelData));
    this.$('panel-icon').textContent = head.icon;
    this.$('panel-kicker').textContent = head.kicker;
    this.$('panel-title').textContent = head.title;
    this.panelBody.innerHTML = body;
    this.panelFoot.innerHTML = foot;
    this.panelBody.scrollTop = 0;
    if (name === 'map') this.drawMap();
    if (name === 'vanity') this._mountVanity();
  }

  // ---------------- Board ----------------
  _renderBoard(data) {
    const g = this.game;
    const isl = data.island || g.world.getStartIsland();
    const c = g.contracts;
    const offers = c.offers;
    const active = c.active;
    const gold = g.state.gold;
    const full = active.length >= 3;

    let offersHtml = '';
    if (!offers.length) {
      offersHtml = `<div class="empty-note">Все контракты с этой доски уже взяты. Загляните позже или проверьте другие доски на островах.</div>`;
    } else {
      for (const o of offers) {
        const meta = TYPE_META[o.type] || TYPE_META.hunt;
        const target = g.world.getIslandById(o.targetIslandId);
        let tags = `<span class="tag">${esc(target ? target.name : '')}</span>`;
        if (o.type === 'hunt') tags += `<span class="tag red">Скелетов: ${o.count}</span>`;
        if (o.type === 'treasure') tags += `<span class="tag gold">Сундук с золотом</span>`;
        if (o.type === 'delivery') {
          const from = g.world.getIslandById(o.fromBoardId);
          tags = `<span class="tag teal">${esc(from ? from.name : '')} → ${esc(target ? target.name : '')}</span>`;
        }
        offersHtml += `
          <div class="offer">
            <div class="offer-icon ${o.type}">${meta.icon}</div>
            <div class="offer-body">
              <div class="offer-top">
                <span class="offer-type">${meta.label} · ${esc(target ? target.epithet || target.name : '')}</span>
                <span class="offer-reward">${COIN}${formatGold(o.reward)}</span>
              </div>
              <div class="offer-title">${esc(o.title)}</div>
              <div class="offer-desc">${esc(o.desc)}</div>
              <div class="offer-foot">
                <div class="offer-tags">${tags}</div>
                <button class="btn btn-primary btn-sm" data-action="accept-offer" data-id="${esc(o.id)}" ${full ? 'disabled' : ''}>${full ? 'Максимум активных' : 'Взять контракт'}</button>
              </div>
            </div>
          </div>`;
      }
    }

    let activeHtml = '';
    if (!active.length) {
      activeHtml = `<div class="empty-note">Активных контрактов нет. Возьмите один слева — метка и луч укажут цель.</div>`;
    } else {
      for (const a of active) {
        const meta = TYPE_META[a.type] || TYPE_META.hunt;
        let frac = 0;
        if (a.type === 'hunt') frac = a.progress / a.count;
        else if (a.type === 'delivery') frac = a.stage === 1 ? 0.5 : 0.05;
        else frac = 0.35;
        activeHtml += `
          <div class="active-card">
            <div class="ac-top">
              <div class="ac-title">${meta.icon} ${esc(a.title)}</div>
              <button class="icon-btn" title="Разорвать контракт" data-action="ask-abandon" data-id="${esc(a.id)}">✕</button>
            </div>
            <div class="ac-prog">${esc(c.progressText(a))}</div>
            <div class="progress-line ${a.type === 'delivery' ? 'teal' : a.type === 'hunt' ? 'red' : ''}"><i style="width:${Math.round(clamp(frac, 0.04, 1) * 100)}%"></i></div>
            <div class="ac-foot" style="margin-top:8px"><span class="faint" style="font-size:11.5px">Награда</span><span class="offer-reward" style="font-size:16px">${COIN}${formatGold(a.reward)}</span></div>
          </div>`;
      }
    }

    const body = `
      <div class="board-grid">
        <div>
          <div class="section-title">Предложения доски <span class="count">${offers.length}</span></div>
          ${offersHtml}
        </div>
        <div>
          <div class="section-title">Активные контракты <span class="count">${active.length} / 3</span></div>
          <div class="active-list">${activeHtml}</div>
        </div>
      </div>`;
    const foot = `
      <div class="foot-gold">${COIN}${formatGold(gold)}</div>
      <div class="foot-actions">
        <span class="foot-note">Засчитываются только подвиги, совершённые вами</span>
        <button class="btn btn-ghost btn-sm" data-action="close">Закрыть</button>
      </div>`;
    return { head: { icon: '📜', kicker: `Доска контрактов · ${isl.name}`, title: 'Морской совет' }, body, foot };
  }

  // ---------------- Journal ----------------
  _renderJournal() {
    const g = this.game;
    const st = g.state;
    const story = g.story;
    const stage = story.stage;
    const keys = story.s.keys;
    const kc = story.keysCount();

    const steps = [
      { id: 'wake', icon: '👻', title: 'Пробуждение', text: 'Поговорите с Духом боцмана Биллом на Чёрной Отмели.', done: story.s.billMet || stage !== 'wake' },
      { id: 'keys', icon: '🗝', title: 'Три ключа', text: 'Одолейте трёх Владык Костей и заберите их Ключи Мертвецов.', done: kc >= 3 },
      { id: 'tomb', icon: '💀', title: 'Могила Костяного Когтя', text: 'Откройте Могилу в каменном черепе на Острове Черепа.', done: stage === 'final' || stage === 'free' },
      { id: 'final', icon: '☠', title: 'Адмирал Костяной Коготь', text: 'Победите Адмирала в решающем бою.', done: stage === 'free' },
      { id: 'free', icon: '🧭', title: 'Свободные моря', text: 'Проклятые моря свободны. Исследуйте острова и берите контракты.', done: false },
    ];
    const curIdx = steps.findIndex(s => s.id === stage);
    const stepsHtml = steps.map((s, i) => {
      const isCurrent = i === curIdx || (stage === 'free' && s.id === 'free');
      const cls = s.done ? 'done' : (isCurrent ? 'current' : '');
      return `<div class="jstep ${cls}">
        <div class="js-ico">${s.done ? '✓' : (isCurrent ? s.icon : '·')}</div>
        <div><div class="js-title">${esc(s.title)}</div><div class="js-text">${esc(s.text)}</div></div>
      </div>`;
    }).join('');

    const keysHtml = LORD_KEYS.map(k => {
      const isl = g.world.getIslandById(k.islandId);
      const owned = !!keys[k.id];
      return `<div class="key-big ${owned ? 'owned' : ''}" style="--kc:${k.color}">
        <div class="kb-glyph">${owned ? '🗝' : '•'}</div>
        <div class="kb-name">${esc(k.keyName)}</div>
        <div class="kb-sub">${owned ? 'Получен' : esc(isl ? isl.boss.name : '')}</div>
      </div>`;
    }).join('');

    let activeHtml = '';
    if (!g.contracts.active.length) activeHtml = `<div class="empty-note">Активных контрактов нет. Доска контрактов ждёт на площади любого острова.</div>`;
    else {
      for (const a of g.contracts.active) {
        const meta = TYPE_META[a.type] || TYPE_META.hunt;
        activeHtml += `<div class="active-card">
          <div class="ac-top"><div class="ac-title">${meta.icon} ${esc(a.title)}</div>
          <button class="icon-btn" title="Разорвать контракт" data-action="ask-abandon" data-id="${esc(a.id)}">✕</button></div>
          <div class="ac-prog">${esc(g.contracts.progressText(a))}</div>
        </div>`;
      }
    }

    const stats = st.stats;
    const statItems = [
      ['Скелетов повержено', formatGold(stats.skeletonsKilled)],
      ['Сундуков выкопано', formatGold(stats.chestsDug)],
      ['Контрактов выполнено', formatGold(stats.contractsDone)],
      ['Владык побеждено', `${stats.bossesDefeated} / 4`],
      ['Золота добыто', formatGold(stats.goldEarned)],
      ['Пройдено миль', (stats.distanceSailed / 1852).toFixed(1)],
      ['Смертей', stats.deaths],
      ['Время в плавании', formatTime(st.playTime)],
      ['Золота в трюме', formatGold(st.gold)],
    ];
    const statsHtml = statItems.map(([label, val]) => `<div class="stat-box"><b>${val}</b><span>${label}</span></div>`).join('');

    const body = `
      <div class="journal-grid">
        <div>
          <div class="section-title">Путь капитана <span class="count">${esc(STAGE_TITLES[stage] || '')}</span></div>
          <div class="journey">${stepsHtml}</div>
          <div class="section-title">Ключи Мертвецов <span class="count">${kc} / 3</span></div>
          <div class="keys-row">${keysHtml}</div>
        </div>
        <div>
          <div class="section-title">Активные контракты <span class="count">${g.contracts.active.length} / 3</span></div>
          <div class="active-list" style="margin-bottom:16px">${activeHtml}</div>
          <div class="section-title">Судовой журнал</div>
          <div class="stats-grid">${statsHtml}</div>
        </div>
      </div>`;
    const foot = `
      <div class="foot-gold">${COIN}${formatGold(st.gold)}</div>
      <div class="foot-actions">
        <span class="foot-note">${esc(g.world.getStartIsland().name)}, ${esc(STAGE_TITLES[stage] || '')} · ${formatTime(st.playTime)}</span>
        <button class="btn btn-ghost btn-sm" data-action="close">Закрыть</button>
      </div>`;
    return { head: { icon: '📖', kicker: 'Судовой журнал', title: 'Путь капитана' }, body, foot };
  }

  // ---------------- Shipwright ----------------
  _renderShipwright() {
    const g = this.game;
    const ship = g.ship;
    const up = g.state.ship.upgrades;
    const gold = g.state.gold;
    const rc = repairCost(ship);
    const missing = Math.max(0, ship.maxHp - ship.hp);
    const hpFrac = ship.hp / ship.maxHp;

    const repairDisabled = missing < 1 || gold < rc;
    const repairBtn = missing < 1
      ? `<button class="btn btn-ghost" disabled>Корпус в порядке</button>`
      : `<button class="btn btn-primary" data-action="repair-ship" ${repairDisabled ? 'disabled' : ''}>Починить · ${COIN}${formatGold(rc)}</button>`;

    let upgHtml = '';
    for (const def of UPGRADES) {
      const lvl = up[def.id] || 0;
      const cost = upgradeCost(def, lvl);
      const maxed = lvl >= def.max;
      const can = !maxed && gold >= cost;
      const pips = Array.from({ length: def.max }, (_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('');
      upgHtml += `
        <div class="upg-card ${maxed ? 'maxed' : ''}">
          <div class="upg-head">
            <div class="upg-ico">${def.glyph}</div>
            <div><div class="upg-name">${esc(def.name)}</div><div class="upg-lvl">Уровень ${lvl} / ${def.max}</div></div>
            <div class="pips">${pips}</div>
          </div>
          <div class="upg-desc">${esc(def.desc)}</div>
          <div class="upg-effect">${def.effect(lvl)}${maxed ? '' : `<br/><span class="faint">Следующий уровень:</span> ${def.next(lvl)}`}</div>
          <div class="upg-foot">
            ${maxed ? `<span class="cost-tag" style="color:#8fe7a0;font-size:14px">Максимальный уровень</span>` : `<span class="cost-tag ${gold < cost ? 'insufficient' : ''}">${COIN}${formatGold(cost)}</span>`}
            ${maxed
    ? `<button class="btn btn-ghost btn-sm" disabled>Улучшено</button>`
    : `<button class="btn btn-primary btn-sm" data-action="buy-upgrade" data-id="${def.id}" ${can ? '' : 'disabled'}>Улучшить</button>`}
          </div>
        </div>`;
    }

    const body = `
      <div class="ship-dock">
        <div>
          <div class="ship-dock-name">«Морская Швабра»</div>
          <div class="ship-dock-sub">Флагман капитана · прочность корпуса ${Math.ceil(ship.hp)} из ${ship.maxHp}</div>
          <div class="ship-hp-row">
            <div class="progress-line ${hpFrac < 0.3 ? 'red' : hpFrac < 0.6 ? '' : 'green'}"><i style="width:${Math.round(clamp(hpFrac, 0, 1) * 100)}%"></i></div>
            <span class="ship-hp-val">${Math.ceil(ship.hp)} / ${ship.maxHp}</span>
          </div>
        </div>
        <div>${repairBtn}</div>
      </div>
      <div class="section-title">Оснастка корабля <span class="count">уровни 0–4</span></div>
      <div class="upgrades-grid">${upgHtml}</div>`;
    const foot = `
      <div class="foot-gold">${COIN}${formatGold(gold)}</div>
      <div class="foot-actions">
        <span class="foot-note">Ремонт: 2 золота за единицу прочности</span>
        <button class="btn btn-ghost btn-sm" data-action="close">Закрыть</button>
      </div>`;
    return { head: { icon: '⚓', kicker: 'Корабельный мастер', title: 'Верфь' }, body, foot };
  }

  // ---------------- Armory ----------------
  _renderArmory() {
    const g = this.game;
    const st = g.state;
    const gold = st.gold;
    const w = WEAPONS[this.armoryTab];
    const owned = st.ownedSkins[w.id] || ['standard'];
    const equipped = st.skins[w.id] || 'standard';

    const tabs = WEAPONS.map((ww, i) => `<button class="tab ${i === this.armoryTab ? 'active' : ''}" data-action="armory-tab" data-idx="${i}"><span class="tab-glyph">${WEAPON_GLYPHS[ww.id]}</span>${esc(ww.short)}</button>`).join('');

    let statLine = '';
    if (w.type === 'melee') statLine = `Урон серии: ${w.damage.join(' / ')} · дальность ${w.range} м`;
    else if (w.type === 'ranged') statLine = `Урон: ${w.damage} (в голову ×${w.headMult}) · перезарядка ${w.cooldown} с`;
    else statLine = `Урон: ${w.damage} × ${w.pellets} картечин · перезарядка ${w.cooldown} с`;

    let skinsHtml = '';
    for (const sk of w.skins) {
      const isOwned = owned.includes(sk.id);
      const isEq = equipped === sk.id;
      let bladeCol, guardCol, gripCol;
      if (sk.colors.blade) { bladeCol = sk.colors.blade.color; guardCol = sk.colors.guard.color; gripCol = sk.colors.grip.color; }
      else { bladeCol = sk.colors.metal.color; guardCol = sk.colors.accent.color; gripCol = sk.colors.wood.color; }
      let btn;
      if (isEq) btn = `<button class="btn btn-ghost btn-sm" disabled>✓ Экипировано</button>`;
      else if (isOwned) btn = `<button class="btn btn-teal btn-sm" data-action="equip-skin" data-weapon="${w.id}" data-skin="${sk.id}">Экипировать</button>`;
      else btn = `<button class="btn btn-primary btn-sm" data-action="buy-skin" data-weapon="${w.id}" data-skin="${sk.id}" ${gold < sk.price ? 'disabled' : ''}>Купить · ${COIN}${formatGold(sk.price)}</button>`;
      skinsHtml += `
        <div class="skin-card ${isEq ? 'equipped' : ''}">
          <div class="skin-swatch">
            <span class="sw-blade" style="background:linear-gradient(180deg, ${bladeCol}, ${bladeCol});color:${bladeCol}"></span>
            <span class="sw-guard" style="background:${guardCol}"></span>
            <span class="sw-grip" style="background:${gripCol}"></span>
          </div>
          <div class="skin-body">
            <div class="skin-top">
              <div class="skin-name">${esc(sk.name)}</div>
              ${isOwned ? `<span class="tag ${isEq ? 'gold' : 'green'}">${isEq ? 'На вас' : 'Куплено'}</span>` : `<span class="offer-reward" style="font-size:16px">${COIN}${formatGold(sk.price)}</span>`}
            </div>
            <div class="skin-desc">${esc(sk.desc)}</div>
            <div class="skin-foot">
              <span class="faint" style="font-size:11.5px">${isOwned ? 'В коллекции' : 'В продаже'}</span>
              ${btn}
            </div>
          </div>
        </div>`;
    }

    const body = `
      <div class="tabs">${tabs}</div>
      <div class="weapon-banner">
        <div><div class="wb-name">${esc(w.name)}</div><div class="wb-desc">${esc(w.desc)}</div></div>
        <span class="tag gold" style="white-space:nowrap">${esc(statLine)}</span>
      </div>
      <div class="section-title">Скины оружия <span class="count">${owned.length} / ${w.skins.length}</span></div>
      <div class="skins-grid">${skinsHtml}</div>`;
    const foot = `
      <div class="foot-gold">${COIN}${formatGold(gold)}</div>
      <div class="foot-actions">
        <span class="foot-note">Скины меняют облик оружия в руках, но не его характеристики</span>
        <button class="btn btn-ghost btn-sm" data-action="close">Закрыть</button>
      </div>`;
    return { head: { icon: '⚔', kicker: 'Оружейная', title: 'Арсенал капитана' }, body, foot };
  }

  // ---------------- Vanity Chest (wardrobe) ----------------
  _renderVanity() {
    const g = this.game;
    if (!this._vanity || this._vanityDisposed) {
      const equipped = this._readVanity();
      this._vanity = {
        tab: 'all', selCat: 'hair', selId: equipped.hair, equipped,
        three: null, fallback: false, raf: 0, ro: null, stageEl: null,
        status: '', turn: 0, sway: 0, sizedW: 0, fbCanvas: null,
      };
      this._vanityDisposed = false;
    }
    const v = this._vanity;
    const tabsHtml = [
      `<button class="vanity-tab ${v.tab === 'all' ? 'active' : ''}" data-action="vanity-tab" data-id="all" title="Все предметы" aria-label="Все предметы">${vanityIcon('all')}<span class="vt-label">Все</span></button>`,
      ...VANITY_CATS.map(c => `<button class="vanity-tab ${v.tab === c.id ? 'active' : ''}" data-action="vanity-tab" data-id="${c.id}" title="${c.label}" aria-label="${c.label}">${vanityIcon(c.id)}<span class="vt-label">${c.label}</span></button>`),
      `<button class="vanity-tab random" data-action="vanity-tab" data-id="random" title="Случайный образ" aria-label="Случайный образ">${vanityIcon('random')}<span class="vt-label">Случайно</span></button>`,
    ].join('');
    const body = `
      <div class="vanity-shell">
        <div class="vanity-headline">
          <div class="vanity-title">Примерка образа</div>
          <div class="vanity-sub">Выберите предмет слева, чтобы примерить его, затем нажмите «Надеть»</div>
        </div>
        <div class="vanity-tabs" role="tablist">${tabsHtml}</div>
        <div class="vanity-main">
          <div class="vanity-left">
            <div class="vanity-grid-wrap">
              <button class="vanity-arrow prev" data-action="vanity-page" data-dir="-1" aria-label="Вверх">‹</button>
              <div class="vanity-grid" id="vanity-grid">${this._vanityGridHtml()}</div>
              <button class="vanity-arrow next" data-action="vanity-page" data-dir="1" aria-label="Вниз">›</button>
            </div>
            <div class="vanity-count" id="vanity-count"></div>
          </div>
          <div class="vanity-right">
            <div class="vanity-stage" id="vanity-stage"></div>
            <div class="vanity-info">
              <div class="vi-top"><span class="vi-cat" id="vanity-item-cat"></span><span class="vi-eq off" id="vanity-item-eq">Надето</span></div>
              <div class="vi-name" id="vanity-item-name"></div>
              <div class="vi-desc" id="vanity-item-desc"></div>
              <div class="vanity-actions">
                <button class="btn btn-primary btn-sm" data-action="vanity-equip" id="vanity-equip-btn">Надеть</button>
                <button class="btn btn-teal btn-sm" data-action="vanity-random"><span class="btn-glyph">✦</span>Случайный образ</button>
                <button class="btn btn-ghost btn-sm" data-action="back">Закрыть</button>
              </div>
              <div class="vanity-status" id="vanity-status"></div>
            </div>
          </div>
        </div>
      </div>`;
    const itemsTotal = VANITY_CATS.reduce((n, c) => n + VANITY_ITEMS[c.id].length, 0);
    const foot = `
      <div class="foot-gold">${COIN}${formatGold(g.state?.gold ?? 0)}<span class="foot-note" style="margin-left:6px">· предметов в гардеробе: ${itemsTotal}</span></div>
      <div class="foot-actions">
        <span class="foot-note">Randomize Outfit · Equip Item · Close</span>
        <button class="btn btn-ghost btn-sm" data-action="back">Закрыть</button>
      </div>`;
    return { head: { icon: '❖', kicker: 'Vanity Chest', title: 'Гардероб' }, body, foot };
  }

  _readVanity() {
    const g = this.game;
    let raw = null;
    try { if (typeof g.getVanity === 'function') raw = g.getVanity(); } catch (e) { raw = null; }
    if (!raw && g.state && g.state.vanity && typeof g.state.vanity === 'object') raw = g.state.vanity;
    const out = { ...VANITY_DEFAULT };
    if (raw && typeof raw === 'object') {
      for (const c of VANITY_CATS) {
        if (raw[c.id] && VANITY_BY_ID.has(`${c.id}:${raw[c.id]}`)) out[c.id] = raw[c.id];
      }
    }
    return out;
  }

  _vanityGridHtml() {
    const v = this._vanity;
    if (!v) return '';
    const rows = [];
    for (const c of VANITY_CATS) {
      if (v.tab !== 'all' && v.tab !== c.id) continue;
      for (const it of VANITY_ITEMS[c.id]) rows.push({ cat: c.id, it });
    }
    return rows.map(({ cat, it }) => {
      const isSel = v.selCat === cat && v.selId === it.id;
      const isEq = v.equipped[cat] === it.id;
      const glyph = it.locked ? vanityIcon('lock') : vanityIcon(it.glyph || cat);
      return `<button class="vanity-card ${isSel ? 'sel' : ''} ${isEq ? 'eq' : ''} ${it.locked ? 'locked' : ''}" data-action="vanity-item" data-cat="${cat}" data-id="${it.id}" title="${esc(it.name)}${it.locked ? ' — скоро' : ''}" aria-label="${esc(it.name)}"${it.locked ? ' aria-disabled="true"' : ''}>
        <span class="vc-glyph">${glyph}</span>
        <span class="vc-name">${esc(it.name)}</span>
        ${it.locked ? '' : `<span class="vc-swatch" style="background:${it.color}"></span>`}
        ${isEq ? '<span class="vc-eq">✓</span>' : ''}
      </button>`;
    }).join('');
  }

  _vanityRefreshGridInfo() {
    const v = this._vanity;
    if (!v) return;
    const countEl = this.$('vanity-count');
    const cat = VANITY_CATS.find(c => c.id === v.tab);
    const itemsTotal = VANITY_CATS.reduce((n, c) => n + VANITY_ITEMS[c.id].length, 0);
    if (countEl) countEl.textContent = cat ? `${cat.label} · ${VANITY_ITEMS[cat.id].length} предметов` : `Все категории · ${itemsTotal} предметов`;
    const it = vanityItem(v.selCat, v.selId);
    const catDef = VANITY_CATS.find(c => c.id === v.selCat);
    const catEl = this.$('vanity-item-cat'); if (catEl) catEl.textContent = catDef ? catDef.label : '';
    const nameEl = this.$('vanity-item-name'); if (nameEl) nameEl.textContent = it.name;
    const descEl = this.$('vanity-item-desc'); if (descEl) descEl.textContent = it.desc;
    const isEq = v.equipped[v.selCat] === it.id;
    const eqEl = this.$('vanity-item-eq');
    if (eqEl) {
      eqEl.textContent = it.locked ? 'Скоро' : 'Надето';
      eqEl.classList.toggle('off', !isEq && !it.locked);
    }
    const btn = this.$('vanity-equip-btn');
    if (btn) {
      btn.disabled = !!it.locked || isEq;
      btn.textContent = it.locked ? 'Скоро в продаже' : (isEq ? 'Надето' : 'Надеть');
    }
    const st = this.$('vanity-status'); if (st) st.textContent = v.status || '';
    this._vanityPreviewUpdate();
  }

  _vanityRefresh(resetScroll = false) {
    const v = this._vanity;
    if (!v) return;
    const grid = this.$('vanity-grid');
    if (grid) {
      const top = resetScroll ? 0 : grid.scrollTop;
      grid.innerHTML = this._vanityGridHtml();
      grid.scrollTop = top;
    }
    this.panelBody.querySelectorAll('.vanity-tab').forEach((el) => el.classList.toggle('active', el.dataset.id === v.tab));
    this._vanityRefreshGridInfo();
  }

  _vanityTab(id) {
    const v = this._vanity;
    if (!v) return;
    if (id === 'random') { this._vanityRandom(); return; }
    v.tab = id;
    if (id !== 'all') {
      v.selCat = id; v.selId = v.equipped[id];
    }
    v.status = '';
    this.game.audio?.play('click');
    this._vanityRefresh(true);
  }

  _vanitySelect(cat, id) {
    const v = this._vanity;
    if (!v) return;
    const it = VANITY_BY_ID.get(`${cat}:${id}`);
    if (!it) return;
    if (it.locked) {
      v.status = `«${it.name}» — скоро в продаже`;
      this._vanityRefresh();
      return;
    }
    v.selCat = cat; v.selId = id; v.status = '';
    this.game.audio?.play('click');
    this._vanityRefresh();
  }

  _applyVanityChange(cat, id) {
    const g = this.game;
    if (typeof g.setVanity === 'function') {
      try { g.setVanity(cat, id); return; } catch (e) { /* fall back to local state */ }
    }
    if (g.state) {
      if (!g.state.vanity || typeof g.state.vanity !== 'object') g.state.vanity = {};
      g.state.vanity[cat] = id;
      try { g.saveGame?.(); } catch (e) { /* ignore */ }
    }
  }

  _vanityEquip() {
    const v = this._vanity;
    if (!v) return;
    const it = vanityItem(v.selCat, v.selId);
    if (it.locked) return;
    this._applyVanityChange(v.selCat, it.id);
    v.equipped[v.selCat] = it.id;
    v.status = `Надето: ${it.name}`;
    this.game.audio?.play('buy');
    this._vanityRefresh();
  }

  _vanityRandom() {
    const v = this._vanity;
    if (!v) return;
    const picks = {};
    for (const c of VANITY_CATS) {
      const avail = VANITY_ITEMS[c.id].filter(it => !it.locked);
      const pick = avail[Math.floor(Math.random() * avail.length)];
      picks[c.id] = pick.id;
      this._applyVanityChange(c.id, pick.id);
      v.equipped[c.id] = pick.id;
    }
    v.selCat = 'clothes'; v.selId = picks.clothes;
    if (v.tab !== 'all' && v.tab !== 'clothes') v.tab = 'all';
    v.status = 'Случайный образ подобран и надет!';
    this.game.audio?.play('quest');
    this._vanityRefresh();
  }

  _vanityPreviewUpdate() {
    const v = this._vanity;
    if (!v) return;
    if (v.three) this._applyVanityLook();
    else if (v.fbCanvas) this._drawVanity2D();
  }

  _mountVanity() {
    const v = this._vanity;
    if (!v) return;
    const stage = this.$('vanity-stage');
    if (!stage) return;
    v.stageEl = stage;
    if (!v.three && !v.fallback) {
      try {
        const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
        renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
        renderer.setClearColor(0x000000, 0);
        if ('outputColorSpace' in renderer) renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.domElement.className = 'vanity-canvas';
        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 60);
        camera.position.set(0, 0.16, 4.9);
        camera.lookAt(0, 0.18, 0);
        scene.add(new THREE.HemisphereLight(0xe6f6ff, 0x2a2018, 1.35));
        const key = new THREE.DirectionalLight(0xfff1d6, 2.4); key.position.set(2.4, 3.4, 3.8); scene.add(key);
        const rim = new THREE.DirectionalLight(0x72e8d8, 1.8); rim.position.set(-3, 1.4, -2.2); scene.add(rim);
        const fill = new THREE.DirectionalLight(0x9fb6d8, 0.7); fill.position.set(-2, 0.2, 3); scene.add(fill);
        const pirate = this._buildPirate();
        scene.add(pirate.root);
        v.three = { renderer, scene, camera, pirate };
      } catch (err) {
        v.fallback = true; v.three = null;
        console.warn('Vanity preview: WebGL недоступен, используется 2D-портрет', err);
      }
    }
    if (v.three) {
      stage.appendChild(v.three.renderer.domElement);
      this._applyVanityLook();
      this._vanityResize();
      this._startVanityLoop();
    } else {
      const cv = document.createElement('canvas');
      cv.className = 'vanity-canvas';
      stage.appendChild(cv);
      v.fbCanvas = cv;
      this._drawVanity2D();
    }
    this._vanityRefreshGridInfo();
    if (v.ro) { try { v.ro.disconnect(); } catch (e) { /* ignore */ } }
    if (typeof ResizeObserver !== 'undefined') {
      v.ro = new ResizeObserver(() => {
        const cur = this._vanity;
        if (!cur || cur.stageEl !== stage) return;
        if (cur.three) { this._vanityResize(); this._vanityDraw(); }
        else this._drawVanity2D();
      });
      v.ro.observe(stage);
    }
    if (this._vanityWinResize) window.removeEventListener('resize', this._vanityWinResize);
    this._vanityWinResize = () => {
      const cur = this._vanity;
      if (!cur) return;
      if (cur.three) this._vanityResize(); else this._drawVanity2D();
    };
    window.addEventListener('resize', this._vanityWinResize);
  }

  _disposeVanity() {
    const v = this._vanity;
    if (this._vanityWinResize) { window.removeEventListener('resize', this._vanityWinResize); this._vanityWinResize = null; }
    if (!v) { this._vanityDisposed = true; return; }
    if (v.raf) { cancelAnimationFrame(v.raf); v.raf = 0; }
    if (v.ro) { try { v.ro.disconnect(); } catch (e) { /* ignore */ } v.ro = null; }
    if (v.three) {
      const { renderer, scene } = v.three;
      scene.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) m.dispose();
        }
      });
      try {
        renderer.dispose();
        if (renderer.forceContextLoss) renderer.forceContextLoss();
        renderer.domElement?.remove();
      } catch (e) { /* ignore */ }
    }
    if (v.fbCanvas) { v.fbCanvas.remove?.(); v.fbCanvas = null; }
    this._vanity = null;
    this._vanityDisposed = true;
  }

  _vanityResize() {
    const v = this._vanity;
    if (!v || !v.three || !v.stageEl) return;
    const w = Math.max(120, v.stageEl.clientWidth), h = Math.max(120, v.stageEl.clientHeight);
    v.three.renderer.setSize(w, h, false);
    v.three.camera.aspect = w / h;
    v.three.camera.updateProjectionMatrix();
    v.sizedW = w;
  }

  _vanityDraw() {
    const v = this._vanity;
    if (!v || !v.three || !v.stageEl) return;
    const w = v.stageEl.clientWidth;
    if (w < 2) return;
    v.three.renderer.render(v.three.scene, v.three.camera);
  }

  _startVanityLoop() {
    const v = this._vanity;
    if (!v || !v.three || v.raf) return;
    let last = performance.now();
    const tick = (now) => {
      const cur = this._vanity;
      if (!cur || !cur.three) return;
      if (this.currentPanel !== 'vanity' || this.panel.classList.contains('hidden')) { cur.raf = 0; return; }
      const w = cur.stageEl ? cur.stageEl.clientWidth : 0;
      if (w > 2) {
        if (cur.sizedW !== w) this._vanityResize();
        const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
        last = now;
        cur.sway = (cur.sway || 0) + dt * 0.75;
        const targetTurn = Math.sin(cur.sway) * 0.34;
        cur.turn = (cur.turn || 0) + (targetTurn - (cur.turn || 0)) * Math.min(1, dt * 4);
        const pirate = cur.three.pirate;
        pirate.root.rotation.y = cur.turn;
        pirate.root.position.y = -0.14 + Math.sin(cur.sway * 1.4) * 0.025;
        pirate.head.rotation.y = Math.sin(cur.sway * 1.1 + 0.6) * 0.12;
        cur.three.renderer.render(cur.three.scene, cur.three.camera);
      }
      cur.raf = requestAnimationFrame(tick);
    };
    v.raf = requestAnimationFrame(tick);
  }

  _buildPirate() {
    const M = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: o.r ?? 0.86, metalness: o.m ?? 0, side: o.side ?? THREE.FrontSide });
    const p = { root: new THREE.Group(), hairs: {}, beards: {}, hats: {}, tattoos: {} };
    const mats = p.mats = {
      skin: M('#c98f66', { r: 0.72 }), shirt: M('#e4d6b8'), vest: M('#2a2420', { side: THREE.DoubleSide }),
      sash: M('#8a2c22'), coat: M('#1d3b5c', { side: THREE.DoubleSide }), cream: M('#f3ead4'),
      hair: M('#3b2a1e', { r: 0.92 }), beard: M('#3a2819', { r: 0.94 }), hat: M('#2c2420'),
      gold: M('#e8c26a', { r: 0.35, m: 0.65 }), dark: M('#1c1512'), white: M('#f7f2e6'),
      ink: M('#2a2830', { r: 0.6 }), feather: M('#d8573a'), mouth: M('#7a4634'),
    };
    const root = p.root;
    root.position.set(0, -0.14, 0);
    const add = (parent, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.scale.set(sx, sy, sz);
      parent.add(m); return m;
    };
    const G = {
      sph: (r, w = 16, h = 12) => new THREE.SphereGeometry(r, w, h),
      cyl: (rt, rb, ht, seg = 16, open = false, th = 0, tl = TAU) => new THREE.CylinderGeometry(rt, rb, ht, seg, 1, open, th, tl),
      box: (w, h, d) => new THREE.BoxGeometry(w, h, d),
      torus: (r, t, seg = 8, arc = TAU) => new THREE.TorusGeometry(r, t, 6, seg, arc),
      cap: (r, frac = 0.52) => new THREE.SphereGeometry(r, 20, 12, 0, TAU, 0, Math.PI * frac),
    };

    // ---- torso / shirt / vest / sash ----
    const torso = new THREE.Group(); root.add(torso);
    add(torso, G.cyl(0.5, 0.42, 1.12, 22), mats.shirt, 0, -0.2, 0, 0, 0, 0, 1, 1, 0.72);
    add(torso, G.sph(0.52, 20, 12), mats.shirt, 0, 0.26, 0, 0, 0, 0, 1.06, 0.5, 0.72);
    add(torso, G.cyl(0.53, 0.445, 1.02, 20, true, 0.44, TAU - 0.88), mats.vest, 0, -0.2, 0, 0, 0, 0, 1, 1, 0.74);
    add(torso, new THREE.CircleGeometry(0.19, 3), mats.skin, 0, 0.24, 0.37, 0, 0, Math.PI, 1, 1.15, 1);
    add(torso, G.cyl(0.19, 0.16, 0.09, 14, true, 0.7, TAU - 1.4), mats.cream, 0, 0.36, 0.02, 0, 0, 0, 1, 1, 0.8);
    add(torso, G.cyl(0.445, 0.455, 0.22, 22), mats.sash, 0, -0.66, 0, 0, 0, 0, 1, 1, 0.74);
    add(torso, G.box(0.13, 0.11, 0.05), mats.gold, 0, -0.66, 0.335);
    add(torso, G.box(0.12, 0.34, 0.045), mats.sash, -0.18, -0.84, 0.29, 0.06, 0, -0.2);
    // coat variant
    const coat = new THREE.Group(); torso.add(coat);
    add(coat, G.cyl(0.565, 0.5, 1.06, 22, true, 0.58, TAU - 1.16), mats.coat, 0, -0.22, 0, 0, 0, 0, 1, 1, 0.76);
    add(coat, G.cyl(0.215, 0.27, 0.17, 14, true), mats.coat, 0, 0.38, -0.05);
    add(coat, G.box(0.045, 0.9, 0.03), mats.gold, 0.3, -0.2, 0.35, 0, 0, -0.05);
    add(coat, G.box(0.045, 0.9, 0.03), mats.gold, -0.3, -0.2, 0.35, 0, 0, 0.05);
    p.coat = coat;

    // ---- neck & head ----
    add(root, G.cyl(0.155, 0.185, 0.34, 14), mats.skin, 0, 0.48, 0.02);
    const head = new THREE.Group(); head.position.set(0, 0.8, 0.02); root.add(head); p.head = head;
    add(head, G.sph(0.34, 26, 20), mats.skin, 0, 0, 0, 0, 0, 0, 0.94, 1.08, 0.96);
    add(head, G.sph(0.075, 10, 8), mats.skin, -0.31, 0, 0, 0, 0, 0, 0.55, 1, 0.8);
    add(head, G.sph(0.075, 10, 8), mats.skin, 0.31, 0, 0, 0, 0, 0, 0.55, 1, 0.8);
    add(head, G.sph(0.055, 10, 8), mats.skin, 0, -0.02, 0.325, 0, 0, 0, 1, 1.15, 1.15);
    for (const s of [-1, 1]) {
      add(head, G.sph(0.05, 10, 8), mats.white, s * 0.115, 0.055, 0.292, 0, 0, 0, 1, 0.82, 0.5);
      add(head, G.sph(0.024, 8, 6), mats.dark, s * 0.115, 0.055, 0.326);
      add(head, G.box(0.1, 0.026, 0.03), mats.hair, s * 0.115, 0.145, 0.298, 0, 0, s * 0.12);
    }
    add(head, G.box(0.15, 0.022, 0.03), mats.mouth, 0, -0.17, 0.305, 0.05, 0, 0);

    // ---- hair variants ----
    const mkHair = (name, build) => { const grp = new THREE.Group(); head.add(grp); build(grp); p.hairs[name] = grp; };
    const addHairCap = (grp, tilt = -0.14) => {
      add(grp, G.cap(0.357, 0.56), mats.hair, 0, 0.015, -0.005, tilt, 0, 0, 0.99, 0.96, 1.04);
      add(grp, G.sph(0.18, 12, 8), mats.hair, 0, 0.225, 0.2, 0.2, 0, 0, 1.3, 0.5, 0.7);
    };
    mkHair('none', () => {});
    mkHair('short', (grp) => {
      addHairCap(grp);
      add(grp, G.box(0.05, 0.14, 0.08), mats.hair, -0.3, 0.02, 0.06);
      add(grp, G.box(0.05, 0.14, 0.08), mats.hair, 0.3, 0.02, 0.06);
    });
    mkHair('long', (grp) => {
      addHairCap(grp);
      add(grp, G.cyl(0.3, 0.35, 0.68, 18), mats.hair, 0, -0.28, -0.08, 0.08, 0, 0, 1, 1, 0.72);
      add(grp, G.cyl(0.09, 0.07, 0.5, 10), mats.hair, -0.31, -0.1, 0.02, 0, 0, 0.08);
      add(grp, G.cyl(0.09, 0.07, 0.5, 10), mats.hair, 0.31, -0.1, 0.02, 0, 0, -0.08);
    });
    mkHair('bun', (grp) => {
      addHairCap(grp);
      add(grp, G.sph(0.15, 14, 10), mats.hair, 0, 0.26, -0.27);
    });
    mkHair('curly', (grp) => {
      addHairCap(grp);
      const curls = [[-0.24, 0.24, 0.1], [0.24, 0.24, 0.1], [0, 0.3, 0.17], [-0.3, 0.12, -0.05], [0.3, 0.12, -0.05], [-0.2, 0.22, -0.2], [0.2, 0.22, -0.2], [0, 0.1, -0.28]];
      for (const [x, y, z] of curls) add(grp, G.sph(0.105, 10, 8), mats.hair, x, y, z);
    });
    mkHair('braid', (grp) => {
      addHairCap(grp);
      add(grp, G.sph(0.11, 10, 8), mats.hair, 0, -0.16, -0.32);
      add(grp, G.sph(0.105, 10, 8), mats.hair, 0.03, -0.33, -0.34);
      add(grp, G.sph(0.095, 10, 8), mats.hair, -0.02, -0.49, -0.34);
      add(grp, G.sph(0.08, 10, 8), mats.hair, 0.02, -0.63, -0.33);
      add(grp, G.torus(0.07, 0.02), mats.gold, 0.02, -0.56, -0.33, Math.PI / 2, 0, 0);
    });

    // ---- beard variants ----
    const mkBeard = (name, build) => { const grp = new THREE.Group(); head.add(grp); build(grp); p.beards[name] = grp; };
    const beardLower = (grp, r = 0.352, sy = 1.05) => add(grp, new THREE.SphereGeometry(r, 20, 12, 0, TAU, Math.PI * 0.58, Math.PI * 0.42), mats.beard, 0, 0.01, 0.01, 0, 0, 0, 0.95, sy, 0.98);
    mkBeard('none', () => {});
    mkBeard('stubble', (grp) => {
      beardLower(grp, 0.344, 1.0);
      add(grp, G.box(0.2, 0.02, 0.02), mats.beard, 0, -0.13, 0.31);
    });
    mkBeard('full', (grp) => {
      beardLower(grp, 0.36, 1.06);
      add(grp, G.sph(0.2, 14, 10), mats.beard, 0, -0.29, 0.15, 0, 0, 0, 1.05, 0.85, 0.7);
      add(grp, G.box(0.23, 0.045, 0.05), mats.beard, 0, -0.105, 0.315);
      add(grp, G.sph(0.06, 8, 6), mats.beard, 0, -0.42, 0.14);
    });
    mkBeard('goatee', (grp) => {
      add(grp, G.box(0.2, 0.04, 0.05), mats.beard, 0, -0.105, 0.315);
      add(grp, new THREE.ConeGeometry(0.12, 0.28, 10), mats.beard, 0, -0.35, 0.21, Math.PI, 0, 0, 1, 1, 0.8);
      add(grp, G.sph(0.1, 10, 8), mats.beard, 0, -0.25, 0.2);
    });
    mkBeard('braids', (grp) => {
      beardLower(grp, 0.36, 1.06);
      add(grp, G.sph(0.2, 14, 10), mats.beard, 0, -0.29, 0.15, 0, 0, 0, 1.05, 0.85, 0.7);
      add(grp, G.box(0.23, 0.045, 0.05), mats.beard, 0, -0.105, 0.315);
      for (const s of [-1, 1]) {
        add(grp, G.cyl(0.035, 0.028, 0.34, 8), mats.beard, s * 0.1, -0.46, 0.22, 0.08, 0, 0);
        add(grp, G.torus(0.045, 0.016), mats.gold, s * 0.1, -0.34, 0.23, Math.PI / 2, 0, 0);
      }
    });

    // ---- hat variants ----
    const mkHat = (name, build) => { const grp = new THREE.Group(); head.add(grp); build(grp); p.hats[name] = grp; };
    const mkTricorn = (grp, feather) => {
      add(grp, G.cyl(0.23, 0.3, 0.28, 18), mats.hat, 0, 0.33, 0);
      add(grp, new THREE.CylinderGeometry(0.58, 0.58, 0.035, 24), mats.hat, 0, 0.18, 0, 0, 0, 0, 1, 1, 0.86);
      const flaps = [[0, 0.26, 0.4, 0, 0, 0], [-0.34, 0.25, -0.24, 0, 2.1, 0.5], [0.34, 0.25, -0.24, 0, -2.1, -0.5]];
      for (const [x, y, z, rx, ry, rz] of flaps) add(grp, G.box(0.36, 0.15, 0.035), mats.hat, x, y, z, rx, ry, rz);
      add(grp, G.torus(0.44, 0.02, 26), mats.gold, 0, 0.205, 0, Math.PI / 2, 0, 0, 1, 1, 0.86);
      if (feather) add(grp, G.sph(0.065, 8, 10), mats.feather, 0.4, 0.44, -0.12, 0.2, 0, -0.65, 0.6, 3.2, 0.45);
    };
    mkHat('none', () => {});
    mkHat('bandana', (grp) => {
      add(grp, new THREE.SphereGeometry(0.362, 20, 12, 0, TAU, 0, Math.PI * 0.46), mats.hat, 0, 0.03, 0, -0.08, 0, 0, 0.98, 0.94, 1.02);
      add(grp, G.sph(0.075, 10, 8), mats.hat, 0.06, -0.02, -0.35);
      add(grp, G.box(0.07, 0.28, 0.035), mats.hat, 0.13, -0.18, -0.34, 0.12, 0, 0.3);
      add(grp, G.box(0.06, 0.23, 0.035), mats.hat, -0.02, -0.16, -0.35, 0.1, 0, -0.24);
    });
    mkHat('tricorn', (grp) => mkTricorn(grp, false));
    mkHat('feather', (grp) => mkTricorn(grp, true));
    mkHat('straw', (grp) => {
      add(grp, new THREE.CylinderGeometry(0.62, 0.62, 0.03, 24), mats.hat, 0, 0.2, 0);
      add(grp, G.cyl(0.27, 0.34, 0.26, 18), mats.hat, 0, 0.33, 0);
      add(grp, G.cyl(0.342, 0.347, 0.07, 18, true), mats.dark, 0, 0.255, 0);
    });

    // ---- arms ----
    for (const s of [-1, 1]) {
      const arm = new THREE.Group();
      arm.position.set(s * 0.53, 0.25, 0.02);
      arm.rotation.z = s * 0.21;
      root.add(arm);
      add(arm, G.cyl(0.175, 0.15, 0.5, 14), mats.shirt, 0, -0.2, 0);
      add(arm, G.cyl(0.168, 0.156, 0.11, 14), mats.cream, 0, -0.46, 0);
      const fore = new THREE.Group(); fore.position.y = -0.49; arm.add(fore);
      add(fore, G.cyl(0.125, 0.105, 0.5, 14), mats.skin, 0, -0.23, 0);
      add(fore, G.sph(0.125, 12, 10), mats.skin, 0, -0.52, 0.025);
      if (s === -1) { p.leftArm = arm; p.leftFore = fore; }
    }

    // ---- tattoo variants ----
    const armTat = (build) => {
      const grp = new THREE.Group(); grp.position.set(0, -0.22, 0.122);
      p.leftFore.add(grp); build(grp); return grp;
    };
    p.tattoos.none = new THREE.Group();
    p.tattoos.anchor = armTat((grp) => {
      add(grp, G.box(0.028, 0.22, 0.014), mats.ink, 0, 0, 0);
      add(grp, G.box(0.13, 0.028, 0.014), mats.ink, 0, 0.055, 0);
      add(grp, G.torus(0.035, 0.014, 10), mats.ink, 0, 0.12, 0);
      add(grp, G.torus(0.075, 0.016, 12, Math.PI), mats.ink, 0, -0.02, 0, 0, 0, Math.PI);
    });
    p.tattoos.skull = armTat((grp) => {
      add(grp, G.sph(0.06, 12, 10), mats.ink, 0, 0.02, 0, 0, 0, 0, 1, 1.15, 0.45);
      add(grp, G.box(0.07, 0.045, 0.02), mats.ink, 0, -0.06, 0);
      add(grp, G.sph(0.017, 6, 6), mats.skin, -0.026, 0.03, 0.028);
      add(grp, G.sph(0.017, 6, 6), mats.skin, 0.026, 0.03, 0.028);
      add(grp, G.box(0.2, 0.024, 0.016), mats.ink, 0, -0.13, 0, 0, 0, 0.9);
    });
    p.tattoos.serpent = armTat((grp) => {
      const pts = [[-0.04, -0.13], [0.04, -0.08], [-0.04, -0.03], [0.04, 0.02], [-0.04, 0.07], [0.04, 0.12], [0, 0.16]];
      for (const [x, y] of pts) add(grp, G.sph(0.032, 8, 6), mats.ink, x, y, 0, 0, 0, 0, 1, 1, 0.5);
    });
    p.tattoos.stripes = armTat((grp) => {
      for (const y of [0.1, 0, -0.1]) add(grp, G.box(0.25, 0.028, 0.014), mats.ink, 0, y, 0);
    });
    p.tattoos.compass = (() => {
      const grp = new THREE.Group(); grp.position.set(0, 0.2, 0.372); torso.add(grp);
      add(grp, G.torus(0.075, 0.016, 16), mats.ink, 0, 0, 0);
      add(grp, G.box(0.022, 0.11, 0.014), mats.ink, 0, 0, 0.004, 0, 0, 0.6);
      add(grp, G.sph(0.022, 8, 6), mats.ink, 0, 0, 0.006, 0, 0, 0, 1, 1, 0.5);
      return grp;
    })();
    return p;
  }

  _showVariant(map, key) {
    for (const k in map) map[k].visible = k === key;
  }

  _vanityPreviewLook() {
    const v = this._vanity;
    if (!v) return null;
    const look = {};
    for (const c of VANITY_CATS) look[c.id] = vanityItem(c.id, v.equipped[c.id]);
    if (v.selCat && v.selId) {
      const it = VANITY_BY_ID.get(`${v.selCat}:${v.selId}`);
      if (it) look[v.selCat] = it;
    }
    return look;
  }

  _applyVanityLook() {
    const v = this._vanity;
    if (!v || !v.three) return;
    const p = v.three.pirate, mats = p.mats;
    const look = this._vanityPreviewLook();
    if (!look) return;
    const cl = look.clothes.look || {};
    mats.shirt.color.set(cl.shirt || '#e4d6b8');
    mats.vest.color.set(cl.vest || '#2a2420');
    mats.sash.color.set(cl.sash || '#8a2c22');
    p.coat.visible = !!cl.coat;
    if (cl.coat) mats.coat.color.set(cl.coat);
    const hl = look.hair.look || {};
    mats.hair.color.set(hl.color || '#3b2a1e');
    this._showVariant(p.hairs, hl.type || 'none');
    const bl = look.beard.look || {};
    mats.beard.color.set(bl.color || '#3a2819');
    this._showVariant(p.beards, bl.type || 'none');
    const htl = look.hat.look || {};
    mats.hat.color.set(htl.color || '#2c2420');
    if (htl.feather) mats.feather.color.set(htl.feather);
    this._showVariant(p.hats, htl.type || 'none');
    const tl = look.tattoos.look || {};
    this._showVariant(p.tattoos, tl.type || 'none');
  }

  _drawVanity2D() {
    const v = this._vanity;
    if (!v || !v.fbCanvas || !v.stageEl) return;
    const cv = v.fbCanvas, w = Math.max(160, v.stageEl.clientWidth), h = Math.max(160, v.stageEl.clientHeight);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    }
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const look = this._vanityPreviewLook();
    if (!look) return;
    const cl = look.clothes.look || {};
    const hl = look.hair.look || {};
    const bl = look.beard.look || {};
    const tl = look.tattoos.look || {};
    const htl = look.hat.look || {};
    const s = Math.min(w, h) / 430;
    ctx.save();
    ctx.translate(w / 2, h * 0.52);
    ctx.scale(s, s);
    const skin = '#c98f66';
    // torso
    ctx.fillStyle = cl.shirt || '#e4d6b8';
    ctx.beginPath(); ctx.moveTo(-112, 210); ctx.quadraticCurveTo(-112, 44, -46, 38); ctx.lineTo(46, 38); ctx.quadraticCurveTo(112, 44, 112, 210); ctx.closePath(); ctx.fill();
    if (cl.coat) {
      ctx.fillStyle = cl.coat;
      ctx.beginPath(); ctx.moveTo(-128, 210); ctx.lineTo(-112, 46); ctx.lineTo(-58, 38); ctx.lineTo(-72, 210); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(128, 210); ctx.lineTo(112, 46); ctx.lineTo(58, 38); ctx.lineTo(72, 210); ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = cl.vest || '#2a2420';
    ctx.beginPath(); ctx.moveTo(-84, 42); ctx.lineTo(-22, 150); ctx.lineTo(-44, 200); ctx.lineTo(-108, 200); ctx.lineTo(-112, 54); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(84, 42); ctx.lineTo(22, 150); ctx.lineTo(44, 200); ctx.lineTo(108, 200); ctx.lineTo(112, 54); ctx.closePath(); ctx.fill();
    ctx.fillStyle = skin;
    ctx.beginPath(); ctx.moveTo(-26, 42); ctx.lineTo(0, 122); ctx.lineTo(26, 42); ctx.closePath(); ctx.fill();
    // sash
    ctx.fillStyle = cl.sash || '#8a2c22';
    ctx.fillRect(-104, 176, 208, 34);
    ctx.fillStyle = '#e8c26a'; ctx.fillRect(-13, 186, 26, 19);
    // neck + head
    ctx.fillStyle = skin; ctx.fillRect(-22, -14, 44, 64);
    ctx.beginPath(); ctx.ellipse(0, -92, 64, 76, 0, 0, Math.PI * 2); ctx.fill();
    // ears
    ctx.beginPath(); ctx.ellipse(-64, -92, 9, 14, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(64, -92, 9, 14, 0, 0, Math.PI * 2); ctx.fill();
    // eyes / brows / mouth
    ctx.fillStyle = '#f7f2e6'; ctx.beginPath(); ctx.ellipse(-24, -100, 12, 8, 0, 0, Math.PI * 2); ctx.fill(); ctx.beginPath(); ctx.ellipse(24, -100, 12, 8, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1c1512'; ctx.beginPath(); ctx.arc(-24, -100, 5, 0, Math.PI * 2); ctx.fill(); ctx.beginPath(); ctx.arc(24, -100, 5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = hl.color || '#3b2a1e'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-34, -116); ctx.lineTo(-14, -119); ctx.moveTo(14, -119); ctx.lineTo(34, -116); ctx.stroke();
    ctx.strokeStyle = '#7a4634'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(-14, -62); ctx.quadraticCurveTo(0, -56, 14, -62); ctx.stroke();
    // hair
    ctx.fillStyle = hl.color || '#3b2a1e';
    const ht = hl.type || 'none';
    if (ht !== 'none') {
      ctx.beginPath(); ctx.ellipse(0, -140, 68, 42, 0, Math.PI, Math.PI * 2); ctx.fill();
      if (ht === 'long') { ctx.beginPath(); ctx.ellipse(0, -88, 72, 84, 0, Math.PI * 0.72, Math.PI * 1.28); ctx.fill(); }
      if (ht === 'bun') { ctx.beginPath(); ctx.arc(0, -172, 26, 0, Math.PI * 2); ctx.fill(); }
      if (ht === 'braid') { for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.arc(4 + (i % 2 ? 6 : -6), -150 + i * 32, 17 - i * 2, 0, Math.PI * 2); ctx.fill(); } }
    }
    // beard
    ctx.fillStyle = bl.color || '#3a2819';
    const bt = bl.type || 'none';
    if (bt === 'stubble' || bt === 'full' || bt === 'braids') {
      ctx.beginPath();
      if (bt === 'stubble') ctx.ellipse(0, -64, 46, 22, 0, 0, Math.PI);
      else { ctx.moveTo(-58, -76); ctx.quadraticCurveTo(-44, 14, 0, 22); ctx.quadraticCurveTo(44, 14, 58, -76); ctx.quadraticCurveTo(24, -50, 0, -58); ctx.quadraticCurveTo(-24, -50, -58, -76); }
      ctx.fill();
      if (bt === 'braids') { ctx.fillRect(-24, 14, 14, 44); ctx.fillRect(10, 14, 14, 44); }
    } else if (bt === 'goatee') {
      ctx.beginPath(); ctx.moveTo(-22, -56); ctx.lineTo(22, -56); ctx.lineTo(0, 8); ctx.closePath(); ctx.fill();
    }
    // hat
    ctx.fillStyle = htl.color || '#2c2420';
    const hh = htl.type || 'none';
    if (hh === 'bandana') {
      ctx.beginPath(); ctx.ellipse(0, -126, 70, 48, 0, Math.PI, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(46, -134, 12, 0, Math.PI * 2); ctx.fill();
    } else if (hh === 'tricorn' || hh === 'feather') {
      ctx.beginPath(); ctx.moveTo(-116, -138); ctx.quadraticCurveTo(0, -168, 116, -138); ctx.quadraticCurveTo(70, -120, 0, -122); ctx.quadraticCurveTo(-70, -120, -116, -138); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-52, -140); ctx.lineTo(-28, -188); ctx.lineTo(28, -188); ctx.lineTo(52, -140); ctx.closePath(); ctx.fill();
      if (hh === 'feather') { ctx.fillStyle = htl.feather || '#d8573a'; ctx.beginPath(); ctx.ellipse(56, -188, 9, 34, 0.4, 0, Math.PI * 2); ctx.fill(); }
    } else if (hh === 'straw') {
      ctx.beginPath(); ctx.ellipse(0, -138, 108, 20, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillRect(-42, -188, 84, 52);
    }
    // tattoos
    ctx.strokeStyle = '#2a2830'; ctx.fillStyle = '#2a2830'; ctx.lineWidth = 4;
    const tt = tl.type || 'none';
    if (tt === 'anchor') { ctx.beginPath(); ctx.moveTo(-96, 118); ctx.lineTo(-96, 162); ctx.moveTo(-110, 132); ctx.lineTo(-82, 132); ctx.stroke(); }
    else if (tt === 'skull') { ctx.beginPath(); ctx.arc(-96, 138, 11, 0, Math.PI * 2); ctx.fill(); }
    else if (tt === 'serpent') { ctx.beginPath(); ctx.moveTo(-104, 112); ctx.quadraticCurveTo(-86, 132, -104, 150); ctx.quadraticCurveTo(-88, 166, -102, 180); ctx.stroke(); }
    else if (tt === 'compass') { ctx.beginPath(); ctx.arc(0, 78, 12, 0, Math.PI * 2); ctx.stroke(); }
    ctx.restore();
  }

  // ---------------- Barrel / Inventory ----------------
  _renderBarrel(_data) {
    const g = this.game;
    const p = g.player, st = g.state;
    const inv = [];
    for (const w of WEAPONS) inv.push({ glyph: WEAPON_GLYPHS[w.id] || '⚔', name: w.short || w.name, qty: '' });
    const rum = Math.max(0, p?.rum ?? 0);
    inv.push({ glyph: '⚗', name: 'Ром', qty: `${rum}` });
    for (const k of LORD_KEYS) {
      if (st?.story?.keys?.[k.id]) inv.push({ glyph: '🗝', name: k.keyName, qty: '' });
    }
    if (st?.contracts?.active?.some((c) => c.type === 'delivery' && c.stage === 1)) inv.push({ glyph: '📦', name: 'Груз', qty: '' });
    const invCount = Math.max(24, Math.ceil(inv.length / 4) * 4);
    let invHtml = '';
    for (let i = 0; i < invCount; i++) {
      const it = inv[i];
      invHtml += it
        ? `<div class="bs-slot filled" title="${esc(it.name)}"><span class="bs-glyph">${esc(it.glyph)}</span><span class="bs-name">${esc(it.name)}</span>${it.qty ? `<span class="bs-qty">${esc(it.qty)}</span>` : ''}</div>`
        : `<div class="bs-slot empty"></div>`;
    }
    let storeHtml = '';
    for (let i = 0; i < 20; i++) storeHtml += `<div class="bs-slot empty"></div>`;
    const body = `
      <div class="barrel-grid">
        <div class="barrel-sheet">
          <div class="bs-title"><span>Inventory · Инвентарь</span><span class="bs-sub">${inv.length} предметов</span></div>
          <div class="bs-grid inv">${invHtml}</div>
        </div>
        <div class="barrel-sheet barrel-right">
          <div class="bs-title"><span>Barrel · Бочка</span><span class="bs-sub">пусто</span></div>
          <div class="bs-grid store">${storeHtml}</div>
        </div>
      </div>`;
    const foot = `
      <div class="foot-note">Бочка на палубе или на берегу: здесь можно хранить припасы</div>
      <div class="foot-actions"><button class="btn btn-ghost btn-sm" data-action="back">Закрыть</button></div>`;
    return { head: { icon: '🛢', kicker: 'Barrel · Трюм', title: 'Инвентарь' }, body, foot };
  }

  // ---------------- Map ----------------
  _renderMap() {
    const g = this.game;
    const p = g.player, ship = g.ship;
    const here = g.player.mode === 'foot' ? g.world.islandForPoint(p.px, p.pz, 1.4) : ship.dockedIsland();
    const entries = g.contracts.entries();
    let legendEntries = '';
    for (const e of entries) {
      const meta = TYPE_META[e.type] || TYPE_META.hunt;
      legendEntries += `<div class="legend-row"><span class="legend-dot" style="background:${meta.color};color:${meta.color}"></span>${esc(e.title)}<b>${distText(Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z))}</b></div>`;
    }
    if (!legendEntries) legendEntries = `<div class="legend-row faint">Активных контрактов нет</div>`;

    const body = `
      <div class="map-grid">
        <div class="map-frame"><canvas id="map-canvas" width="860" height="604"></canvas></div>
        <div class="map-legend">
          <div class="legend-block">
            <div class="legend-title">«Морская Швабра»</div>
            <div class="legend-row">Прочность корпуса <b>${Math.ceil(ship.hp)} / ${ship.maxHp}</b></div>
            <div class="legend-row">Позиция судна <b>${Math.round(ship.x)}, ${Math.round(ship.z)}</b></div>
            <div class="legend-row">Вы находитесь <b>${here ? esc(here.name) : 'в открытом море'}</b></div>
          </div>
          <div class="legend-block">
            <div class="legend-title">Метки и цели</div>
            ${legendEntries}
          </div>
          <div class="legend-block">
            <div class="legend-title">Обозначения</div>
            <div class="legend-row"><span class="legend-dot" style="background:#e9bd58;color:#e9bd58"></span>Форпосты</div>
            <div class="legend-row"><span class="legend-dot" style="background:#c7a678;color:#c7a678"></span>Острова</div>
            <div class="legend-row"><span class="legend-dot" style="background:#e5574a;color:#e5574a"></span>Логова Владык Костей</div>
            <div class="legend-row"><span class="legend-dot" style="background:#c2473a;color:#c2473a"></span>Ваш корабль</div>
            <div class="legend-row"><span class="legend-dot" style="background:#f6ead0;color:#f6ead0"></span>Капитан</div>
          </div>
        </div>
      </div>`;
    const foot = `
      <div class="foot-note">Карта Проклятых морей · масштаб условный · координаты в морских саженях</div>
      <div class="foot-actions"><button class="btn btn-ghost btn-sm" data-action="close">Закрыть</button></div>`;
    return { head: { icon: '🧭', kicker: 'Навигационная карта', title: 'Проклятые моря' }, body, foot };
  }

  drawMap() {
    const cv = this.$('map-canvas');
    if (!cv) return;
    const ctx = cv.getContext('2d');
    const g = this.game;
    const W = 860, H = 604;
    const rnd = mulberry32(1337);
    const T = getTextures();

    // ----- blue-grey sea parchment -----
    const base = ctx.createLinearGradient(0, 0, W, H);
    base.addColorStop(0, '#cfdcde'); base.addColorStop(0.36, '#b7cad2'); base.addColorStop(0.7, '#9fb6c2'); base.addColorStop(1, '#8aa2b1');
    ctx.fillStyle = base; ctx.fillRect(0, 0, W, H);
    const warm = ctx.createRadialGradient(W * 0.5, -70, 30, W * 0.5, -70, W * 0.78);
    warm.addColorStop(0, 'rgba(255, 238, 202, 0.5)'); warm.addColorStop(0.42, 'rgba(255, 226, 178, 0.16)'); warm.addColorStop(1, 'rgba(255, 226, 178, 0)');
    ctx.fillStyle = warm; ctx.fillRect(0, 0, W, H);
    if (T.parchment?.image) {
      ctx.save(); ctx.globalAlpha = 0.18; ctx.globalCompositeOperation = 'overlay';
      ctx.drawImage(T.parchment.image, 0, 0, W, H); ctx.restore();
    }
    for (let i = 0; i < 56; i++) {
      const x = rnd() * W, y = rnd() * H, r = 18 + rnd() * 105;
      const stain = ctx.createRadialGradient(x, y, 0, x, y, r);
      const dark = rnd() > 0.42;
      stain.addColorStop(0, dark ? `rgba(38, 58, 72, ${(0.03 + rnd() * 0.06).toFixed(3)})` : `rgba(240, 247, 247, ${(0.04 + rnd() * 0.08).toFixed(3)})`);
      stain.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = stain; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    }
    ctx.save();
    ctx.strokeStyle = 'rgba(40, 62, 76, 0.06)'; ctx.lineWidth = 1;
    for (let i = 0; i < 90; i++) {
      const x = rnd() * W, y = rnd() * H, l = 5 + rnd() * 22, a = rnd() * TAU;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
    }
    ctx.restore();

    // ----- coordinate grid A–L / 5–10 -----
    const gx0 = 62, gy0 = 74, gx1 = W - 50, gy1 = H - 62;
    const cols = 12, rows = 6;
    ctx.save();
    ctx.strokeStyle = 'rgba(34, 56, 72, 0.44)'; ctx.lineWidth = 1;
    for (let i = 0; i <= cols; i++) { const x = gx0 + ((gx1 - gx0) * i) / cols; ctx.beginPath(); ctx.moveTo(x, gy0); ctx.lineTo(x, gy1); ctx.stroke(); }
    for (let j = 0; j <= rows; j++) { const y = gy0 + ((gy1 - gy0) * j) / rows; ctx.beginPath(); ctx.moveTo(gx0, y); ctx.lineTo(gx1, y); ctx.stroke(); }
    ctx.fillStyle = 'rgba(30, 50, 64, 0.86)';
    ctx.font = '700 17px Philosopher, Georgia, serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let i = 0; i < cols; i++) ctx.fillText(String.fromCharCode(65 + i), gx0 + ((gx1 - gx0) * (i + 0.5)) / cols, gy0 - 19);
    for (let j = 0; j < rows; j++) ctx.fillText(String(5 + j), gx0 - 21, gy0 + ((gy1 - gy0) * (j + 0.5)) / rows);
    ctx.restore();

    // ----- rhumb lines from the compass rose -----
    const roseX = W - 86, roseY = H - 120;
    ctx.save();
    ctx.beginPath(); ctx.rect(gx0, gy0, gx1 - gx0, gy1 - gy0); ctx.clip();
    ctx.strokeStyle = 'rgba(38, 58, 72, 0.11)'; ctx.lineWidth = 1;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU;
      ctx.beginPath(); ctx.moveTo(roseX, roseY); ctx.lineTo(roseX + Math.cos(a) * 1100, roseY + Math.sin(a) * 1100); ctx.stroke();
    }
    ctx.restore();

    // ----- map title -----
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(36, 54, 68, 0.9)';
    ctx.font = 'italic 700 23px Philosopher, Georgia, serif';
    ctx.fillText('THE SHORES OF PLENTY', W / 2, 168);
    ctx.font = '700 14px Philosopher, Georgia, serif';
    ctx.fillStyle = 'rgba(42, 62, 76, 0.84)';
    ctx.fillText('ПРОСТОРЫ ИЗОБИЛИЯ', W / 2, 192);
    ctx.strokeStyle = 'rgba(42, 62, 76, 0.55)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(W / 2 - 130, 203); ctx.lineTo(W / 2 - 14, 203); ctx.moveTo(W / 2 + 14, 203); ctx.lineTo(W / 2 + 130, 203); ctx.stroke();
    ctx.fillStyle = 'rgba(42, 62, 76, 0.75)';
    ctx.save(); ctx.translate(W / 2, 203); ctx.rotate(Math.PI / 4); ctx.fillRect(-3, -3, 6, 6); ctx.restore();
    ctx.restore();

    const s = 0.245;
    const tx = (x) => 430 + x * s;
    const ty = (z) => 302 + (z + 210) * s;

    // ----- ink waves & sea marks -----
    ctx.save();
    ctx.strokeStyle = 'rgba(38, 62, 76, 0.36)'; ctx.lineWidth = 1.2; ctx.lineCap = 'round';
    const rw = mulberry32(77);
    for (let i = 0; i < 64; i++) {
      const x = gx0 + 14 + rw() * (gx1 - gx0 - 28), y = gy0 + 14 + rw() * (gy1 - gy0 - 28);
      if (g.world.islands.some(isl => Math.hypot(x - tx(isl.cx), y - ty(isl.cz)) < isl.R * s + 26)) continue;
      ctx.beginPath(); ctx.moveTo(x - 12, y);
      ctx.quadraticCurveTo(x - 6, y - 4.5, x, y); ctx.quadraticCurveTo(x + 6, y + 4.5, x + 12, y);
      ctx.stroke();
      if (rw() > 0.5) { ctx.beginPath(); ctx.moveTo(x - 5, y + 6); ctx.quadraticCurveTo(x - 1, y + 3.5, x + 4, y + 6); ctx.stroke(); }
    }
    ctx.fillStyle = 'rgba(38, 62, 76, 0.3)';
    const rw2 = mulberry32(99);
    for (let i = 0; i < 42; i++) {
      const x = gx0 + 10 + rw2() * (gx1 - gx0 - 20), y = gy0 + 10 + rw2() * (gy1 - gy0 - 20);
      if (g.world.islands.some(isl => Math.hypot(x - tx(isl.cx), y - ty(isl.cz)) < isl.R * s + 20)) continue;
      ctx.beginPath(); ctx.arc(x, y, 1.3, 0, TAU); ctx.fill();
    }
    ctx.restore();

    const level = g.state.story.stage;
    const entries = g.contracts.entries();
    const objective = g.story.objective({ x: g.player.pos.x, z: g.player.pos.z });
    const ship = g.ship;
    const sx = tx(ship.x), sy = ty(ship.z);

    // ----- ink routes: ship -> objectives / contracts -----
    const drawRoute = (pos, color, dash) => {
      if (!pos) return;
      const ex = tx(pos.x), ey = ty(pos.z);
      const mx = (sx + ex) / 2 + (ey - sy) * 0.16;
      const my = (sy + ey) / 2 - (ex - sx) * 0.16;
      ctx.save();
      ctx.strokeStyle = color; ctx.lineWidth = 1.8; ctx.setLineDash(dash); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo(mx, my, ex, ey); ctx.stroke();
      ctx.restore();
    };
    for (const e of entries) drawRoute(e.pos, 'rgba(86, 46, 30, 0.55)', [7, 7]);
    if (objective?.pos && level !== 'free') drawRoute(objective.pos, 'rgba(142, 42, 26, 0.82)', [10, 6]);

    // ----- islands -----
    for (const isl of g.world.islands) {
      const cx = tx(isl.cx), cy = ty(isl.cz);
      const R = isl.R * s;
      const rand = mulberry32(isl.seed * 13 + 3);
      const n = 26;
      const pts = [];
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU;
        const rr = R * (0.86 + 0.18 * Math.sin(a * 3 + isl.seed) * 0.5 + 0.22 * rand());
        pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
      }
      const blobPath = () => {
        ctx.beginPath();
        for (let i = 0; i < n; i++) {
          const p0 = pts[i], p1 = pts[(i + 1) % n];
          const mx = (p0[0] + p1[0]) / 2, my = (p0[1] + p1[1]) / 2;
          if (i === 0) ctx.moveTo(mx, my); else ctx.quadraticCurveTo(p0[0], p0[1], mx, my);
        }
        const p0 = pts[0]; const pl = pts[n - 1];
        ctx.quadraticCurveTo(p0[0], p0[1], (pl[0] + p0[0]) / 2, (pl[1] + p0[1]) / 2);
        ctx.closePath();
      };
      const colors = {
        black_sand: ['#b1b284', '#6f804e'], lush: ['#b9cf8e', '#5f8c46'], swamp: ['#a8b089', '#5f7148'],
        volcanic: ['#a99f8c', '#6c5f52'], cursed: ['#a9c2b6', '#4f8072'], skull: ['#bcbba9', '#6f7468'],
        rocky: ['#c1c99e', '#708b58'], frost: ['#dbe4e1', '#9db4b4'],
      }[isl.biome] || ['#b8c991', '#678a4c'];
      ctx.save();
      ctx.globalAlpha = 0.26; ctx.fillStyle = '#5f9a92'; ctx.beginPath(); ctx.arc(cx, cy, R * 1.24, 0, TAU); ctx.fill();
      ctx.restore();
      ctx.save();
      ctx.strokeStyle = 'rgba(46, 78, 86, 0.3)'; ctx.lineWidth = 1; ctx.setLineDash([3, 5]);
      ctx.beginPath(); ctx.arc(cx, cy, R * 1.34 + 4, 0, TAU); ctx.stroke();
      ctx.restore();
      ctx.save();
      ctx.shadowColor = 'rgba(24, 42, 46, 0.42)'; ctx.shadowBlur = 6; ctx.shadowOffsetX = 2; ctx.shadowOffsetY = 3;
      blobPath(); ctx.fillStyle = colors[0]; ctx.fill();
      ctx.restore();
      blobPath(); ctx.strokeStyle = '#223a36'; ctx.lineWidth = 2.2; ctx.stroke();
      ctx.save();
      ctx.beginPath(); ctx.ellipse(cx, cy, R * 0.62, R * 0.54, isl.seed, 0, TAU);
      ctx.fillStyle = colors[1]; ctx.globalAlpha = 0.84; ctx.fill();
      ctx.globalAlpha = 0.55; ctx.strokeStyle = '#223a36'; ctx.lineWidth = 1; ctx.stroke();
      ctx.globalAlpha = 0.42;
      for (let h = -2; h <= 2; h++) {
        const hw = R * 0.38 * Math.sqrt(Math.max(0.1, 1 - (h / 2.6) ** 2));
        ctx.beginPath(); ctx.moveTo(cx - hw, cy + h * R * 0.16);
        ctx.quadraticCurveTo(cx, cy + h * R * 0.16 - 3, cx + hw, cy + h * R * 0.16);
        ctx.stroke();
      }
      ctx.fillStyle = '#2e4c34'; ctx.globalAlpha = 0.72;
      const tf = mulberry32(isl.seed * 7 + 5);
      for (let t = 0; t < 5; t++) {
        const a = tf() * TAU, rr = R * (0.26 + tf() * 0.42);
        const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr * 0.86;
        ctx.beginPath(); ctx.arc(x, y, 2.1, 0, TAU); ctx.fill();
        ctx.beginPath(); ctx.moveTo(x, y + 2); ctx.lineTo(x, y + 5.5); ctx.strokeStyle = '#2e4c34'; ctx.lineWidth = 1.1; ctx.stroke();
      }
      ctx.restore();

      if (isl.arena) {
        ctx.save();
        ctx.strokeStyle = isl.final ? 'rgba(132, 28, 22, 0.85)' : 'rgba(112, 42, 22, 0.72)';
        ctx.lineWidth = 1.6; ctx.setLineDash([4, 4]);
        ctx.beginPath(); ctx.arc(tx(isl.arena.x), ty(isl.arena.z), 5.5, 0, TAU); ctx.stroke();
        ctx.restore();
        ctx.save();
        ctx.fillStyle = isl.final ? '#7e1c14' : '#6d2a15';
        ctx.font = '700 13px Manrope, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('☠', tx(isl.arena.x), ty(isl.arena.z) + 0.5);
        ctx.restore();
      }

      if (isl.outpost) {
        ctx.save();
        const ax = tx(isl.dockEnd.x), ay = ty(isl.dockEnd.z);
        ctx.fillStyle = '#e6c27a'; ctx.strokeStyle = '#223a36'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(ax, ay, 5.2, 0, TAU); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#223a36'; ctx.beginPath(); ctx.arc(ax, ay, 1.8, 0, TAU); ctx.fill();
        ctx.restore();
      }

      const lx = cx, ly = cy + R + 16;
      ctx.save();
      ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      ctx.font = '700 13.5px Philosopher, Georgia, serif';
      ctx.lineWidth = 3.6; ctx.strokeStyle = 'rgba(228, 238, 238, 0.88)'; ctx.lineJoin = 'round';
      ctx.strokeText(isl.name, lx, ly);
      ctx.fillStyle = '#1f3330'; ctx.fillText(isl.name, lx, ly);
      if (isl.boss) {
        ctx.font = 'italic 400 11px Philosopher, Georgia, serif'; ctx.fillStyle = isl.final ? '#7e1c14' : '#4f3a22';
        ctx.strokeText(isl.boss.name, lx, ly + 13); ctx.fillText(isl.boss.name, lx, ly + 13);
      }
      ctx.restore();
    }

    // ----- treasure dig X -----
    for (const a of g.contracts.active) {
      if (a.type !== 'treasure') continue;
      const isl = g.world.getIslandById(a.targetIslandId);
      const ds = isl?.digSpots[a.digIndex];
      if (!ds) continue;
      const x = tx(ds.x), y = ty(ds.z);
      ctx.save();
      ctx.strokeStyle = '#8f2219'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x - 6, y - 6); ctx.lineTo(x + 6, y + 6); ctx.moveTo(x + 6, y - 6); ctx.lineTo(x - 6, y + 6); ctx.stroke();
      ctx.strokeStyle = 'rgba(240, 246, 246, 0.6)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(x, y, 10, 0, TAU); ctx.stroke();
      ctx.restore();
    }

    // ----- marker diamonds -----
    const drawMark = (pos, color, small = false) => {
      if (!pos) return;
      const x = tx(pos.x), y = ty(pos.z), r = small ? 5 : 7;
      ctx.save();
      ctx.translate(x, y); ctx.rotate(Math.PI / 4);
      ctx.shadowColor = color; ctx.shadowBlur = 8;
      ctx.fillStyle = color; ctx.fillRect(-r, -r, r * 2, r * 2);
      ctx.strokeStyle = '#243036'; ctx.lineWidth = 1.8; ctx.strokeRect(-r, -r, r * 2, r * 2);
      ctx.strokeStyle = '#f6ead0'; ctx.lineWidth = 0.9; ctx.strokeRect(-r + 2, -r + 2, r * 2 - 4, r * 2 - 4);
      ctx.restore();
    };
    for (const e of entries) {
      const meta = TYPE_META[e.type] || TYPE_META.hunt;
      drawMark(e.pos, meta.color, true);
    }
    if (objective?.pos && level !== 'free') drawMark(objective.pos, objective.color || '#e9bd58', false);

    // ----- red ship marker & player -----
    ctx.save();
    ctx.translate(sx, sy); ctx.rotate(ship.forwardBearing);
    ctx.shadowColor = 'rgba(30, 20, 14, 0.5)'; ctx.shadowBlur = 4; ctx.shadowOffsetX = 1; ctx.shadowOffsetY = 2;
    ctx.fillStyle = '#b23327'; ctx.strokeStyle = '#3a1410'; ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -15); ctx.lineTo(8, -5); ctx.lineTo(6, 9); ctx.lineTo(-6, 9); ctx.lineTo(-8, -5); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#d04a3a';
    ctx.beginPath(); ctx.moveTo(0, -13); ctx.lineTo(6.2, -3.5); ctx.lineTo(0, -3.5); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(0, -13); ctx.lineTo(-6.2, -3.5); ctx.lineTo(0, -3.5); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(58, 20, 16, 0.85)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.restore();

    const p = g.player;
    let ppx, ppz;
    if (p.mode === 'foot') { ppx = p.px; ppz = p.pz; } else { const lw = ship.localToWorldXZ(p.lx, p.lz); ppx = lw.x; ppz = lw.z; }
    ctx.save();
    ctx.fillStyle = '#f6ead0'; ctx.strokeStyle = '#223a36'; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.arc(tx(ppx), ty(ppz), 4.6, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(34, 58, 54, 0.5)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(tx(ppx), ty(ppz), 8, 0, TAU); ctx.stroke();
    ctx.restore();

    // ----- compass rose (bottom right) -----
    this._drawCompassRose(ctx, roseX, roseY, 44);

    // ----- folds -----
    ctx.save();
    ctx.strokeStyle = 'rgba(30, 50, 62, 0.14)'; ctx.lineWidth = 1.2;
    for (const fx of [W / 3, (2 * W) / 3]) {
      ctx.beginPath(); ctx.moveTo(fx, 12); ctx.lineTo(fx, H - 12); ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 246, 226, 0.22)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(fx + 2, 12); ctx.lineTo(fx + 2, H - 12); ctx.stroke();
      ctx.strokeStyle = 'rgba(30, 50, 62, 0.14)'; ctx.lineWidth = 1.2;
    }
    ctx.beginPath(); ctx.moveTo(12, H / 2); ctx.lineTo(W - 12, H / 2); ctx.stroke();
    ctx.restore();

    // ----- scale bar -----
    ctx.save();
    ctx.strokeStyle = 'rgba(30, 50, 60, 0.85)'; ctx.fillStyle = 'rgba(30, 50, 60, 0.85)'; ctx.lineWidth = 2;
    const bx = 330, by = H - 46, bl = 1000 * s;
    ctx.strokeRect(bx, by - 3, bl, 6);
    ctx.fillRect(bx, by - 3, bl / 2, 6);
    ctx.beginPath(); ctx.moveTo(bx, by - 8); ctx.lineTo(bx, by + 8); ctx.moveTo(bx + bl, by - 8); ctx.lineTo(bx + bl, by + 8); ctx.stroke();
    ctx.font = '700 11px Philosopher, Georgia, serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.fillText('1000 саженей', bx, by - 12);
    ctx.restore();

    // ----- torn / burnt dark edges -----
    const edgeRnd = mulberry32(4242);
    const edgePts = [];
    const step = 24;
    for (let x = 0; x <= W; x += step) edgePts.push([x, 2 + edgeRnd() * 18 + (edgeRnd() > 0.72 ? edgeRnd() * 14 : 0)]);
    for (let y = 0; y <= H; y += step) edgePts.push([W - 2 - edgeRnd() * 18 - (edgeRnd() > 0.72 ? edgeRnd() * 14 : 0), y]);
    for (let x = W; x >= 0; x -= step) edgePts.push([x, H - 2 - edgeRnd() * 18 - (edgeRnd() > 0.72 ? edgeRnd() * 14 : 0)]);
    for (let y = H; y >= 0; y -= step) edgePts.push([2 + edgeRnd() * 18 + (edgeRnd() > 0.72 ? edgeRnd() * 14 : 0), y]);
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, W, H);
    edgePts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = '#1d1410'; ctx.fill('evenodd');
    ctx.beginPath();
    edgePts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    ctx.strokeStyle = 'rgba(74, 44, 24, 0.85)'; ctx.lineWidth = 6; ctx.stroke();
    ctx.strokeStyle = 'rgba(20, 12, 8, 0.8)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.restore();
    ctx.save();
    const scraps = [
      [42, 48, 15, 0.5, '#9fb4bc'], [W - 60, 92, 12, -0.65, '#97adb6'], [72, H - 48, 14, 0.9, '#a2b6be'],
      [W - 122, H - 44, 11, -0.3, '#93a9b3'], [W - 36, H - 168, 9, 1.25, '#8fa5af'], [188, 40, 9, -0.2, '#a6b9c0'],
    ];
    for (const [x, y, r, rot, col] of scraps) {
      ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
      ctx.shadowColor = 'rgba(0, 0, 0, 0.5)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 2;
      ctx.beginPath(); ctx.moveTo(-r, -r * 0.5); ctx.lineTo(r * 0.8, -r * 0.7); ctx.lineTo(r, r * 0.5); ctx.lineTo(-r * 0.6, r * 0.7); ctx.closePath();
      ctx.fillStyle = col; ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(36, 26, 18, 0.75)'; ctx.lineWidth = 1.4; ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
    const vg = ctx.createRadialGradient(W / 2, H / 2, W * 0.3, W / 2, H / 2, W * 0.72);
    vg.addColorStop(0, 'rgba(0, 0, 0, 0)'); vg.addColorStop(1, 'rgba(24, 34, 38, 0.38)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  }

  _roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  }

  _drawCompassRose(ctx, cx, cy, r) {
    ctx.save();
    ctx.translate(cx, cy);
    const ink = 'rgba(28, 46, 56, 0.9)';
    ctx.strokeStyle = ink; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.stroke();
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(0, 0, r * 0.8, 0, TAU); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, r * 0.24, 0, TAU); ctx.stroke();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU;
      const major = i % 4 === 0;
      const mid = i % 2 === 0;
      const len = major ? r * 0.92 : mid ? r * 0.66 : r * 0.42;
      const w = major ? 7 : mid ? 4.5 : 3;
      ctx.save(); ctx.rotate(a);
      ctx.beginPath(); ctx.moveTo(0, -len); ctx.lineTo(w, 0); ctx.lineTo(0, 0); ctx.closePath();
      ctx.fillStyle = major ? ink : 'rgba(52, 78, 92, 0.76)'; ctx.fill();
      ctx.beginPath(); ctx.moveTo(0, -len); ctx.lineTo(-w, 0); ctx.lineTo(0, 0); ctx.closePath();
      ctx.fillStyle = major ? 'rgba(226, 236, 236, 0.94)' : 'rgba(208, 222, 224, 0.82)'; ctx.fill();
      ctx.strokeStyle = ink; ctx.lineWidth = 0.9; ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = 'rgba(230, 240, 240, 0.96)'; ctx.strokeStyle = ink; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(0, 0, r * 0.16, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(0, 0, r * 0.055, 0, TAU); ctx.fill();
    ctx.font = '700 14px Philosopher, Georgia, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#1f3338';
    ctx.fillText('С', 0, -r - 10);
    ctx.fillText('Ю', 0, r + 11);
    ctx.fillText('В', r + 11, 0);
    ctx.fillText('З', -r - 11, 0);
    ctx.restore();
  }

  // ---------------- Pause ----------------
  _renderPause() {
    const g = this.game;
    const st = g.state;
    const obj = g.currentObjective;
    const tip = TIPS[Math.floor(Math.random() * TIPS.length)];
    const body = `
      <div class="pause-layout">
        <nav class="pause-nav" aria-label="Пауза">
          <button class="pause-item primary" data-action="pause-resume"><span class="pi-glyph">▶</span><span class="pi-label">Продолжить</span><kbd>Esc</kbd></button>
          <button class="pause-item" data-action="pause-journal"><span class="pi-glyph">📖</span><span class="pi-label">Судовой журнал</span><kbd>J</kbd></button>
          <button class="pause-item" data-action="pause-map"><span class="pi-glyph">🧭</span><span class="pi-label">Карта</span><kbd>M</kbd></button>
          <button class="pause-item" data-action="pause-settings"><span class="pi-glyph">⚙</span><span class="pi-label">Настройки</span></button>
          <button class="pause-item" data-action="pause-controls"><span class="pi-glyph">⌨</span><span class="pi-label">Управление</span></button>
          <button class="pause-item danger" data-action="pause-menu"><span class="pi-glyph">⚓</span><span class="pi-label">Выйти в меню</span></button>
        </nav>
        <aside class="pause-side">
          <div class="pause-hero">
            <div class="ph-ico">⚓</div>
            <div class="ph-title">${esc(STAGE_TITLES[st.story.stage] || 'Проклятые моря')}</div>
            <div class="ph-text">${esc(obj ? obj.text : 'Исследуйте Проклятые моря')}</div>
          </div>
          <div class="pause-tip"><b>Совет капитана</b>${esc(tip)}</div>
          <div class="pause-keys"><span><kbd>Esc</kbd> продолжить</span><span><kbd>↵</kbd> выбрать</span></div>
        </aside>
      </div>`;
    return { head: { icon: '⏸', kicker: 'Game Options · Игра приостановлена', title: 'Пауза' }, body, foot: '' };
  }

  // ---------------- Settings ----------------
  _renderSettings() {
    const g = this.game;
    const s = g.settings;
    const tab = this.settingsTab || 'controls';
    const paneClass = (id) => `settings-pane ${tab === id ? 'active' : ''}${tab === id ? '' : ' hidden'}`;
    const navHtml = SETTINGS_TABS.map((t) => `<button class="settings-tab ${tab === t.id ? 'active' : ''}" data-action="settings-tab" data-id="${t.id}"><span class="st-glyph">${t.glyph}</span><span>${t.label}</span></button>`).join('');

    const slider = (key, label, desc, min, max, step, fmt) => {
      const val = Number(s[key] ?? min);
      const fill = clamp(((val - min) / (max - min)) * 100, 0, 100);
      const valText = fmt === 'pct' ? `${Math.round(val * 100)}%` : (fmt === 'x' ? `${Number(val).toFixed(2)}×` : `${Math.round(val)}°`);
      return `<div class="set-row">
        <div><div class="set-label">${label}</div><div class="set-desc">${desc}</div></div>
        <div class="set-control">
          <input class="range" type="range" min="${min}" max="${max}" step="${step}" value="${val}" data-setting="${key}" data-fmt="${fmt}" style="--fill:${fill}%" aria-label="${label}" />
          <span class="set-val">${valText}</span>
        </div>
      </div>`;
    };
    const toggle = (key, label, desc) => `<div class="set-row">
        <div><div class="set-label">${label}</div><div class="set-desc">${desc}</div></div>
        <div class="set-control"><label class="switch"><input type="checkbox" data-setting="${key}" ${s[key] ? 'checked' : ''} aria-label="${label}" /><span></span></label></div>
      </div>`;
    const select = (key, label, desc, opts) => `<div class="set-row">
        <div><div class="set-label">${label}</div><div class="set-desc">${desc}</div></div>
        <div class="set-control">
          <select class="select" data-setting="${key}" aria-label="${label}">
            ${opts.map(([v, l]) => `<option value="${v}" ${String(s[key]) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
        </div>
      </div>`;
    const gfxSelect = (key, label, desc) => select(key, label, desc, Object.entries(QUALITY_LABELS));

    let gfxInfoHtml = '';
    try {
      const info = typeof g.getGraphicsInfo === 'function' ? g.getGraphicsInfo() : null;
      if (info && (info.gpu || info.recommended || info.preset)) {
        const recKey = typeof info.recommended === 'string' ? info.recommended : (typeof info.preset === 'string' ? info.preset : '');
        const recLabel = QUALITY_LABELS[recKey] || recKey;
        const parts = [];
        if (info.gpu) parts.push(`<span><b>GPU:</b> ${esc(info.gpu)}</span>`);
        if (recLabel) parts.push(`<span><b>Рекомендация:</b> ${esc(recLabel)}</span>`);
        gfxInfoHtml = `<div class="gfx-info">${parts.join('')}</div>`;
      }
    } catch (e) { gfxInfoHtml = ''; }

    const body = `
      <div class="settings-shell">
        <nav class="settings-nav" aria-label="Категории настроек">${navHtml}</nav>
        <div class="settings-content">
          <section class="${paneClass('controls')}" data-pane="controls">
            <div class="set-section">
              <div class="set-section-title">Управление и камера</div>
              <div class="set-list">
                ${slider('sensitivity', 'Чувствительность мыши', 'Скорость поворота камеры', 0.3, 2.5, 0.05, 'x')}
                ${toggle('inversion', 'Инверсия мыши', 'Инвертировать вертикальный обзор')}
                ${slider('fov', 'Угол обзора', 'Ширина поля зрения камеры', 60, 95, 1, 'deg')}
              </div>
            </div>
          </section>
          <section class="${paneClass('sound')}" data-pane="sound">
            <div class="set-section">
              <div class="set-section-title">Звук</div>
              <div class="set-list">
                ${slider('master', 'Общая громкость', 'Громкость всех звуков игры', 0, 1, 0.01, 'pct')}
                ${slider('music', 'Музыка', 'Громкость генеративных тем: море, штиль, босс', 0, 1, 0.01, 'pct')}
                ${slider('sfx', 'Эффекты', 'Выстрелы, удары, шаги, море и ветер', 0, 1, 0.01, 'pct')}
                ${toggle('muteMusic', 'Без музыки', 'Оставить только шум моря, ветер и эффекты')}
              </div>
            </div>
          </section>
          <section class="${paneClass('graphics')}" data-pane="graphics">
            <div class="set-section">
              <div class="set-section-title">Качество графики</div>
              <div class="set-list">
                ${select('quality', 'Пресет графики', 'Общий профиль: синхронизирует тени, воду, отражения и эффекты', Object.entries(QUALITY_LABELS))}
              </div>
              <div class="gfx-actions">
                <button class="btn btn-teal btn-sm" data-action="auto-graphics"><span class="btn-glyph">✦</span>Определить автоматически</button>
                <button class="btn btn-ghost btn-sm" data-action="reset-graphics">Сбросить графику</button>
              </div>
              ${gfxInfoHtml}
            </div>
            <div class="set-section">
              <div class="set-section-title">Разрешение и кадры</div>
              <div class="set-list">
                ${slider('resolutionScale', 'Масштаб разрешения', 'Множитель внутреннего разрешения рендера', 0.5, 1, 0.05, 'pct')}
                ${toggle('adaptiveResolution', 'Адаптивное разрешение', 'Автоматически снижать разрешение при просадке FPS')}
                ${toggle('vsync', 'Вертикальная синхронизация', 'Убирает разрывы кадров; ограничивает частоту экрана')}
                ${select('frameLimit', 'Ограничение FPS', 'Работает при выключенной вертикальной синхронизации', Object.entries(FRAME_LIMIT_LABELS))}
              </div>
            </div>
            <div class="set-section">
              <div class="set-section-title">Детализация мира</div>
              <div class="set-list">
                ${gfxSelect('shadowQuality', 'Качество теней', 'Детализация теней от солнца и объектов')}
                ${gfxSelect('waterQuality', 'Качество воды', 'Детализация волн, пены и шейдера океана')}
                ${gfxSelect('reflectionQuality', 'Качество отражений', 'Отражения неба и света на воде')}
                ${gfxSelect('textureQuality', 'Качество текстур', 'Анизотропная фильтрация и чёткость поверхностей')}
                ${gfxSelect('particleQuality', 'Качество частиц', 'Брызги, дым, искры и прочие эффекты')}
              </div>
            </div>
            <div class="set-section">
              <div class="set-section-title">Сглаживание и эффекты</div>
              <div class="set-list">
                ${select('antiAliasing', 'Сглаживание', 'Метод устранения «лесенок» на краях', Object.entries(AA_LABELS))}
                ${toggle('ambientOcclusion', 'Затенение окружения (GTAO)', 'Контактные тени и глубина в закоулках')}
                ${toggle('bloom', 'Свечение (Bloom)', 'Мягкое свечение ярких источников света')}
                ${toggle('vignette', 'Виньетка', 'Затемнение краёв экрана для атмосферы')}
              </div>
            </div>
          </section>
          <section class="${paneClass('keys')}" data-pane="keys">
            <div class="controls-grid">${this._controlsRows()}</div>
          </section>
        </div>
      </div>`;
    const foot = `<div class="foot-note">Настройки сохраняются автоматически</div>
      <div class="foot-actions">
        <button class="btn btn-ghost btn-sm" data-action="reset-settings">Сбросить</button>
        <button class="btn btn-primary btn-sm" data-action="back">${this.panelData.from === 'pause' ? 'Назад к паузе' : 'Готово'}</button>
      </div>`;
    return { head: { icon: '⚙', kicker: 'SETTINGS', title: 'Настройки' }, body, foot };
  }

  // ---------------- Controls ----------------
  _controlsRows() {
    const keys = (...ks) => ks.map(k => `<kbd>${k}</kbd>`).join('');
    const row = (name, keysHtml) => `<div class="ctrl-row"><span class="cr-name">${name}</span><span class="ctrl-keys">${keysHtml}</span></div>`;
    return `
        <div class="section-title ctrl-group-title">На суше</div>
        ${row('Движение', keys('W', 'A', 'S', 'D'))}
        ${row('Бег', keys('Shift'))}
        ${row('Прыжок', keys('Пробел'))}
        ${row('Обзор', keys('Мышь'))}
        ${row('Атака / выстрел', keys('ЛКМ'))}
        ${row('Сабля / пистоль / мушкетон', `${keys('1')} ${keys('2')} ${keys('3')}`)}
        ${row('Сменить оружие', keys('Колесо мыши'))}
        ${row('Взаимодействие / диалог', keys('E'))}
        ${row('Выпить ром (+45 HP)', keys('Q'))}
        <div class="section-title ctrl-group-title">Корабль</div>
        ${row('Подняться на борт / сойти на берег', keys('E'))}
        ${row('Встать за штурвал', keys('E'))}
        ${row('Паруса: поднять / убрать', `${keys('W')} ${keys('S')}`)}
        ${row('Руль: лево / право', `${keys('A')} ${keys('D')}`)}
        ${row('Отпустить штурвал', keys('E'))}
        <div class="section-title ctrl-group-title">Интерфейс</div>
        ${row('Судовой журнал', keys('J'))}
        ${row('Карта', keys('M'))}
        ${row('Пауза / закрыть окно', keys('Esc'))}`;
  }

  _renderControls() {
    const body = `<div class="controls-grid">${this._controlsRows()}</div>`;
    const foot = `<div class="foot-note">Шпаргалку можно открыть в любой момент: Esc → «Управление»</div>
      <div class="foot-actions"><button class="btn btn-primary btn-sm" data-action="back">${this.panelData.from === 'pause' ? 'Назад к паузе' : 'Понятно'}</button></div>`;
    return { head: { icon: '⌨', kicker: 'Управление', title: 'Как держать штурвал' }, body, foot };
  }

  // ---------------- About ----------------
  _renderAbout() {
    const body = `
      <div class="about-text">
        <p><b>«Проклятые моря: Пират и Швабра»</b> — пиратская приключенческая игра в открытом мире, вдохновлённая классикой морских авантюр. Вы — капитан, чей корабль «Морская Швабра» пошёл ко дну в бою с Адмиралом Костяным Когтем, но был возвращён со дна призрачным боцманом Биллом.</p>
        <p>Три Владыки Костей охраняют Ключи Мертвецов. Победите их, откройте Могилу на Острове Черепа и бросьте вызов Адмиралу. А до тех пор — бороздите десять островов, берите контракты, копите золото, улучшайте корабль и собирайте скины оружия.</p>
        <div class="about-list">
          <div class="about-item"><b>Открытый мир</b>10 островов с уникальными биомами, форпосты, лагеря скелетов, арены боссов.</div>
          <div class="about-item"><b>Живое море</b>Волны Герстнера, плавучесть корабля, пена у берегов, кильватер, смена дня и ночи.</div>
          <div class="about-item"><b>Ветер и паруса</b>Направление ветра влияет на скорость хода, паруса, флаги и облака.</div>
          <div class="about-item"><b>Бой и добыча</b>Сабля с комбо, пистоль, мушкетон; 4 скина на каждое оружие; 4 Владыки Костей.</div>
          <div class="about-item"><b>Контракты и верфь</b>Охота, клады и доставка грузов; улучшения парусов, корпуса, руля и трюма.</div>
          <div class="about-item"><b>Технологии</b>Three.js, WebGL2, процедурные текстуры и звук (WebAudio), без внешних ассетов.</div>
        </div>
      </div>`;
    const foot = `<div class="foot-note">Сюжет и персонажи оригинальны. Вдохновлено духом пиратских приключений.</div>
      <div class="foot-actions"><button class="btn btn-primary btn-sm" data-action="back">Назад</button></div>`;
    return { head: { icon: '✦', kicker: 'Об игре', title: 'Проклятые моря' }, body, foot };
  }

  // ---------------- Confirm ----------------
  _renderConfirm(d) {
    const body = `
      <div class="confirm-body">
        <div class="cf-icon">${d.icon || '⚠'}</div>
        <div class="cf-text">${d.text || ''}</div>
        <div class="confirm-actions">
          <button class="btn btn-ghost" data-action="confirm-no">Отмена</button>
          <button class="btn ${d.danger ? 'btn-danger' : 'btn-primary'}" data-action="confirm-yes">${esc(d.yes || 'Подтвердить')}</button>
        </div>
      </div>`;
    return { head: { icon: d.icon || '⚠', kicker: d.kicker || 'Подтверждение', title: d.title || 'Вы уверены?' }, body, foot: '' };
  }

  // =========================================================================
  // Dialogue
  // =========================================================================
  get dialogueOpen() { return !!this._dialogue; }

  startDialogue(lines, opts = {}) {
    this._dialogue = { lines, index: 0, onDone: opts.onDone || null, meta: opts.meta || null };
    this.dialogue.classList.remove('hidden');
    this._renderDialogue();
  }

  _renderDialogue() {
    const dlg = this._dialogue;
    if (!dlg) return;
    const [speaker, text] = dlg.lines[dlg.index];
    this.$('dlg-speaker').textContent = speaker;
    const el = this.$('dlg-text');
    el.textContent = text;
    el.classList.remove('dlg-anim'); void el.offsetWidth; el.classList.add('dlg-anim');
    this.$('dlg-dots').innerHTML = dlg.lines.map((_, i) => `<i class="${i === dlg.index ? 'on' : (i < dlg.index ? 'done' : '')}"></i>`).join('');
    this.$('dlg-count').textContent = `${dlg.index + 1} / ${dlg.lines.length}`;
  }

  advanceDialogue() {
    const dlg = this._dialogue;
    if (!dlg) return false;
    if (dlg.index < dlg.lines.length - 1) {
      dlg.index++;
      this.game.audio?.play('click');
      this._renderDialogue();
      return true;
    }
    const onDone = dlg.onDone;
    this._dialogue = null;
    this.dialogue.classList.add('hidden');
    this.game.audio?.play('uiClose');
    if (onDone) onDone();
    return true;
  }

  hideDialogue() {
    this._dialogue = null;
    this.dialogue.classList.add('hidden');
  }

  // =========================================================================
  // Prologue data is exported from Story.js
  // =========================================================================
  get prologueStepIndex() { return this.prologueStep; }

  // =========================================================================
  // Toasts & banners
  // =========================================================================
  toast(title, text, opts = {}) {
    const el = document.createElement('div');
    el.className = `toast ${opts.type || ''} ${opts.small ? 'small' : ''}`;
    el.innerHTML = `<div class="toast-icon">${opts.icon || '✦'}</div><div><div class="toast-title">${esc(title)}</div><div class="toast-text">${text}</div></div>`;
    this.toasts.appendChild(el);
    while (this.toasts.children.length > 5) this.toasts.removeChild(this.toasts.firstElementChild);
    const life = opts.life ?? (opts.small ? 3000 : 4300);
    setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 360);
    }, life);
  }

  banner(title, subtitle = '', opts = {}) {
    this._bannerQueue.push({ title, subtitle, opts });
    if (!this._bannerBusy) this._pumpBanner();
  }

  _pumpBanner() {
    const next = this._bannerQueue.shift();
    if (!next) { this._bannerBusy = false; return; }
    this._bannerBusy = true;
    this.$('banner-title').textContent = next.title;
    this.$('banner-sub').textContent = next.subtitle || '';
    this.bannerEl.classList.remove('hidden');
    this.bannerEl.classList.remove('show'); void this.bannerEl.offsetWidth; this.bannerEl.classList.add('show');
    setTimeout(() => {
      this.bannerEl.classList.add('hidden'); this.bannerEl.classList.remove('show');
      setTimeout(() => this._pumpBanner(), 280);
    }, 4500);
  }

  hideBanner() {
    this._bannerQueue.length = 0;
    this.bannerEl.classList.add('hidden'); this.bannerEl.classList.remove('show');
  }

  // =========================================================================
  // Hint
  // =========================================================================
  setHint(hint) {
    if (!hint) { this.hideHint(); return; }
    const h = this.hint;
    if (h._text !== hint.text) { h._text = hint.text; this.$('hint-text').textContent = hint.text; }
    const key = hint.key || 'E';
    if (h._key !== key) { h._key = key; this.$('hint-key').textContent = key; }
    h.classList.toggle('holding', !!hint.hold);
    h.classList.toggle('warn', !!hint.warn);
    h.classList.toggle('steer', !!hint.steer);
    if (hint.hold) {
      const pct = Math.round(clamp(hint.progress || 0, 0, 1) * 100);
      if (h._pct !== pct) { h._pct = pct; this.$('hint-fill').style.width = pct + '%'; }
    } else if (h._pct) { h._pct = 0; this.$('hint-fill').style.width = '0%'; }
    if (this._hintVisible !== true) { this._hintVisible = true; h.classList.remove('hidden'); }
  }

  hideHint() {
    if (this._hintVisible === false) return;
    this._hintVisible = false;
    this.hint.classList.add('hidden');
  }

  // =========================================================================
  // Compass canvas
  // =========================================================================
  _initCompassCanvas() {
    const c = this.compCanvas;
    if (!c) return;
    const rect = c.getBoundingClientRect();
    const w = Math.max(100, rect.width || 640), h = Math.max(20, rect.height || 56);
    this._compassDpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = Math.round(w * this._compassDpr);
    c.height = Math.round(h * this._compassDpr);
    this._compassSize = { w, h };
  }

  drawCompass(heading, windFrom, markers = []) {
    const ctx = this.compCtx;
    if (!ctx) return;
    const c = this.compCanvas;
    const dpr = this._compassDpr;
    const w = c.width / dpr, h = c.height / dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const cx = w / 2, cy = h / 2;
    const pxPerRad = 232;
    const clipHalf = cx + 20;

    // faint horizon line
    ctx.strokeStyle = 'rgba(255,255,255,0.06)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, cy + 9); ctx.lineTo(w, cy + 9); ctx.stroke();

    const drawTick = (bearing, major, label, sub) => {
      const rel = wrapAngle(bearing - heading);
      const x = cx + rel * pxPerRad;
      if (Math.abs(x - cx) > clipHalf) return;
      const edge = 1 - clamp((Math.abs(x - cx) - cx * 0.62) / (cx * 0.38), 0, 1);
      const alpha = clamp(edge, 0, 1);
      if (major) {
        ctx.globalAlpha = alpha * (label ? 1 : 0.8);
        ctx.fillStyle = label ? (label.length === 1 ? '#fff1cf' : '#f6d98a') : '#c8d3df';
        ctx.font = `${label && label.length === 1 ? '700 21px Philosopher, Georgia, serif' : '700 13px Manrope, sans-serif'}`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.shadowColor = 'rgba(0,0,0,0.8)'; ctx.shadowBlur = 6;
        ctx.fillText(label || sub, x, cy - (label ? 3 : 0));
        ctx.shadowBlur = 0;
      }
      ctx.globalAlpha = alpha * (major ? 0.85 : 0.45);
      ctx.strokeStyle = major ? '#f6d98a' : '#9fb2c6';
      ctx.lineWidth = major ? 2 : 1.2;
      const th = major ? 13 : 7;
      ctx.beginPath(); ctx.moveTo(x, cy + 28 - th); ctx.lineTo(x, cy + 28); ctx.stroke();
      if (sub) {
        ctx.globalAlpha = alpha * 0.55; ctx.fillStyle = '#b7c6d6';
        ctx.font = '600 9.5px Manrope, sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(sub, x, cy + 14);
      }
      ctx.globalAlpha = 1;
    };

    for (let deg = 0; deg < 360; deg += 5) {
      const b = (deg * Math.PI) / 180;
      const is45 = deg % 45 === 0;
      const is15 = deg % 15 === 0;
      if (is45) {
        const lbl = compassLabel(b);
        drawTick(b, true, lbl, is15 && deg % 90 !== 0 ? null : null);
      } else if (is15) {
        drawTick(b, true, null, String(deg));
      } else {
        drawTick(b, false, null, null);
      }
    }

    // wind marker (chevron where wind comes from)
    {
      const rel = wrapAngle(windFrom - heading);
      const x = clamp(cx + rel * pxPerRad, 18, w - 18);
      ctx.fillStyle = 'rgba(69, 220, 207, 0.95)';
      ctx.shadowColor = 'rgba(69, 220, 207, 0.8)'; ctx.shadowBlur = 8;
      ctx.beginPath(); ctx.moveTo(x, 5); ctx.lineTo(x - 5.5, 14); ctx.lineTo(x + 5.5, 14); ctx.closePath(); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(69, 220, 207, 0.55)'; ctx.fillRect(x - 1, 14, 2, 6);
    }

    // markers
    for (const m of markers) {
      const rel = wrapAngle(m.bearing - heading);
      const x = clamp(cx + rel * pxPerRad, 14, w - 14);
      ctx.save();
      ctx.translate(x, cy - 2); ctx.rotate(Math.PI / 4);
      ctx.fillStyle = m.color || '#ffd166';
      ctx.shadowColor = m.color || '#ffd166'; ctx.shadowBlur = 8;
      ctx.fillRect(-4.5, -4.5, 9, 9);
      ctx.strokeStyle = '#fff7e2'; ctx.lineWidth = 1.4; ctx.strokeRect(-4.5, -4.5, 9, 9);
      ctx.restore();
    }
  }

  // =========================================================================
  // World markers
  // =========================================================================
  updateMarkers(camera, list) {
    const W = window.innerWidth, H = window.innerHeight;
    const seen = new Set();
    camera.updateMatrixWorld();
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    const m = camera.matrixWorldInverse.elements;
    const pr = camera.projectionMatrix.elements;
    for (const item of list) {
      if (!item || item.pos == null) continue;
      const key = item.id;
      seen.add(key);
      let el = this._markers.get(key);
      if (!el) {
        el = document.createElement('div');
        el.className = `marker ${item.primary ? '' : 'secondary'} ${item.boss ? 'boss' : ''}`;
        el.innerHTML = `<div class="mk-diamond"></div><div class="mk-label"></div><div class="mk-dist"></div>`;
        this.markersLayer.appendChild(el);
        this._markers.set(key, el);
      }
      el.className = `marker ${item.primary ? '' : 'secondary'} ${item.boss ? 'boss' : ''}`;
      el.style.setProperty('--c', item.color || '#ffd166');
      if (el._label !== item.label) { el._label = item.label; el.querySelector('.mk-label').textContent = item.label; }
      // project world position into view space
      const wx = item.pos.x, wy = item.pos.y, wz = item.pos.z;
      const cx = m[0] * wx + m[4] * wy + m[8] * wz + m[12];
      const cy = m[1] * wx + m[5] * wy + m[9] * wz + m[13];
      const cz = m[2] * wx + m[6] * wy + m[10] * wz + m[14];
      const inFront = cz < -0.5;
      let sx, sy, visible = true;
      const maxDist = item.maxDist ?? 560;
      if (item.dist > maxDist) visible = false;
      if (inFront) {
        const clipX = pr[0] * cx + pr[8] * cz + pr[12];
        const clipY = pr[5] * cy + pr[9] * cz + pr[13];
        const clipW = pr[11] * cz + pr[15];
        const w2 = Math.abs(clipW) > 1e-5 ? clipW : -cz;
        const nx = clipX / w2, ny = clipY / w2;
        sx = (nx * 0.5 + 0.5) * W; sy = (-ny * 0.5 + 0.5) * H;
      } else {
        const dx = cx, dy = -cy;
        const l = Math.hypot(dx, dy) || 1;
        sx = W / 2 + (dx / l) * W * 0.44; sy = H / 2 + (dy / l) * H * 0.4;
      }
      const mx = item.primary ? 60 : 46, topM = 118, botM = 150;
      const clampedX = clamp(sx, mx, W - mx), clampedY = clamp(sy, topM, H - botM);
      const off = (!inFront || clampedX !== sx || clampedY !== sy);
      el.style.transform = `translate(${clampedX.toFixed(1)}px, ${clampedY.toFixed(1)}px) translate(-50%, -100%)`;
      el.style.opacity = visible ? (off ? '0.82' : '1') : '0';
      el.style.display = visible ? 'flex' : 'none';
      const dt = distText(item.dist);
      if (el._dist !== dt) { el._dist = dt; el.querySelector('.mk-dist').textContent = dt; }
    }
    for (const [key, el] of this._markers) {
      if (!seen.has(key)) { el.remove(); this._markers.delete(key); }
    }
  }

  clearMarkers() {
    for (const [, el] of this._markers) el.remove();
    this._markers.clear();
  }

  // =========================================================================
  // Enemy nameplates (projected like markers, no diamond/distance)
  // =========================================================================
  updateEnemyPlates(camera, list) {
    const layer = this.enemyPlatesLayer;
    if (!layer) return;
    const W = window.innerWidth, H = window.innerHeight;
    const seen = new Set();
    camera.updateMatrixWorld();
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    for (const item of list) {
      if (!item || !item.pos) continue;
      const key = item.e;
      seen.add(key);
      let el = this._plates.get(key);
      if (!el) {
        el = document.createElement('div');
        el.className = 'enemy-plate';
        el.innerHTML = '<span class="ep-name"></span><span class="ep-bar"><i></i></span>';
        layer.appendChild(el);
        this._plates.set(key, el);
      }
      if (el._label !== item.label) { el._label = item.label; el.firstElementChild.textContent = item.label; }
      const cls = `enemy-plate ${item.kind === 'gunner' ? 'gunner' : ''}`;
      if (el._cls !== cls) { el._cls = cls; el.className = cls; }
      const pf = this._project(camera, item.pos.x, item.pos.y, item.pos.z);
      const visible = pf.front && item.dist <= 28;
      if (visible) {
        const mx = 40, topM = 96, botM = 120;
        const x = clamp(pf.x, mx, W - mx), y = clamp(pf.y, topM, H - botM);
        el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
        el.style.opacity = '1';
        el.style.display = 'flex';
        const pct = `${(clamp(item.hpFrac, 0, 1) * 100).toFixed(0)}%`;
        if (el._hp !== pct) { el._hp = pct; el.querySelector('.ep-bar i').style.width = pct; }
      } else {
        el.style.display = 'none';
      }
    }
    for (const [key, el] of this._plates) {
      if (!seen.has(key)) { el.remove(); this._plates.delete(key); }
    }
  }

  _clearPlates() {
    for (const [, el] of this._plates) el.remove();
    this._plates.clear();
  }

  _project(camera, x, y, z) {
    const m = camera.matrixWorldInverse.elements;
    const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
    const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
    const cz = m[2] * x + m[6] * y + m[10] * z + m[14];
    const out = this._proj;
    out.front = cz < -0.5;
    if (out.front) {
      const p = camera.projectionMatrix.elements;
      const clipX = p[0] * cx + p[8] * cz + p[12];
      const clipY = p[5] * cy + p[9] * cz + p[13];
      const clipW = p[11] * cz + p[15];
      const w2 = Math.abs(clipW) > 1e-5 ? clipW : -cz;
      out.x = ((clipX / w2) * 0.5 + 0.5) * window.innerWidth;
      out.y = (-(clipY / w2) * 0.5 + 0.5) * window.innerHeight;
    } else {
      out.x = window.innerWidth / 2; out.y = window.innerHeight / 2;
    }
    return out;
  }

  // Stylised "CAPTAIN ... DEFEATED" banner (gameplay may call after boss/captain kill)
  showDefeat(name = 'Капитан') {
    const el = this.$('defeat-banner');
    if (!el) return;
    const nameEl = this.$('defeat-name');
    if (nameEl) nameEl.textContent = String(name).toUpperCase();
    el.classList.remove('hidden');
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    clearTimeout(this._defeatTimer);
    this._defeatTimer = setTimeout(() => {
      el.classList.remove('show');
      el.classList.add('hidden');
    }, 4200);
  }

  hideDefeat() {
    const el = this.$('defeat-banner');
    if (!el) return;
    clearTimeout(this._defeatTimer);
    el.classList.remove('show');
    el.classList.add('hidden');
  }

  _setOverlays(curse, underwater, on) {
    const fxCurse = this.$('fx-curse');
    if (fxCurse) {
      const c = on ? clamp(curse, 0, 1) : 0;
      const q = Math.round(c * 50) / 50;
      if (q !== this._curseShown) { this._curseShown = q; fxCurse.style.opacity = q.toFixed(2); }
    }
    const tint = this.$('underwater-tint');
    const uw = this.$('fx-underwater');
    const onUw = !!(underwater && on);
    if (this._uwOn !== onUw) {
      this._uwOn = onUw;
      if (tint) tint.style.opacity = onUw ? '1' : '0';
      if (uw) uw.classList.toggle('on', onUw);
    }
  }

  // =========================================================================
  // HUD update
  // =========================================================================
  _set(el, val) { if (el && el._v !== val) { el._v = val; el.textContent = val; } }
  _html(el, val) { if (el && el._h !== val) { el._h = val; el.innerHTML = val; } }

  updateHUD(dt, d) {
    if (this.currentScreen !== 'game') return;
    // ----- gold -----
    if (this._goldInit && d.gold > this._gold) {
      const chip = this.$('hud-gold').closest('.gold-chip');
      chip.classList.remove('bump'); void chip.offsetWidth; chip.classList.add('bump');
    }
    this._gold = d.gold; this._goldInit = true;
    this._set(this.$('hud-gold'), formatGold(d.gold));

    // ----- clock -----
    const hrs = d.time * 24;
    const hh = Math.floor(hrs) % 24, mm = Math.floor((hrs % 1) * 60);
    this._set(this.$('hud-clock'), `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`);
    this._set(this.$('hud-clock-icon'), d.night > 0.5 ? '☾' : '☀');

    // ----- keys -----
    const keysSig = LORD_KEYS.map(k => (d.keys[k.id] ? 1 : 0)).join('');
    if (this._keysSig !== keysSig) {
      this._keysSig = keysSig;
      this.$('hud-keys').innerHTML = LORD_KEYS.map(k => `<div class="key-chip ${d.keys[k.id] ? 'owned' : ''}" title="${k.keyName}${d.keys[k.id] ? ' — получен' : ' — не найден'}" style="--kc:${k.color}">🗝</div>`).join('');
    }

    // ----- objective -----
    const objEl = this.$('hud-objective');
    if (d.objective) {
      objEl.style.display = '';
      const o = d.objective;
      this._set(this.$('obj-icon'), o.icon || '✦');
      this._set(this.$('obj-stage'), STAGE_TITLES[o.stage] || 'Цель');
      this._set(this.$('obj-title'), o.title || '');
      this._set(this.$('obj-text'), o.text || '');
      const dt = o.dist != null ? `➤ ${distText(o.dist)}` : '';
      this._set(this.$('obj-dist'), dt);
      this.$('obj-dist').style.display = dt ? '' : 'none';
      objEl.style.borderLeftColor = o.color || '';
    } else objEl.style.display = 'none';

    // ----- contracts list -----
    const sig = d.contracts.map(c => `${c.id}|${c.title}|${c.progress}|${Math.round((c.dist || 0) / 10)}`).join('~') + (d.contracts.length ? '' : 'none');
    if (sig !== this._contractsSig) {
      this._contractsSig = sig;
      this.$('hud-contracts').innerHTML = d.contracts.map(c => {
        const meta = TYPE_META[c.type] || TYPE_META.hunt;
        return `<div class="contract-chip">
          <span class="cc-dot" style="background:${meta.color};color:${meta.color}"></span>
          <div class="cc-body"><div class="cc-title">${esc(c.title)}</div><div class="cc-prog">${esc(c.progress)}</div></div>
          <span class="cc-dist">${distText(c.dist)}</span>
        </div>`;
      }).join('');
    }

    // ----- compass -----
    this.drawCompass(d.heading, d.windFrom, d.markers || []);
    this._set(this.$('wind-text'), `Ветер: ${compassLabel(d.windFrom)} (${compassName(d.windFrom)}) · ${d.windSpeed.toFixed(1)} м/с`);
    const windChip = this.$('wind-chip');
    const eff = d.windEff;
    windChip.classList.toggle('calm', d.windStrength < 0.45);
    windChip.classList.toggle('no-eff', d.sailing && eff < 0.12 && d.windStrength >= 0.45);
    const relToward = wrapAngle(d.windFrom + Math.PI - d.heading);
    this.$('wind-arrow').style.transform = `rotate(${(relToward * 180 / Math.PI - 90).toFixed(1)}deg)`;

    // ----- boss bar -----
    const bossEl = this.$('boss-bar');
    if (d.boss) {
      if (bossEl.classList.contains('hidden')) bossEl.classList.remove('hidden');
      this._set(this.$('boss-name'), d.boss.name);
      this._set(this.$('boss-title'), d.boss.title);
      this._set(this.$('boss-phase'), d.boss.phase || '');
      const w = `${clamp(d.boss.hpFrac, 0, 1) * 100}%`;
      if (bossEl._w !== w) { bossEl._w = w; this.$('boss-fill').style.width = w; }
      if (bossEl._c !== d.boss.color) { bossEl._c = d.boss.color; bossEl.style.setProperty('--boss-color', d.boss.color); }
    } else if (!bossEl.classList.contains('hidden')) bossEl.classList.add('hidden');

    // ----- vitals -----
    const hpFrac = clamp(d.hp / d.maxHp, 0, 1);
    const hpFill = this.$('hp-fill');
    const w = `${(hpFrac * 100).toFixed(1)}%`;
    if (hpFill._w !== w) { hpFill._w = w; hpFill.style.width = w; }
    const hpClass = hpFrac < 0.28 ? 'low' : hpFrac < 0.55 ? 'mid' : '';
    if (hpFill._c !== hpClass) { hpFill._c = hpClass; hpFill.className = `hp-fill ${hpClass}`; }
    this._set(this.$('hp-num'), String(Math.ceil(d.hp)));
    const rumStr = `${d.rum}/${d.maxRum}`;
    if (this._lastRumStr !== rumStr) {
      this._lastRumStr = rumStr;
      this.$('rum-icons').innerHTML = Array.from({ length: d.maxRum }, (_, i) => `<span class="rum-flask ${i < d.rum ? 'full' : 'empty'}"></span>`).join('');
    }
    const sh = d.ship;
    const shFrac = clamp(sh.hp / sh.maxHp, 0, 1);
    const shFill = this.$('ship-hp-fill');
    const shW = `${(shFrac * 100).toFixed(1)}%`;
    if (shFill._w !== shW) { shFill._w = shW; shFill.style.width = shW; }
    const shLow = shFrac < 0.3;
    if (shFill._l !== shLow) { shFill._l = shLow; shFill.className = `ship-fill ${shLow ? 'low' : ''}`; this.$('ship-status').classList.toggle('danger', shLow && d.alive); }
    this._set(this.$('ship-hp-num'), `${Math.ceil(sh.hp)} / ${sh.maxHp}`);

    // ----- weapon -----
    const wp = d.weapon;
    const slotIdx = wp.slot - 1;
    if (this._weaponSlot !== slotIdx) {
      this._weaponSlot = slotIdx;
      this.$('weapon-slots').querySelectorAll('.wslot').forEach(el => el.classList.toggle('active', parseInt(el.dataset.slot, 10) === slotIdx));
    }
    this._set(this.$('weapon-name'), wp.name);
    this._set(this.$('weapon-skin'), wp.skinName);
    const rl = this.$('reload-fill').parentElement;
    const showReload = wp.type !== 'melee' && wp.reloading;
    if (rl._on !== showReload) { rl._on = showReload; rl.classList.toggle('on', showReload); }
    if (showReload) {
      const pct = `${(clamp(1 - wp.cooldown / Math.max(0.1, wp.reloadTotal), 0, 1) * 100).toFixed(0)}%`;
      if (this.$('reload-fill')._w !== pct) { this.$('reload-fill')._w = pct; this.$('reload-fill').style.width = pct; }
    }

    // ----- crosshair -----
    const ch = this.$('crosshair');
    const atCapstan = d.mode === 'helm' && d.helmStation === 'capstan';
    const steer = d.mode === 'helm' && !atCapstan;
    ch.classList.toggle('off', d.mode === 'helm' || !d.alive);
    ch.classList.toggle('armed', wp.type !== 'melee');
    if (this._hitT > 0) { this._hitT -= dt; ch.classList.add('hit'); } else ch.classList.remove('hit');

    // ----- anchor status -----
    const anchorEl = this.$('anchor-status');
    if (anchorEl) {
      const at = clamp(sh.anchorT || 0, 0, 1);
      const show = d.mode !== 'foot' && at > 0.02;
      if (show) {
        const moving = !!sh.anchorMoving;
        anchorEl.className = `hud-chip anchor-chip${sh.anchorDown ? ' down' : ''}${moving ? ' moving' : ''}`;
        this._set(this.$('anchor-text'), moving ? (sh.anchorDown ? 'подъём…' : 'отдача…') : (sh.anchorDown ? 'опущен' : `${Math.round(at * 100)}%`));
      } else if (!anchorEl.classList.contains('hidden')) {
        anchorEl.classList.add('hidden');
      }
    }

    // ----- steering HUD (hidden while working the capstan; the hint shows anchor progress) -----
    const steerEl = this.$('steer-hud');
    if (steer) {
      if (steerEl.classList.contains('hidden')) steerEl.classList.remove('hidden');
      const sailPct = Math.round(clamp(sh.sailAmount, 0, 1) * 100);
      this.$('steer-sail-fill').style.width = `${sailPct}%`;
      this._set(this.$('steer-sail-num'), `${sailPct}% · цель ${Math.round(sh.sailTarget * 100)}%`);
      this.$('steer-speed').innerHTML = `${sh.speedKnots.toFixed(1)} <small>уз</small>`;
      const eff = sh.sailEff;
      let lbl, cls, sub;
      if (eff <= 0.02) { lbl = 'Ветер в лицо'; cls = 'bad'; sub = 'Паруса не ловят ветер — смените курс'; }
      else if (eff < 0.45) { lbl = 'Крутой бейдевинд'; cls = 'bad'; sub = `Тяга парусов ${Math.round(eff * 100)}%`; }
      else if (eff < 0.8) { lbl = 'Бейдевинд'; cls = 'mid'; sub = `Тяга парусов ${Math.round(eff * 100)}%`; }
      else if (eff < 0.93) { lbl = 'Галфинд'; cls = 'good'; sub = `Тяга парусов ${Math.round(eff * 100)}%`; }
      else { lbl = 'Фордевинд'; cls = 'good'; sub = `Попутный ветер · тяга ${Math.round(eff * 100)}%`; }
      const we = this.$('steer-wind');
      this._set(we, lbl);
      const weCls = `steer-big wind-eff ${cls}`;
      if (we._c !== weCls) { we._c = weCls; we.className = weCls; }
      this._set(this.$('steer-wind-sub'), sub);
      const dot = this.$('steer-rudder-marker');
      dot.style.left = `${(50 - clamp(sh.rudderAngle, -1, 1) * 44).toFixed(1)}%`;
    } else if (!steerEl.classList.contains('hidden')) steerEl.classList.add('hidden');

    // ----- enemies chip -----
    const en = this.$('hud-enemies');
    if (d.enemiesNear > 0) {
      en.classList.remove('hidden');
      this._set(en, `☠ Скелеты рядом: ${d.enemiesNear}`);
    } else en.classList.add('hidden');

    // ----- hint -----
    this.setHint(d.hint || null);

    // ----- overlays -----
    this.$('vignette-hurt').style.opacity = String(clamp(d.hurtFlash, 0, 1) * 0.92);
    const low = d.alive && hpFrac < 0.28;
    if (this._low !== low) { this._low = low; this.$('vignette-low').classList.toggle('on', low); }
    let curse = clamp(d.curse || 0, 0, 1);
    if (d.alive && hpFrac < 0.35) curse = Math.max(curse, ((0.35 - hpFrac) / 0.35) * 0.5);
    curse = Math.max(curse, clamp(d.hurtFlash || 0, 0, 1) * 0.5);
    this._setOverlays(curse, !!d.underwater, true);
  }

  flashHit() { this._hitT = 0.14; }
}

function g_onMenu(ui) {
  // simplified helper when confirm backdrop is dismissed on the menu
  ui.panel.classList.add('hidden');
  ui.hud.classList.remove('dimmed');
  ui.markersLayer.classList.remove('hidden');
}
