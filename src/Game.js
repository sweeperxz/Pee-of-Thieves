import { GameBase } from './core/GameBase.js';
import { clamp } from './core/utils.js';
import { WEAPONS } from './entities/Weapons.js';
import {
  defaultState, loadState, clearSave, sanitizeVanity, isValidVanity, VANITY_DEFAULT,
} from './gameplay/Save.js';
import { LORD_KEYS, STAGE_TITLES } from './gameplay/Story.js';
import { UPGRADE_BY_ID, upgradeCost, repairCost } from './gameplay/Upgrades.js';

// ---------------------------------------------------------------------------
// Game — user-facing flow: menu, save loading, panels, economy, death and
// the final ending. Engine internals live in GameBase.
// ---------------------------------------------------------------------------
export class Game extends GameBase {
  constructor() {
    super();
  }

  // =========================================================================
  // Engine hooks overridden for gameplay additions (anchorT persistence)
  // =========================================================================
  _bindState(state) {
    super._bindState(state);
    if (this.state) this.state.vanity = sanitizeVanity(this.state.vanity);
    if (this.player) {
      this.player.mode = 'foot';
      this.player.helmStation = 'wheel';
      this.player.curse = 0;
    }
    if (this.ship) {
      this.ship.capstanHold = false;
      this.ship.anchorMoving = false;
      this.ship.setAnchorT(this.state?.ship?.anchorT ?? 0, true);
    }
  }

  syncState() {
    super.syncState();
    if (this.state && this.state.ship && this.ship) {
      this.state.ship.anchorT = clamp(this.ship.anchorT, 0, 1);
      this.state.vanity = sanitizeVanity(this.state.vanity);
    }
  }

  _clearCombat() {
    super._clearCombat();
    this.combat?.cannons?.clear();
  }

  onSkeletonKilled(skel, opts) {
    super.onSkeletonKilled(skel, opts);
    if (skel?.isBoss) {
      const isl = this.world?.getIslandById?.(skel.homeIsland);
      this.ui?.showDefeat?.(isl?.boss?.name || skel.name || 'Капитан');
    }
  }

  // =========================================================================
  // Vanity Chest wardrobe (persisted in state.vanity)
  // =========================================================================
  getVanity() {
    return this.state?.vanity ? { ...this.state.vanity } : { ...VANITY_DEFAULT };
  }

  setVanity(category, itemId) {
    if (!this.state || !isValidVanity(category, itemId)) return false;
    if (!this.state.vanity) this.state.vanity = { ...VANITY_DEFAULT };
    if (this.state.vanity[category] === itemId) return true;
    this.state.vanity[category] = itemId;
    this.saveGame();
    return true;
  }

  // =========================================================================
  // Queries used by UI
  // =========================================================================
  get isPaused() {
    if (!this.ui) return true;
    return this.ui.currentScreen !== 'game' || !!this.ui.currentPanel || this._panelPaused;
  }

  get currentObjective() {
    if (!this.story) return null;
    return this.story.objective(this.player.pos);
  }

  getMenuInfo() {
    const save = loadState();
    if (!save) {
      return { hasSave: false, gold: 0, playTime: 0, stage: 'wake', keys: 0, contractsDone: 0 };
    }
    const keys = LORD_KEYS.reduce((n, k) => n + (save.story?.keys?.[k.id] ? 1 : 0), 0);
    const contractsDone = save.stats?.contractsDone ?? save.contracts?.completed ?? 0;
    return {
      hasSave: true,
      gold: save.gold || 0,
      playTime: save.playTime || 0,
      stage: save.story?.stage || 'wake',
      keys,
      contractsDone,
    };
  }

  // =========================================================================
  // Menu -> game
  // =========================================================================
  continueGame() {
    const loaded = loadState();
    if (!loaded) return;
    this.unlockAudio();
    this._hardClosePanel();
    this._clearCombat();
    this.ui.hideDialogue();
    this.ui.hideBanner();
    this.ui.hidePrologue();
    this.ui.hideDead();
    this.ui.hideEnding();
    this.ui.hideDefeat?.();

    this._bindState(loaded);
    const p = this.player, ship = this.ship;

    if (loaded.wasOnShip) {
      p.boardShip();
    } else {
      const nd = ship.nearestDock(80);
      if (nd && nd.dist < 36) {
        p.disembark(nd.island);
      } else {
        const isl = this.world.getIslandById(loaded.lastOutpostId) || this.world.getStartIsland();
        ship.setPosition(isl.anchor.x, isl.anchor.z, isl.anchor.yaw);
        p.disembark(isl);
      }
    }
    // setPosition resets the anchor; restore the persisted anchor state after placement.
    ship.setAnchorT(loaded.ship?.anchorT ?? 0, true);

    // restore persistent vitals after placement (boardShip refills rum)
    p.alive = true;
    p.hp = clamp(loaded.player?.hp ?? p.maxHp, 1, p.maxHp);
    p.rum = clamp(loaded.player?.rum ?? p.maxRum, 0, p.maxRum);
    p.invuln = 1.6;
    p.vx = p.vy = p.vz = 0;
    p.hurtFlash = 0;
    p.curse = 0;

    this._prologueActive = false;
    this._panelPaused = false;
    this._deathPending = false;
    this._deathTimer = 0;
    this._endingTimer = 0;
    this._saveEnabled = true;
    this._saveAccum = 0;
    this.keys.clear();
    this._eDown = false;
    this._ePressed = false;

    this.ui.setScreen('game');
    this.ui.clearMarkers();
    this.ui.hideHint();
    this.world.setBeacon(null, '#ffffff', false);
    this.audio.play('uiClose');
    this.lockPointer();

    const stageTitle = STAGE_TITLES[loaded.story.stage] || 'Плавание';
    this.ui.toast('С возвращением, капитан', `«Морская Швабра» на месте · глава «${stageTitle}»`, { icon: '⚓', type: 'teal' });
  }

  requestNewGame() {
    const info = this.getMenuInfo();
    if (info.hasSave) {
      this.ui.openPanel('confirm', {
        kind: 'newGame', icon: '⚠', kicker: 'Новое плавание', title: 'Начать заново?',
        text: 'Текущее сохранение будет перезаписано. Весь прогресс капитана будет потерян.',
        yes: 'Начать заново', danger: true,
      });
    } else {
      this.startNewGame();
    }
  }

  startNewGame() {
    this.unlockAudio();
    this._hardClosePanel();
    this._clearCombat();
    this.ui.hideDialogue();
    this.ui.hideBanner();
    this.ui.hideDead();
    this.ui.hideEnding();
    this.ui.hideDefeat?.();
    clearSave();

    this._bindState(defaultState());
    const startIsl = this.world.getStartIsland();
    const p = this.player;
    p.alive = true;
    p.hp = p.maxHp;
    p.rum = p.maxRum;
    p.invuln = 0;
    p.placeAtIsland(startIsl, 'spawn');

    this._saveEnabled = false;
    this._prologueActive = true;
    this._panelPaused = false;
    this._saveAccum = 0;
    this.keys.clear();
    this._eDown = false;
    this._ePressed = false;

    this.ui.setScreen('prologue');
    this.ui.startPrologue();
  }

  onPrologueDone(_skip = false) {
    this.ui.hidePrologue();
    this._prologueActive = false;
    this.state.story.introSeen = true;
    this.ui.setScreen('game');
    this.ui.clearMarkers();
    this._saveEnabled = true;
    this._saveAccum = 0;

    const startIsl = this.world.getStartIsland();
    this.player.alive = true;
    this.player.placeAtIsland(startIsl, 'spawn');
    this.state.discovered[startIsl.id] = true;

    this.ui.banner('Чёрная Отмель', 'Пристань проклятых', { icon: '⚓' });
    this.ui.toast('Дух боцмана Билла', 'Найдите призрака на площади — он ждёт у старого пирса', { icon: '👻', type: 'teal' });
    this.audio.play('quest');
    this.lockPointer();
    this.saveGame(true);
  }

  // =========================================================================
  // Pause / panels
  // =========================================================================
  pauseGame() {
    if (!this.ui || this.ui.currentScreen !== 'game' || this.ui.currentPanel) return;
    this.ui.openPanel('pause');
  }

  closePanel() {
    this.ui.closePanel();
  }

  _hardClosePanel() {
    const ui = this.ui;
    if (!ui) return;
    ui.currentPanel = null;
    ui.panelData = {};
    ui.panel.classList.add('hidden');
    ui.hud.classList.remove('dimmed');
    ui.markersLayer.classList.remove('hidden');
    this._panelPaused = false;
    ui.hideHint();
  }

  onPanelOpened(name) {
    const ui = this.ui;
    if (!ui) return;
    const inGame = ui.currentScreen === 'game';
    if (inGame) {
      this._panelPaused = true;
      this.keys.clear();
      this._eDown = false;
      this._ePressed = false;
      this._holdT = 0; this._holdKey = null; this._hint = null;
      if (this._carryCrate) this._carryCrate.visible = false;
      this.unlockPointer();
      this.saveGame();
    }
    this.audio?.play('uiOpen');
    void name;
  }

  onPanelClosed(name) {
    const ui = this.ui;
    if (!ui) return;
    if (ui.currentScreen === 'game') {
      this._panelPaused = false;
      this.keys.clear();
      this._eDown = false;
      this._ePressed = false;
      this._saveAccum = 0;
      this.audio?.play('uiClose');
      if (this.player.alive && !ui.dialogueOpen && !this._deathPending && this._saveEnabled) this.lockPointer();
    }
    void name;
  }

  returnToMenu() {
    if (this._saveEnabled) this.saveGame();
    this._hardClosePanel();
    this._panelPaused = false;
    this._prologueActive = false;
    this._saveEnabled = false;
    this._clearCombat();
    this._clearChests();
    this._deathPending = false;
    this._deathTimer = 0;
    this._endingTimer = 0;
    this.ui.hideDialogue();
    this.ui.hideDead();
    this.ui.hideEnding();
    this.ui.hideDefeat?.();
    this.ui.hidePrologue();
    this.ui.clearMarkers();
    this.ui.hideHint();
    this.world.setBeacon(null, '#ffffff', false);
    if (this._carryCrate) this._carryCrate.visible = false;
    this.keys.clear();
    this._eDown = false;
    this._ePressed = false;
    this.unlockPointer();
    this.ui.showMenu();
  }

  // =========================================================================
  // Death / respawn
  // =========================================================================
  respawnFromDeath() {
    const p = this.player, ship = this.ship;
    const deathPos = p.pos;
    let isl = this.world.getStartIsland(), bd = Infinity;
    for (const i of this.world.islands) {
      if (!i.outpost) continue;
      const d = Math.hypot(deathPos.x - i.cx, deathPos.z - i.cz);
      if (d < bd) { bd = d; isl = i; }
    }
    this._clearCombat();
    ship.setPosition(isl.anchor.x, isl.anchor.z, isl.anchor.yaw);
    ship.repairFull();
    ship.sailTarget = 0; ship.sailTarget = 0; ship.sailAmount = 0; ship.steerInput = 0; ship.rudderAngle = 0;
    ship.setAnchorT(0, true);
    // cargo that was being delivered is returned to the pickup stage
    for (const c of this.contracts.active) {
      if (c.type === 'delivery' && c.stage === 1) c.stage = 0;
    }
    this.setCarrying(false);
    p.reviveAt(isl);
    p.invuln = 2.2;
    p.hurtFlash = 0;
    p.curse = 0;
    this._deathPending = false;
    this._deathTimer = 0;
    this._endingTimer = 0;
    this._holdT = 0; this._holdKey = null; this._hint = null;
    this.keys.clear();
    this._eDown = false;
    this._ePressed = false;
    this._saveAccum = 0;

    this.ui.hideDead();
    this.ui.setScreen('game');
    this.ui.clearMarkers();
    this.ui.banner(`Очнулись: ${isl.name}`, '«Морская Швабра» уже ждёт у пирса', { icon: '⚓' });
    this.audio.play('quest');
    this._saveEnabled = true;
    this.saveGame();
    this.lockPointer();
  }

  // =========================================================================
  // Ending
  // =========================================================================
  showEndingScreen() {
    if (!this.state) return;
    this._endingTimer = 0;
    if (this._carryCrate) this._carryCrate.visible = false;
    this.keys.clear();
    this._eDown = false;
    this._ePressed = false;
    this.unlockPointer();
    const st = this.state.stats;
    this.ui.showEnding({
      kills: st.skeletonsKilled | 0,
      bosses: st.bossesDefeated | 0,
      contracts: st.contractsDone | 0,
      goldEarned: st.goldEarned | 0,
      chests: st.chestsDug | 0,
      playTime: this.state.playTime || 0,
    });
    this.saveGame();
  }

  dismissEnding() {
    this.ui.hideEnding();
    this.ui.setScreen('game');
    this.ui.clearMarkers();
    this._endingTimer = 0;
    this._saveAccum = 0;
    this.keys.clear();
    this._eDown = false;
    this._ePressed = false;
    this.ui.banner('Свободные моря', 'Проклятые моря открыты для капитана', { icon: '🧭' });
    this.audio.play('quest');
    this.saveGame();
    this.lockPointer();
  }

  // =========================================================================
  // Contracts
  // =========================================================================
  acceptContractOffer(id) {
    const res = this.contracts.accept(id);
    if (!res || !res.ok) {
      this.audio?.play('error');
      this.ui.toast('Контракт', res?.reason || 'Контракт недоступен', { icon: '⚠', type: 'red', small: true });
      return;
    }
    this.audio?.play('quest');
    this.ui.renderPanel();
    this.ui.toast('Контракт принят', res.contract.title || 'Новый контракт в журнале', { icon: '📜', type: 'teal' });
    this.saveGame();
  }

  abandonContract(id) {
    this.contracts.abandon(id);
    this._carrying = this.contracts.active.some((c) => c.type === 'delivery' && c.stage === 1);
    this._syncCarryVisual();
    this.saveGame();
  }

  completeContract(c, reward) {
    const hold = this.state.ship.upgrades.hold || 0;
    const gold = Math.round((reward || 0) * (1 + 0.12 * hold));
    this.state.gold += gold;
    this.state.stats.goldEarned = (this.state.stats.goldEarned | 0) + gold;
    this.audio?.play('questBig');
    this.audio?.play('coin');
    this.ui.toast('Контракт выполнен', `<b>+${gold}</b> золота · ${c?.title || c?.short || 'Контракт'}`, { icon: '🏆', type: 'teal' });
    this.saveGame();
    if (this.ui.currentPanel) this.ui.renderPanel();
  }

  // =========================================================================
  // Shipwright & armory
  // =========================================================================
  buyUpgrade(id) {
    const def = UPGRADE_BY_ID[id];
    if (!def) return;
    const lvl = this.state.ship.upgrades[id] || 0;
    if (lvl >= def.max) return;
    const cost = upgradeCost(def, lvl);
    if (this.state.gold < cost) {
      this.audio?.play('error');
      this.ui.toast('Верфь', 'Недостаточно золота для улучшения', { icon: '💰', type: 'red', small: true });
      return;
    }
    this.state.gold -= cost;
    this.state.ship.upgrades[id] = lvl + 1;
    this.ship.applyUpgrades(this.state.ship.upgrades, true);
    this.audio?.play('buy');
    this.ui.toast('Улучшение установлено', `${def.name} · уровень <b>${lvl + 1}</b>`, { icon: def.glyph, type: 'green' });
    this.ui.renderPanel();
    this.saveGame();
  }

  repairShip() {
    const cost = repairCost(this.ship);
    if (cost <= 0) return;
    if (this.state.gold < cost) {
      this.audio?.play('error');
      this.ui.toast('Верфь', 'Недостаточно золота для ремонта', { icon: '💰', type: 'red', small: true });
      return;
    }
    this.state.gold -= cost;
    this.ship.repairFull();
    this.audio?.play('buy');
    this.ui.toast('Корпус отремонтирован', `Списано <b>${cost}</b> золота`, { icon: '🛠', type: 'green' });
    this.ui.renderPanel();
    this.saveGame();
  }

  buySkin(weaponId, skinId) {
    const w = WEAPONS.find((x) => x.id === weaponId);
    if (!w) return;
    const sk = w.skins.find((s) => s.id === skinId);
    if (!sk) return;
    let owned = this.state.ownedSkins[weaponId];
    if (!Array.isArray(owned)) owned = this.state.ownedSkins[weaponId] = ['standard'];
    if (!owned.includes(skinId)) {
      if (this.state.gold < sk.price) {
        this.audio?.play('error');
        this.ui.toast('Оружейная', 'Недостаточно золота для покупки скина', { icon: '💰', type: 'red', small: true });
        return;
      }
      this.state.gold -= sk.price;
      owned.push(skinId);
    }
    this.state.skins[weaponId] = skinId;
    this.weaponSystem.equipSkin(weaponId, skinId);
    this.audio?.play('buy');
    this.ui.toast('Скин экипирован', `${sk.name}`, { icon: '⚔', type: 'green' });
    this.ui.renderPanel();
    this.saveGame();
  }

  equipSkin(weaponId, skinId) {
    const owned = this.state.ownedSkins[weaponId] || [];
    if (!owned.includes(skinId)) return;
    this.state.skins[weaponId] = skinId;
    this.weaponSystem.equipSkin(weaponId, skinId);
    this.audio?.play('click');
    this.ui.renderPanel();
    this.saveGame();
  }
}
