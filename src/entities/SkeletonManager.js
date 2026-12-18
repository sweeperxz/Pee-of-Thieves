import { Skeleton } from './Skeleton.js';
import { HOSTILE_ISLAND_IDS } from '../world/islands.js';
import { randRange } from '../core/utils.js';

// Spawns, tracks and respawns regular skeletons (camps) and island bosses.
export class SkeletonManager {
  constructor(game) {
    this.game = game;
    this.world = game.world;
    this.combat = game.combat;
    this.states = new Map();
    this.hostileIds = HOSTILE_ISLAND_IDS;
    this.finalDelay = 0;
  }

  getState(isl) {
    let st = this.states.get(isl.id);
    if (!st) {
      st = {
        camps: isl.campSpots.map(() => ({ members: [], cooldown: 0 })),
        boss: null,
        bossCooldown: 0,
        finalSpawned: false,
      };
      this.states.set(isl.id, st);
    }
    return st;
  }

  spawn(opts) {
    const sk = new Skeleton(this.game, opts);
    this.combat.addEnemy(sk);
    return sk;
  }

  removeQuiet(sk) {
    if (!sk || sk.removed) return;
    sk.remove();
  }

  onStageChanged(stage) {
    if (stage === 'final') this.finalDelay = 2.4;
  }

  onBossKilled(boss) {
    const st = this.states.get(boss.homeIsland);
    if (st && st.boss === boss) {
      st.boss = null;
      st.bossCooldown = 4;
      st.finalSpawned = boss.bossId === 'final';
    }
    // despawn remaining summoned minions after a short while? They stay as normal enemies until killed.
  }

  update(dt, player) {
    const world = this.world;
    const px = player.pos.x, pz = player.pos.z;
    const boss = player.mode === 'helm' ? null : null; // player is on ship? enemies only aggro when near
    void boss;
    if (this.finalDelay > 0) this.finalDelay = Math.max(0, this.finalDelay - dt);

    for (const id of this.hostileIds) {
      const isl = world.getIslandById(id);
      if (!isl) continue;
      const st = this.getState(isl);
      const distIsl = Math.hypot(px - isl.cx, pz - isl.cz);

      // ---------------- Camps ----------------
      for (let ci = 0; ci < isl.campSpots.length; ci++) {
        const camp = isl.campSpots[ci];
        const cs = st.camps[ci];
        // prune removed members
        if (cs.members.length) cs.members = cs.members.filter(m => !m.removed);
        if (cs.members.length === 0) {
          if (cs.cooldown > 0) cs.cooldown -= dt;
          const dc = Math.hypot(px - camp.x, pz - camp.z);
          if (cs.cooldown <= 0 && dc < 92 && distIsl < isl.R + 120 && player.alive) {
            this.spawnCamp(isl, camp, cs);
          }
        } else if (distIsl > isl.R + 280) {
          let anyAggro = false;
          for (const m of cs.members) if (m.alive && m.aggro) { anyAggro = true; break; }
          if (!anyAggro) {
            for (const m of cs.members) this.removeQuiet(m);
            cs.members = [];
            cs.cooldown = 12;
          }
        }
      }

      // ---------------- Boss ----------------
      if (!isl.boss) continue;
      const def = isl.boss;
      const defeated = this.game.story.isBossDefeated(def.id);
      // clean up dead ref
      if (st.boss && (st.boss.removed || (!st.boss.alive && st.boss.deadT > 2.0))) {
        st.boss = null;
      }
      if (st.bossCooldown > 0) st.bossCooldown -= dt;
      if (st.boss) {
        const b = st.boss;
        const dArena = Math.hypot(px - isl.arena.x, pz - isl.arena.z);
        // despawn if player left or died
        if (!b.alive && b.deadT > 1.4) {
          // handled by onBossKilled; safety
        } else if ((dArena > 62 || !player.alive) && b.alive) {
          for (const e of [...this.combat.enemies]) {
            if (e.summonedBy === b) this.removeQuiet(e);
          }
          this.removeQuiet(b);
          st.boss = null;
          st.bossCooldown = 9;
          this.game.onBossDespawned?.(b, isl);
        } else if (b.alive) {
          // Keep boss awake if player in arena
          if (dArena < isl.arena.r + 10) b.aggro = true;
        }
        continue;
      }
      if (defeated || st.bossCooldown > 0) continue;
      if (this.game.story.stage === 'wake') continue;
      const arena = isl.arena;
      const dArena = Math.hypot(px - arena.x, pz - arena.z);
      const onIslandLevel = Math.abs(player.pos.y - arena.y) < 11;
      if (def.id === 'final') {
        if (this.game.story.stage !== 'final') continue;
        if (this.finalDelay > 0) continue;
        if (dArena > arena.r + 12 || !onIslandLevel) continue;
      } else {
        if (dArena > arena.r + 1.5 || !onIslandLevel) continue;
        // require the player to actually be on foot/ship near arena, not sailing by at sea level
        if (player.pos.y < arena.y - 4) continue;
      }
      const sp = isl.arenaGroup.userData.bossSpawn;
      const b = this.spawn({
        kind: 'boss', bossId: def.id, x: sp.x, y: sp.y + 0.11, z: sp.z,
        yaw: Math.atan2(px - sp.x, pz - sp.z) + Math.PI, islandId: isl.id, aggro: true,
      });
      b.homeIsland = isl.id;
      st.boss = b;
      this.game.onBossSpawned?.(b, isl);
    }
  }

  spawnCamp(isl, camp, cs) {
    const count = 2 + (Math.random() < 0.45 ? 1 : 0);
    const hasGunner = Math.random() < 0.65;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.8;
      const r = 2.2 + Math.random() * 2.4;
      const x = camp.x + Math.cos(a) * r, z = camp.z + Math.sin(a) * r;
      const gi = this.world.groundInfo(x, z);
      const y = gi && gi.y > 0.3 ? gi.y : camp.y;
      const kind = hasGunner && i === 0 ? 'gunner' : 'grunt';
      const sk = this.spawn({
        kind, x, y, z, islandId: isl.id, yaw: Math.atan2(camp.x - x, camp.z - z),
        hat: i % 4, aggroRange: 21,
      });
      cs.members.push(sk);
    }
    cs.cooldown = 0;
  }
}
