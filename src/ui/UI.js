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
    this._dialogue = null;
    this._bannerBusy = false;
    this._bannerQueue = [];
    this._hitT = 0;
    this._compassDpr = Math.min(2, window.devicePixelRatio || 1);
    this._v = { x: 0, y: 0, z: 0 };
    this._lastRumStr = '';
    this._bossName = null;
    this._objIcon = null;
    this._fadeCbs = [];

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
    if (name !== 'game') { this.hideHint(); this.hideDialogue(); }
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
    this.hideHint();
    this.armoryTab = Math.min(this.armoryTab, WEAPONS.length - 1);
    this.game.onPanelOpened?.(name);
  }

  closePanel() {
    if (!this.currentPanel) return;
    const name = this.currentPanel;
    this.currentPanel = null;
    this.panelData = {};
    this.panel.classList.add('hidden');
    this.hud.classList.remove('dimmed');
    this.markersLayer.classList.remove('hidden');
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
            <div class="legend-row"><span class="legend-dot" style="background:#45dccf;color:#45dccf"></span>Ваш корабль</div>
            <div class="legend-row"><span class="legend-dot" style="background:#fff5d6;color:#fff5d6"></span>Капитан</div>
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
    const T = getTextures();
    const rnd = mulberry32(1337);

    // ----- aged parchment base -----
    try {
      if (T.parchment?.image) {
        ctx.drawImage(T.parchment.image, 0, 0, W, H);
        ctx.fillStyle = 'rgba(236, 212, 160, 0.38)';
        ctx.fillRect(0, 0, W, H);
      } else throw 0;
    } catch (e) {
      const grd = ctx.createRadialGradient(W * 0.48, H * 0.44, 40, W * 0.5, H * 0.5, W * 0.72);
      grd.addColorStop(0, '#efd9a8'); grd.addColorStop(0.6, '#dfc38c'); grd.addColorStop(1, '#ad8750');
      ctx.fillStyle = grd; ctx.fillRect(0, 0, W, H);
    }
    for (let i = 0; i < 46; i++) {
      const x = rnd() * W, y = rnd() * H, r = 16 + rnd() * 95;
      const stain = ctx.createRadialGradient(x, y, 0, x, y, r);
      const dark = rnd() > 0.38;
      stain.addColorStop(0, dark ? `rgba(92, 60, 26, ${(0.03 + rnd() * 0.055).toFixed(3)})` : `rgba(255, 242, 205, ${(0.04 + rnd() * 0.07).toFixed(3)})`);
      stain.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = stain; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    }
    ctx.save();
    ctx.strokeStyle = 'rgba(72, 48, 22, 0.055)'; ctx.lineWidth = 1;
    for (let i = 0; i < 110; i++) {
      const x = rnd() * W, y = rnd() * H, l = 5 + rnd() * 24, a = rnd() * TAU;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
    }
    ctx.restore();

    const s = 0.245;
    const tx = (x) => 430 + x * s;
    const ty = (z) => 302 + (z + 210) * s;

    // sea wash
    ctx.save();
    ctx.fillStyle = 'rgba(84, 122, 112, 0.13)'; ctx.fillRect(0, 0, W, H);
    ctx.restore();

    // rhumb lines & faint grid
    const roseX = 770, roseY = 98;
    ctx.save();
    ctx.strokeStyle = 'rgba(70, 46, 20, 0.09)'; ctx.lineWidth = 1;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU;
      ctx.beginPath(); ctx.moveTo(roseX, roseY); ctx.lineTo(roseX + Math.cos(a) * 900, roseY + Math.sin(a) * 900); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(70, 46, 20, 0.065)';
    for (let x = 0; x <= W; x += 86) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    for (let y = 0; y <= H; y += 86) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    ctx.restore();

    // ink waves
    ctx.save();
    ctx.strokeStyle = 'rgba(38, 58, 62, 0.34)'; ctx.lineWidth = 1.25; ctx.lineCap = 'round';
    const rw = mulberry32(77);
    for (let i = 0; i < 68; i++) {
      const x = rw() * W, y = rw() * H;
      if (g.world.islands.some(isl => Math.hypot(x - tx(isl.cx), y - ty(isl.cz)) < isl.R * s + 22)) continue;
      ctx.beginPath(); ctx.moveTo(x - 13, y);
      ctx.quadraticCurveTo(x - 6.5, y - 5, x, y); ctx.quadraticCurveTo(x + 6.5, y + 5, x + 13, y);
      ctx.stroke();
    }
    ctx.restore();

    // ornate border + corner flourishes
    ctx.save();
    ctx.strokeStyle = 'rgba(62, 40, 18, 0.82)'; ctx.lineWidth = 3; ctx.strokeRect(10, 10, W - 20, H - 20);
    ctx.strokeStyle = 'rgba(62, 40, 18, 0.42)'; ctx.lineWidth = 1.2; ctx.strokeRect(18, 18, W - 36, H - 36);
    const corner = (cx, cy, sx, sy) => {
      ctx.save(); ctx.translate(cx, cy); ctx.scale(sx, sy);
      ctx.strokeStyle = 'rgba(62, 40, 18, 0.72)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(0, 26); ctx.quadraticCurveTo(0, 0, 26, 0); ctx.stroke();
      ctx.beginPath(); ctx.arc(15, 15, 5.2, 0, TAU); ctx.stroke();
      ctx.fillStyle = 'rgba(62, 40, 18, 0.72)'; ctx.beginPath(); ctx.arc(15, 15, 2, 0, TAU); ctx.fill();
      ctx.restore();
    };
    corner(32, 32, 1, 1); corner(W - 32, 32, -1, 1); corner(32, H - 32, 1, -1); corner(W - 32, H - 32, -1, -1);
    ctx.restore();

    // title cartouche
    ctx.save();
    ctx.fillStyle = 'rgba(244, 230, 196, 0.92)'; ctx.strokeStyle = 'rgba(62, 40, 18, 0.8)'; ctx.lineWidth = 1.8;
    this._roundRect(ctx, 34, 30, 310, 74, 4); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(62, 40, 18, 0.4)'; ctx.lineWidth = 1;
    this._roundRect(ctx, 40, 36, 298, 62, 3); ctx.stroke();
    ctx.fillStyle = '#31200e'; ctx.textAlign = 'center';
    ctx.font = '700 25px Philosopher, Georgia, serif';
    ctx.fillText('ПРОКЛЯТЫЕ МОРЯ', 189, 64);
    ctx.font = 'italic 400 13.5px Philosopher, Georgia, serif'; ctx.fillStyle = '#5c4222';
    ctx.fillText('Карта капитана «Морской Швабры»', 189, 84);
    ctx.restore();

    // compass rose (top right)
    this._drawCompassRose(ctx, roseX, roseY, 46);

    const level = g.state.story.stage;
    const entries = g.contracts.entries();
    const objective = g.story.objective({ x: g.player.pos.x, z: g.player.pos.z });
    const ship = g.ship;
    const sx = tx(ship.x), sy = ty(ship.z);

    // ink routes: ship -> objectives / contracts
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
    for (const e of entries) drawRoute(e.pos, 'rgba(96, 46, 26, 0.62)', [7, 7]);
    if (objective?.pos && level !== 'free') drawRoute(objective.pos, 'rgba(122, 40, 20, 0.86)', [10, 6]);

    // islands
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
        const p0 = pts[0];
        const pl = pts[n - 1];
        ctx.quadraticCurveTo(p0[0], p0[1], (pl[0] + p0[0]) / 2, (pl[1] + p0[1]) / 2);
        ctx.closePath();
      };
      const colors = {
        black_sand: ['#c9b183', '#8d8a5a'], lush: ['#cdbb84', '#7f9a5d'], swamp: ['#b3ad84', '#6f7d50'],
        volcanic: ['#9a8a74', '#6e5c4c'], cursed: ['#c2b58e', '#6d8f80'], skull: ['#c4bca4', '#7d786c'],
        rocky: ['#d0bd92', '#8c9868'], frost: ['#e2e2d2', '#b0c2c0'],
      }[isl.biome] || ['#cdb680', '#81965a'];
      // sea wash + shelf ring
      ctx.save();
      ctx.globalAlpha = 0.2; ctx.fillStyle = '#6f978c'; ctx.beginPath(); ctx.arc(cx, cy, R * 1.22, 0, TAU); ctx.fill();
      ctx.restore();
      ctx.save();
      ctx.strokeStyle = 'rgba(62, 40, 18, 0.24)'; ctx.lineWidth = 1; ctx.setLineDash([3, 5]);
      ctx.beginPath(); ctx.arc(cx, cy, R * 1.32 + 4, 0, TAU); ctx.stroke();
      ctx.restore();
      // island fill
      ctx.save();
      ctx.shadowColor = 'rgba(52, 32, 12, 0.42)'; ctx.shadowBlur = 7; ctx.shadowOffsetX = 2; ctx.shadowOffsetY = 3;
      blobPath(); ctx.fillStyle = colors[0]; ctx.fill();
      ctx.restore();
      blobPath(); ctx.strokeStyle = '#38250f'; ctx.lineWidth = 2.1; ctx.stroke();
      // interior highlands + hachures
      ctx.save();
      ctx.beginPath(); ctx.ellipse(cx, cy, R * 0.62, R * 0.54, isl.seed, 0, TAU);
      ctx.fillStyle = colors[1]; ctx.globalAlpha = 0.82; ctx.fill();
      ctx.globalAlpha = 0.5; ctx.strokeStyle = '#38250f'; ctx.lineWidth = 1; ctx.stroke();
      ctx.globalAlpha = 0.3;
      for (let h = -2; h <= 2; h++) {
        const hw = R * 0.38 * Math.sqrt(Math.max(0.1, 1 - (h / 2.6) ** 2));
        ctx.beginPath(); ctx.moveTo(cx - hw, cy + h * R * 0.16);
        ctx.quadraticCurveTo(cx, cy + h * R * 0.16 - 3, cx + hw, cy + h * R * 0.16); ctx.stroke();
      }
      ctx.restore();

      // arena ring for boss islands
      if (isl.arena) {
        ctx.save();
        ctx.strokeStyle = isl.final ? 'rgba(130, 26, 20, 0.85)' : 'rgba(112, 42, 22, 0.7)';
        ctx.lineWidth = 1.6; ctx.setLineDash([4, 4]);
        ctx.beginPath(); ctx.arc(tx(isl.arena.x), ty(isl.arena.z), 5.5, 0, TAU); ctx.stroke();
        ctx.restore();
        ctx.save();
        ctx.fillStyle = isl.final ? '#7e1c14' : '#6d2a15';
        ctx.font = '700 13px Manrope, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('☠', tx(isl.arena.x), ty(isl.arena.z) + 0.5);
        ctx.restore();
      }

      // outpost anchor
      if (isl.outpost) {
        ctx.save();
        const ax = tx(isl.dockEnd.x), ay = ty(isl.dockEnd.z);
        ctx.fillStyle = '#e6c27a'; ctx.strokeStyle = '#38250f'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(ax, ay, 5.2, 0, TAU); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#38250f'; ctx.beginPath(); ctx.arc(ax, ay, 1.8, 0, TAU); ctx.fill();
        ctx.restore();
      }

      // label
      const lx = cx, ly = cy + R + 16;
      ctx.save();
      ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      ctx.font = '700 13.5px Philosopher, Georgia, serif';
      ctx.lineWidth = 3.6; ctx.strokeStyle = 'rgba(242, 227, 192, 0.9)'; ctx.lineJoin = 'round';
      ctx.strokeText(isl.name, lx, ly);
      ctx.fillStyle = '#31200e'; ctx.fillText(isl.name, lx, ly);
      if (isl.boss) {
        ctx.font = 'italic 400 11px Philosopher, Georgia, serif'; ctx.fillStyle = isl.final ? '#7e1c14' : '#69401f';
        ctx.strokeText(isl.boss.name, lx, ly + 13); ctx.fillText(isl.boss.name, lx, ly + 13);
      }
      ctx.restore();
    }

    // treasure dig X
    for (const a of g.contracts.active) {
      if (a.type !== 'treasure') continue;
      const isl = g.world.getIslandById(a.targetIslandId);
      const ds = isl?.digSpots[a.digIndex];
      if (!ds) continue;
      const x = tx(ds.x), y = ty(ds.z);
      ctx.save();
      ctx.strokeStyle = '#8f2219'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x - 6, y - 6); ctx.lineTo(x + 6, y + 6); ctx.moveTo(x + 6, y - 6); ctx.lineTo(x - 6, y + 6); ctx.stroke();
      ctx.strokeStyle = 'rgba(242, 227, 192, 0.55)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(x, y, 10, 0, TAU); ctx.stroke();
      ctx.restore();
    }

    // marker diamonds
    const drawMark = (pos, color, small = false) => {
      if (!pos) return;
      const x = tx(pos.x), y = ty(pos.z), r = small ? 5 : 7;
      ctx.save();
      ctx.translate(x, y); ctx.rotate(Math.PI / 4);
      ctx.shadowColor = color; ctx.shadowBlur = 8;
      ctx.fillStyle = color; ctx.fillRect(-r, -r, r * 2, r * 2);
      ctx.strokeStyle = '#2c1c0c'; ctx.lineWidth = 1.8; ctx.strokeRect(-r, -r, r * 2, r * 2);
      ctx.strokeStyle = '#f6ead0'; ctx.lineWidth = 0.9; ctx.strokeRect(-r + 2, -r + 2, r * 2 - 4, r * 2 - 4);
      ctx.restore();
    };
    for (const e of entries) {
      const meta = TYPE_META[e.type] || TYPE_META.hunt;
      drawMark(e.pos, meta.color, true);
    }
    if (objective?.pos && level !== 'free') drawMark(objective.pos, objective.color || '#e9bd58', false);

    // ship & player
    ctx.save();
    ctx.translate(sx, sy); ctx.rotate(ship.forwardBearing);
    ctx.shadowColor = 'rgba(40, 24, 8, 0.5)'; ctx.shadowBlur = 5; ctx.shadowOffsetX = 1; ctx.shadowOffsetY = 2;
    ctx.fillStyle = '#1d6c68'; ctx.strokeStyle = '#f2e3c0'; ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(0, -13); ctx.lineTo(7, -4); ctx.lineTo(5.5, 10); ctx.lineTo(-5.5, 10); ctx.lineTo(-7, -4); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(246, 234, 208, 0.92)';
    ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(4.2, -1); ctx.lineTo(-4.2, -1); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(44, 28, 12, 0.8)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.restore();

    const p = g.player;
    let ppx, ppz;
    if (p.mode === 'foot') { ppx = p.px; ppz = p.pz; } else { const lw = ship.localToWorldXZ(p.lx, p.lz); ppx = lw.x; ppz = lw.z; }
    ctx.save();
    ctx.fillStyle = '#f6ead0'; ctx.strokeStyle = '#31200e'; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.arc(tx(ppx), ty(ppz), 4.6, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(49, 32, 14, 0.5)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(tx(ppx), ty(ppz), 8, 0, TAU); ctx.stroke();
    ctx.restore();

    // folds + aged edges
    ctx.save();
    ctx.strokeStyle = 'rgba(70, 46, 20, 0.14)'; ctx.lineWidth = 1.2;
    for (const fx of [W / 3, (2 * W) / 3]) {
      ctx.beginPath(); ctx.moveTo(fx, 12); ctx.lineTo(fx, H - 12); ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 240, 205, 0.2)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(fx + 2, 12); ctx.lineTo(fx + 2, H - 12); ctx.stroke();
      ctx.strokeStyle = 'rgba(70, 46, 20, 0.14)'; ctx.lineWidth = 1.2;
    }
    ctx.beginPath(); ctx.moveTo(12, H / 2); ctx.lineTo(W - 12, H / 2); ctx.stroke();
    const vg = ctx.createRadialGradient(W / 2, H / 2, W * 0.28, W / 2, H / 2, W * 0.72);
    vg.addColorStop(0, 'rgba(0, 0, 0, 0)'); vg.addColorStop(1, 'rgba(50, 30, 10, 0.34)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
    ctx.restore();

    // scale bar
    ctx.save();
    ctx.strokeStyle = '#31200e'; ctx.fillStyle = '#31200e'; ctx.lineWidth = 2;
    const bx = 52, by = H - 36, bl = 1000 * s;
    ctx.strokeRect(bx, by - 3, bl, 6);
    ctx.fillRect(bx, by - 3, bl / 2, 6);
    ctx.beginPath(); ctx.moveTo(bx, by - 8); ctx.lineTo(bx, by + 8); ctx.moveTo(bx + bl, by - 8); ctx.lineTo(bx + bl, by + 8); ctx.stroke();
    ctx.font = '700 11px Philosopher, Georgia, serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.fillText('1000 саженей', bx, by - 12);
    ctx.restore();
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
    const ink = 'rgba(50, 33, 15, 0.86)';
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
      ctx.fillStyle = major ? ink : 'rgba(96, 62, 28, 0.74)'; ctx.fill();
      ctx.beginPath(); ctx.moveTo(0, -len); ctx.lineTo(-w, 0); ctx.lineTo(0, 0); ctx.closePath();
      ctx.fillStyle = major ? 'rgba(242, 227, 192, 0.92)' : 'rgba(232, 214, 174, 0.8)'; ctx.fill();
      ctx.strokeStyle = ink; ctx.lineWidth = 0.9; ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = 'rgba(242, 227, 192, 0.95)'; ctx.strokeStyle = ink; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(0, 0, r * 0.16, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(0, 0, r * 0.055, 0, TAU); ctx.fill();
    ctx.font = '700 14px Philosopher, Georgia, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#31200e';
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
      // project
      const vx = item.pos.x - camera.position.x, vy = item.pos.y - camera.position.y, vz = item.pos.z - camera.position.z;
      camera.updateMatrixWorld();
      const m = camera.matrixWorldInverse.elements;
      const cx = m[0] * vx + m[4] * vy + m[8] * vz + m[12];
      const cy = m[1] * vx + m[5] * vy + m[9] * vz + m[13];
      const cz = m[2] * vx + m[6] * vy + m[10] * vz + m[14];
      const inFront = cz < -0.5;
      let sx, sy, visible = true;
      const maxDist = item.maxDist ?? 560;
      if (item.dist > maxDist) visible = false;
      if (inFront) {
        const p = camera.projectionMatrix.elements;
        const clipX = p[0] * cx + p[8] * cz + p[12];
        const clipY = p[5] * cy + p[9] * cz + p[13];
        const clipW = p[11] * cz + p[15]; // usually -cz
        const w2 = Math.abs(clipW) > 1e-5 ? clipW : -cz;
        const nx = clipX / w2, ny = clipY / w2;
        sx = (nx * 0.5 + 0.5) * W; sy = (-ny * 0.5 + 0.5) * H;
        // if behind but projection flipped weirdly, handle by sign
        if ((cz > 0)) { sx = W - sx; sy = H - sy; }
      } else {
        let dx = -cx, dy = cy;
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
    this.$('underwater-tint').style.opacity = d.underwater ? '1' : '0';
  }

  flashHit() { this._hitT = 0.14; }
}

function g_onMenu(ui) {
  // simplified helper when confirm backdrop is dismissed on the menu
  ui.panel.classList.add('hidden');
  ui.hud.classList.remove('dimmed');
  ui.markersLayer.classList.remove('hidden');
}
