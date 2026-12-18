import * as THREE from 'three';
import { clamp } from '../core/utils.js';

// ---------------------------------------------------------------------------
// Hold-E helper: returns a hold hint while charging, or null when done.
// ---------------------------------------------------------------------------
function holdHint(game, key, dt, need, text, onComplete, onTick) {
  if (!game._eDown) {
    if (game._holdKey === key) { game._holdKey = null; game._holdT = 0; }
    return { text: `${text} (удерживайте E)`, key: 'E', hold: true, progress: 0 };
  }
  if (game._holdKey !== key) {
    game._holdKey = key;
    game._holdT = 0;
    game._digFxT = 0;
  }
  game._holdT += dt;
  if (onTick) onTick(game._holdT, dt);
  if (game._holdT >= need) {
    game._holdKey = null;
    game._holdT = 0;
    game._ePressed = false;
    onComplete();
    return null;
  }
  return { text, key: 'E', hold: true, progress: clamp(game._holdT / need, 0, 1) };
}

function releaseHold(game) {
  game._holdKey = null;
  game._holdT = 0;
}

// ---------------------------------------------------------------------------
// Digging completion
// ---------------------------------------------------------------------------
function finishDig(game, isl, ds, digIdx) {
  const gy = isl.heightAt(ds.x, ds.z);
  const hold = game.state.ship.upgrades.hold || 0;
  const gold = Math.round((45 + Math.random() * 60) * (1 + 0.12 * hold));
  game.state.gold += gold;
  game.state.stats.goldEarned = (game.state.stats.goldEarned | 0) + gold;
  game.state.stats.chestsDug = (game.state.stats.chestsDug | 0) + 1;
  game.spawnDugChest(ds.x, gy, ds.z);
  game.audio?.play('chestOpen');
  game.audio?.play('goldBig');
  game.effects?.goldSparkle(ds.x, gy + 0.8, ds.z, 20);
  game.effects?.floatText(`+${gold}`, new THREE.Vector3(ds.x, gy + 2.0, ds.z), '#ffd76a', 1.35);
  game.ui.toast('Клад выкопан', `<b>+${gold}</b> золота`, { icon: '💰', type: 'teal' });
  game.contracts.onDig(isl.id, digIdx);
  game.saveGame();
}

const STATION_LABELS = { board: 'Доска контрактов', armory: 'Оружейная', shipwright: 'Верфь' };

// ---------------------------------------------------------------------------
// Per-frame interaction resolution (called only during active gameplay)
// ---------------------------------------------------------------------------
function run(game, dt) {
  const p = game.player, ship = game.ship, ui = game.ui, world = game.world;
  const story = game.story, contracts = game.contracts;

  // ---- 1. At the helm: E releases the wheel ----
  if (p.mode === 'helm') {
    if (game._ePressed) {
      game._ePressed = false;
      p.exitHelm();
      ship.steerInput = 0;
      game.audio?.play('creak');
      return null;
    }
    return { text: 'Отпустить штурвал', key: 'E', steer: true };
  }

  // ---- 2. On deck: wheel or disembark ----
  if (p.mode === 'ship') {
    const wc = ship.model.wheelCenter;
    const dw = Math.hypot(p.lx - (wc ? wc.x : 0), p.lz - (wc ? wc.z : 5.72));
    if (dw < 1.45) {
      if (game._ePressed) {
        game._ePressed = false;
        p.enterHelm();
        ship.steerInput = 0;
        return null;
      }
      return { text: 'Встать за штурвал', key: 'E' };
    }
    const docked = ship.dockedIsland();
    if (docked) {
      if (game._ePressed) {
        game._ePressed = false;
        p.disembark(docked);
        ship.steerInput = 0;
        ship.sailTarget = 0;
        game.audio?.play('jump');
        return null;
      }
      return { text: `Сойти на берег: ${docked.name}`, key: 'E' };
    }
    return null;
  }

  // ---- 3. On foot ----
  const px = p.pos.x, pz = p.pos.z;
  const isl = p.currentIsland || world.islandForPoint(px, pz, 1.45);

  // 3a. Board ship from the pier when she is anchored at a dock
  const docked = ship.dockedIsland();
  if (docked && Math.hypot(px - docked.dockEnd.x, pz - docked.dockEnd.z) < 7.0) {
    if (game._ePressed) {
      game._ePressed = false;
      p.boardShip();
      game.audio?.play('jump');
      return null;
    }
    return { text: 'Подняться на борт «Морской Швабры»', key: 'E' };
  }

  // 3b. Nearest interactable: ghost boatswain or outpost station
  let nearIt = null, nearScore = Infinity;
  for (const it of world.interactables) {
    const r = it.type === 'ghost' ? 3.2 : (it.radius || 3.4);
    const d = Math.hypot(px - it.pos.x, pz - it.pos.z);
    if (d > r) continue;
    if (Math.abs(p.pos.y - it.pos.y) > 4.5) continue;
    const score = d / r;
    if (score < nearScore) { nearScore = score; nearIt = it; }
  }
  if (nearIt) {
    const it = nearIt;
    if (it.type === 'ghost') {
      if (game._ePressed) {
        game._ePressed = false;
        releaseHold(game);
        const t = story.billLines();
        game.unlockPointer();
        game.audio?.play('journal');
        ui.startDialogue(t.lines, {
          onDone: () => {
            story.onBillTalkFinished(t.first);
            game._saveAccum = 0;
            game.saveGame();
            if (game.player.alive && ui.currentScreen === 'game' && !ui.currentPanel) game.lockPointer();
          },
        });
        return null;
      }
      return { text: `Поговорить: ${it.name}`, key: 'E' };
    }
    if (game._ePressed) {
      game._ePressed = false;
      if (it.type === 'board') {
        contracts.ensureOffers(it.island);
        ui.openPanel('board', { island: it.island });
      } else if (it.type === 'armory') {
        ui.openPanel('armory', { island: it.island });
      } else if (it.type === 'shipwright') {
        ui.openPanel('shipwright', { island: it.island });
      }
      return null;
    }
    return { text: `Открыть: ${STATION_LABELS[it.type] || it.name}`, key: 'E' };
  }

  // 3c. Cargo crate pickup / delivery
  if (isl) {
    if (!game._carrying) {
      const pick = contracts.pickupDeliveryAt(isl.id);
      if (pick && isl.hub && isl.hub.crate) {
        const c = isl.hub.crate;
        if (Math.hypot(px - c.x, pz - c.z) < 2.9 && Math.abs(p.pos.y - (c.y ?? 1.62)) < 3.5) {
          if (game._ePressed) {
            game._ePressed = false;
            contracts.onCargoPicked(isl.id);
            game.setCarrying(true);
            game.audio?.play('pickup');
            game.saveGame();
            return null;
          }
          return { text: 'Взять ящик с грузом', key: 'E' };
        }
      }
    } else {
      const del = contracts.deliverAt(isl.id);
      if (del && isl.hub && isl.hub.delivery) {
        const c = isl.hub.delivery;
        if (Math.hypot(px - c.x, pz - c.z) < 3.2 && Math.abs(p.pos.y - (c.y ?? 1.62)) < 3.5) {
          if (game._ePressed) {
            game._ePressed = false;
            contracts.onCargoDelivered(isl.id);
            game.setCarrying(contracts.active.some((x) => x.type === 'delivery' && x.stage === 1));
            game.audio?.play('pickup');
            game.saveGame();
            return null;
          }
          return { text: 'Доставить груз', key: 'E' };
        }
      }
    }
  }

  // 3d. Treasure digging (hold E)
  if (isl && contracts.hasTreasureOn(isl.id)) {
    const digIdx = contracts.treasureDigIndex(isl.id);
    const ds = isl.digSpots && isl.digSpots[digIdx];
    if (ds) {
      const gy = isl.heightAt(ds.x, ds.z);
      if (Math.hypot(px - ds.x, pz - ds.z) < 2.9 && Math.abs(p.pos.y - gy) < 4.0) {
        const res = holdHint(game, `dig:${isl.id}:${digIdx}`, dt, 2.2, 'Копать клад', () => {
          finishDig(game, isl, ds, digIdx);
        }, (_t, d) => {
          game._digFxT -= d;
          if (game._digFxT <= 0) {
            game._digFxT = 0.36;
            game.audio?.play('dig');
            game.effects?.dust(ds.x, gy + 0.25, ds.z, 7, [0.55, 0.46, 0.34]);
            if (Math.random() < 0.5) game.camShake?.(0.05);
          }
        });
        return res;
      }
    }
  }

  // 3e. Tomb of the Bone Claw (hold E)
  const stage = story.stage;
  const tp = story.tombPosition();
  if (tp) {
    const ty = tp.y - 1.2;
    const nearTomb = Math.hypot(px - tp.x, pz - tp.z) < 4.2 && Math.abs(p.pos.y - ty) < 5.5;
    if (nearTomb && stage === 'tomb') {
      const res = holdHint(game, 'tomb', dt, 1.8, 'Открыть Могилу Костяного Когтя', () => {
        const ok = story.openTomb();
        if (ok) {
          game.camShake?.(0.65);
          game.effects?.soulBurst(tp.x, ty + 1.2, tp.z, 30, [1.6, 0.4, 0.3]);
          game.saveGame();
        }
      }, (_t, d) => {
        game._digFxT -= d;
        if (game._digFxT <= 0) {
          game._digFxT = 0.4;
          game.audio?.play('creak');
          game.effects?.soulBurst(tp.x, ty + 0.9, tp.z, 5, [1.4, 0.35, 0.25]);
          game.effects?.dust(tp.x, ty + 0.3, tp.z, 6, [0.4, 0.36, 0.34]);
        }
      });
      return res;
    }
    if (nearTomb && stage === 'keys') {
      return { text: `Могила запечатана · Ключи Мертвецов: ${story.keysCount()} / 3`, key: '✕', warn: true };
    }
  }

  return null;
}

export function updateInteractions(game, dt) {
  let hint = null;
  try {
    hint = run(game, dt);
  } catch (e) {
    console.error('Interaction error:', e);
    hint = null;
  }
  if (!hint || !hint.hold) {
    if (game._holdKey !== null) { game._holdKey = null; game._holdT = 0; }
  }
  game._hint = hint || null;
}
