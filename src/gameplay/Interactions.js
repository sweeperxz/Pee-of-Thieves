import * as THREE from 'three';
import { clamp } from '../core/utils.js';

function updateCapstan(game, dt, p, ship) {
  const audio = game.audio, fx = game.effects;
  if (game._ePressed) {
    game._ePressed = false;
    p.exitHelm();
    return null;
  }
  const keys = game.keys;
  const wDown = keys.has('KeyW') || keys.has('ArrowUp');
  const sDown = keys.has('KeyS') || keys.has('ArrowDown');
  // Latch a direction per key press so holding W does not bounce around anchorT = 0.5.
  if (wDown && !p._capW) ship._anchorDir = ship.anchorT < 0.5 ? 1 : -1;
  else if (sDown && !p._capS) ship._anchorDir = ship.anchorT < 0.5 ? -1 : 1;
  p._capW = wDown; p._capS = sDown;
  let moving = false;
  if ((wDown || sDown) && ship._anchorDir) {
    const prev = ship.anchorT;
    const dir = ship._anchorDir;
    const next = clamp(prev + dir * dt / 3.4, 0, 1);
    ship.anchorT = next;
    moving = next !== prev;
    if (moving) {
      const downCross = prev < 0.45 && next >= 0.45;
      const upCross = prev >= 0.45 && next < 0.45;
      if (downCross || upCross) {
        const a = ship.model.anchor;
        if (a) {
          const wp = ship.localToWorldXZ(a.x, a.z);
          const wy = ship.waterYAt(wp.x, wp.z);
          const power = downCross ? 1.25 : 0.7;
          fx?.splash(wp.x, wy, wp.z, downCross ? 16 : 8, power);
          fx?.foamBurst(wp.x, wy, wp.z, downCross ? 8 : 4, 1.6, [0.95, 0.98, 1], 1.2);
          audio?.play('splash', { power });
        }
      }
      p._capFxT -= dt;
      if (p._capFxT <= 0) { p._capFxT = 0.55; audio?.play('creak'); }
      if ((dir > 0 && next >= 1) || (dir < 0 && next <= 0)) ship._anchorDir = 0;
    }
  }
  ship.anchorMoving = moving;
  if (!wDown && !sDown) ship._anchorDir = 0;
  const up = moving ? ship._anchorDir > 0 : ship.anchorT < 0.5;
  return {
    text: `${up ? 'Опустить якорь' : 'Поднять якорь'} · E — отпустить`,
    key: 'W',
    hold: moving,
    progress: ship.anchorT,
    steer: true,
  };
}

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

const STATION_LABELS = {
  board: 'Доска контрактов', armory: 'Оружейная', shipwright: 'Верфь',
  vanity: 'Гардероб', barrel: 'Бочка',
};

// ---------------------------------------------------------------------------
// Per-frame interaction resolution (called only during active gameplay)
// ---------------------------------------------------------------------------
function run(game, dt) {
  const p = game.player, ship = game.ship, ui = game.ui, world = game.world;
  const story = game.story, contracts = game.contracts;

  // ---- 1. At the helm / capstan ----
  if (p.mode === 'helm') {
    if (p.helmStation === 'capstan') return updateCapstan(game, dt, p, ship);
    if (game._ePressed) {
      game._ePressed = false;
      p.exitHelm();
      ship.steerInput = 0;
      game.audio?.play('creak');
      return null;
    }
    return { text: 'Отпустить штурвал', key: 'E', steer: true };
  }

  // ---- 2. On deck: wheel, capstan or disembark (nearest station wins in overlap) ----
  if (p.mode === 'ship') {
    const wc = ship.model.wheelCenter;
    const dw = Math.hypot(p.lx - (wc ? wc.x : 0), p.lz - (wc ? wc.z : 5.72));
    const cp = ship.model.capstan;
    const dc = cp ? Math.hypot(p.lx - cp.x, p.lz - cp.z) : Infinity;
    const nearWheel = dw < 1.45;
    const nearCapstan = dc < 1.6;
    if (nearCapstan && (!nearWheel || dc < dw)) {
      if (game._ePressed) {
        game._ePressed = false;
        p.enterCapstan();
        ship.steerInput = 0;
        return null;
      }
      return { text: 'Взять кабестан', key: 'E' };
    }
    if (nearWheel) {
      if (game._ePressed) {
        game._ePressed = false;
        p.enterHelm();
        ship.steerInput = 0;
        return null;
      }
      return { text: 'Встать за штурвал', key: 'E' };
    }
    // Deck cannons sit between the helm stations and the bow; wheel/capstan keep priority.
    const cannons = ship.model.cannons || [];
    let cannon = null, bestCannonD = Infinity;
    for (const c of cannons) {
      if (!c) continue;
      const dx = Math.abs(p.lx - c.lx), dz = Math.abs(p.lz - c.lz);
      if (dx > 1.25 || dz > 1.35) continue;
      const d = Math.hypot(dx, dz);
      if (d < bestCannonD) { bestCannonD = d; cannon = c; }
    }
    if (cannon) {
      const cooling = (cannon.cooldown || 0) > 0.05;
      if (game._ePressed) {
        game._ePressed = false;
        if (cooling) {
          game.audio?.play('empty');
          return null;
        }
        const fired = game.combat?.cannons?.fire(cannon);
        if (!fired) game.audio?.play('empty');
        return null;
      }
      return { text: cooling ? 'Пушка перезаряжается…' : 'Выстрелить из пушки', key: 'E' };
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

  // 3a. Boarding: dock pier keeps the classic prompt; from water / low shore anywhere
  // along the hull the player climbs aboard at their projected deck position.
  const docked = ship.dockedIsland();
  const nearDockEnd = !!(docked && Math.hypot(px - docked.dockEnd.x, pz - docked.dockEnd.z) < 7.0);
  const atDockPier = nearDockEnd && !p.swimming && p.wading <= 0.08 && p.surface === 'wood';
  if (!atDockPier) {
    const loc = ship.worldToLocalXZ(px, pz);
    const shipY = ship.object.position.y;
    const nearHull = Math.abs(loc.x) <= 4.2 && loc.z >= -12 && loc.z <= 11.5;
    const inWaterOrLow = p.swimming || p.wading > 0.08 || p.pos.y < shipY + 3.3;
    if (nearHull && inWaterOrLow) {
      const jumping = p.jumpPressed || (!p.onGround && p.vy > 3.2 && p.airTime < 0.22);
      const lowEnoughToLeap = p.swimming || p.wading > 0.08 || p.pos.y < shipY + 1.45;
      if (jumping && lowEnoughToLeap) {
        p.jumpReq = false;
        p.jumpPressed = false;
        p.boardShipAt(loc.x, loc.z);
        game.audio?.play('jump');
        return null;
      }
      if (game._ePressed) {
        game._ePressed = false;
        p.jumpPressed = false;
        p.boardShipAt(loc.x, loc.z);
        game.audio?.play('jump');
        return null;
      }
      return { text: 'Взобраться на борт', key: 'E' };
    }
  }
  if (docked && nearDockEnd) {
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
      } else if (it.type === 'vanity') {
        game.unlockPointer?.();
        ui.openPanel('vanity', { island: it.island });
      } else if (it.type === 'barrel') {
        game.unlockPointer?.();
        ui.openPanel('barrel', { island: it.island });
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
