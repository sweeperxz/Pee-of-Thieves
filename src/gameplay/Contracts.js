import { HOSTILE_ISLAND_IDS } from '../world/islands.js';
import { clamp, formatGold } from '../core/utils.js';

const MAX_ACTIVE = 3;

export class Contracts {
  constructor(game, state) {
    this.game = game;
    this.world = game.world;
    this.state = state;
    this.c = state.contracts;
    this._uid = 0;
  }

  get active() { return this.c.active; }
  get offers() { return this.c.offers; }

  _island(id) { return this.world.getIslandById(id); }
  _hostile() { return HOSTILE_ISLAND_IDS.map(id => this._island(id)).filter(Boolean); }

  _sortedByDist(fromIsl, list) {
    return [...list].sort((a, b) => Math.hypot(a.cx - fromIsl.cx, a.cz - fromIsl.cz) - Math.hypot(b.cx - fromIsl.cx, b.cz - fromIsl.cz));
  }

  _makeOffer(boardIsl, type, targetIsl, rng) {
    const id = `c${Date.now().toString(36)}${(this._uid++).toString(36)}${Math.floor(rng() * 1e5).toString(36)}`;
    const dist = Math.hypot(targetIsl.cx - boardIsl.cx, targetIsl.cz - boardIsl.cz);
    if (type === 'hunt') {
      const count = 6 + Math.floor(rng() * 4);
      return {
        id, type, fromBoardId: boardIsl.id, targetIslandId: targetIsl.id, count,
        reward: Math.round((110 + count * 14 + dist * 0.07) / 5) * 5,
        title: `Зачистка: ${targetIsl.name}`,
        desc: `Морской совет просит очистить остров ${targetIsl.name} от костяных тварей. Истребите ${count} скелетов. Засчитываются только скелеты, павшие от вашей руки.`,
        short: `Убить ${count} скелетов: ${targetIsl.name}`,
      };
    }
    if (type === 'treasure') {
      const digIndex = rng() < 0.5 ? 0 : 1;
      return {
        id, type, fromBoardId: boardIsl.id, targetIslandId: targetIsl.id, digIndex,
        reward: Math.round((200 + dist * 0.13) / 5) * 5,
        title: `Клад на острове ${targetIsl.name}`,
        desc: `Старая карта указывает на захоронение на острове ${targetIsl.name}. Найдите отмеченное крестом место и выкопайте сундук, удерживая E. Осторожно: там неспокойно.`,
        short: `Выкопать клад: ${targetIsl.name}`,
      };
    }
    // delivery
    return {
      id, type, fromBoardId: boardIsl.id, targetIslandId: targetIsl.id,
      reward: Math.round((150 + dist * 0.24) / 5) * 5,
      title: `Груз: ${boardIsl.name} → ${targetIsl.name}`,
      desc: `Возьмите опечатанный ящик в порту ${boardIsl.name} и доставьте его в порт ${targetIsl.name}. Поспешите: груз не любит ждать.`,
      short: `Доставить ящик: ${boardIsl.name} → ${targetIsl.name}`,
    };
  }

  ensureOffers(boardIsl) {
    // offers are bound to the board where they were generated
    if (this.c.offersBoardId !== boardIsl.id) {
      this.c.offersBoardId = boardIsl.id;
      this.c.offers = [];
    }
    if (this.c.offers.length >= 3) return this.c.offers;
    // top up to 3 with varied types
    const rng = Math.random;
    const haveTypes = new Set(this.c.offers.map(o => o.type));
    const allTypes = ['hunt', 'treasure', 'delivery'];
    const hostile = this._hostile();
    const sortedHostile = this._sortedByDist(boardIsl, hostile);
    const allOthers = this._sortedByDist(boardIsl, this.world.islands.filter(i => i.id !== boardIsl.id));
    let guard = 0;
    while (this.c.offers.length < 3 && guard++ < 24) {
      // prefer a type not yet present
      let type = allTypes[Math.floor(rng() * 3)];
      if (guard < 12) {
        for (const t of allTypes) {
          if (!haveTypes.has(t) && !this.c.offers.some(o => o.type === t)) { type = t; break; }
        }
      }
      let target;
      if (type === 'hunt') {
        // prefer board island if hostile, else nearest hostile
        if (!boardIsl.outpost && rng() < 0.75) target = boardIsl;
        else target = sortedHostile[Math.floor(rng() * Math.min(3, sortedHostile.length))];
      } else if (type === 'treasure') {
        target = sortedHostile[Math.floor(rng() * Math.min(4, sortedHostile.length))];
      } else {
        // delivery target: nearest non-board islands, prefer outposts occasionally
        const pool = allOthers.slice(0, Math.min(4, allOthers.length));
        target = pool[Math.floor(rng() * pool.length)];
      }
      if (!target) continue;
      // avoid duplicate title+type
      if (this.c.offers.some(o => o.type === type && o.targetIslandId === target.id)) continue;
      const offer = this._makeOffer(boardIsl, type, target, rng);
      this.c.offers.push(offer);
      haveTypes.add(type);
    }
    return this.c.offers;
  }

  accept(offerId) {
    if (this.c.active.length >= MAX_ACTIVE) {
      return { ok: false, reason: `Нельзя взять больше ${MAX_ACTIVE} контрактов одновременно` };
    }
    const idx = this.c.offers.findIndex(o => o.id === offerId);
    if (idx < 0) return { ok: false, reason: 'Контракт уже недоступен' };
    const offer = this.c.offers.splice(idx, 1)[0];
    const active = { ...offer, progress: 0, stage: 0, takenAt: Date.now() };
    this.c.active.push(active);
    this.game.audio?.play('journal');
    return { ok: true, contract: active };
  }

  abandon(id) {
    const idx = this.c.active.findIndex(c => c.id === id);
    if (idx < 0) return false;
    const c = this.c.active[idx];
    if (c.type === 'delivery' && c.stage === 1) {
      // drop carried cargo
      this.game.setCarrying(false);
    }
    this.c.active.splice(idx, 1);
    this.game.audio?.play('uiClose');
    return true;
  }

  // -------------------------------------------------------------------------
  // World target resolution
  // -------------------------------------------------------------------------
  targetPos(c) {
    const isl = this._island(c.targetIslandId);
    if (!isl) return null;
    if (c.type === 'hunt') {
      return { x: isl.cx, y: isl.heightAt(isl.cx, isl.cz) + 1, z: isl.cz, island: isl, label: isl.name };
    }
    if (c.type === 'treasure') {
      const ds = isl.digSpots[clamp(c.digIndex | 0, 0, isl.digSpots.length - 1)];
      return { x: ds.x, y: isl.heightAt(ds.x, ds.z) + 0.5, z: ds.z, island: isl, label: isl.name };
    }
    if (c.stage === 0) {
      // Pickup happens on the island whose board issued the contract, not on the delivery target.
      const from = this._island(c.fromBoardId) || isl;
      const cp = from.hub.crate;
      return { x: cp.x, y: (cp.y ?? 1.62) + 0.5, z: cp.z, island: from, label: from.name };
    }
    const dp = isl.hub.delivery;
    return { x: dp.x, y: (dp.y ?? 1.62) + 0.5, z: dp.z, island: isl, label: isl.name };
  }

  progressText(c) {
    const isl = this._island(c.targetIslandId) || this._island(c.fromBoardId);
    if (c.type === 'hunt') return `${c.progress}/${c.count} скелетов · ${isl.name}`;
    if (c.type === 'treasure') return `Клад · ${isl.name}`;
    if (c.stage === 0) {
      const from = this._island(c.fromBoardId);
      return `Взять ящик · ${from.name}`;
    }
    return `Доставить · ${isl.name}`;
  }

  // Returns active contract entries with world targets for markers / HUD
  entries() {
    const out = [];
    for (const c of this.c.active) {
      const tp = this.targetPos(c);
      if (!tp) continue;
      out.push({
        contract: c, id: c.id, type: c.type, title: c.short || c.title,
        progress: this.progressText(c), pos: { x: tp.x, y: tp.y, z: tp.z },
        islandId: tp.island.id, island: tp.island,
      });
    }
    return out;
  }

  tracked(playerPos) {
    const list = this.entries();
    if (!list.length) return null;
    let best = list[0], bd = Infinity;
    for (const e of list) {
      const d = Math.hypot(e.pos.x - playerPos.x, e.pos.z - playerPos.z);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  hasTreasureOn(islandId) {
    return this.c.active.some(c => c.type === 'treasure' && c.targetIslandId === islandId);
  }
  treasureDigIndex(islandId) {
    for (const c of this.c.active) {
      if (c.type === 'treasure' && c.targetIslandId === islandId) return c.digIndex;
    }
    return -1;
  }

  // Is there a delivery contract needing pickup at this island? returns contract
  pickupDeliveryAt(islandId) {
    return this.c.active.find(c => c.type === 'delivery' && c.stage === 0 && c.fromBoardId === islandId) || null;
  }
  deliverAt(islandId) {
    return this.c.active.find(c => c.type === 'delivery' && c.stage === 1 && c.targetIslandId === islandId) || null;
  }

  // -------------------------------------------------------------------------
  // Event hooks
  // -------------------------------------------------------------------------
  onSkeletonKill(islandId, skel) {
    if (skel && skel.isBoss) return;
    let changed = false;
    for (const c of [...this.c.active]) {
      if (c.type === 'hunt' && c.targetIslandId === islandId && c.progress < c.count) {
        c.progress++;
        changed = true;
        const isl = this._island(islandId);
        if (c.progress >= c.count) {
          this._complete(c);
        } else {
          this.game.ui?.toast('Контракт', `${c.title}: ${c.progress}/${c.count}`, { icon: '⚔', small: true });
        }
      }
    }
    return changed;
  }

  onDig(islandId, digIndex) {
    for (const c of [...this.c.active]) {
      if (c.type === 'treasure' && c.targetIslandId === islandId) {
        this._complete(c);
        return true;
      }
    }
    return false;
  }

  onCargoPicked(islandId) {
    const c = this.pickupDeliveryAt(islandId);
    if (!c) return null;
    c.stage = 1;
    const to = this._island(c.targetIslandId);
    this.game.ui?.toast('Груз на борту', `Доставьте ящик: ${to.name}`, { icon: '📦' });
    this.game.audio?.play('quest');
    return c;
  }

  onCargoDelivered(islandId) {
    const c = this.deliverAt(islandId);
    if (!c) return null;
    this._complete(c);
    return c;
  }

  _complete(c) {
    const idx = this.c.active.findIndex(x => x.id === c.id);
    if (idx >= 0) this.c.active.splice(idx, 1);
    this.c.completed++;
    this.state.stats.contractsDone++;
    if (this.c.offersBoardId === c.fromBoardId) {
      // board offers will be topped up next time it's opened
    }
    const reward = c.reward;
    this.game.completeContract(c, reward);
  }
}
