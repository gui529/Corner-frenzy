import {
  FOOTMAN_BOUNTY,
  HERO_BOUNTY,
  HERO_COST,
  HEROES,
  ITEMS,
  RACES,
  SPAWN_EVERY,
  START_GOLD,
  TICK_HZ,
  TIER_COST,
  TIER_DELAY,
  WORLD,
  unitSprite,
  unitStats,
  type HeroId,
  type ItemId,
  type RaceId,
} from "./data";
import { buildMap, isBlockedWorld, type GameMap } from "./map";
import type { ClientMsg, SnapFx, Snapshot } from "./protocol";

const DT = 1 / TICK_HZ;

export interface PlayerState {
  slot: number;
  team: number;
  name: string;
  bot: boolean;
  alive: boolean;
  gold: number;
  tier: number;
  race: RaceId | null;
  attack: number;
  armor: number;
  hero: HeroId | null;
  level: number;
  xp: number;
  items: ItemId[];
  rallyX: number;
  rallyY: number;
  spawnCd: number;
  respawn: number;
  scroll: number;
  connected: boolean;
}

interface Ent {
  id: number;
  owner: number;
  team: number;
  kind: "unit" | "hero";
  x: number;
  y: number;
  hp: number;
  mhp: number;
  mana: number;
  mmana: number;
  tx: number;
  ty: number;
  target: number;
  hall: string;
  cd: number;
  root: number;
  haste: number;
  shield: number;
  venom: number;
  fort: number;
  dead: boolean;
  hero: HeroId | null;
}

interface Bld {
  id: string;
  kind: string;
  slot: number;
  team: number;
  x: number;
  y: number;
  hp: number;
  mhp: number;
  sprite: string;
  alive: boolean;
}

export class Match {
  map: GameMap;
  players: PlayerState[] = [];
  units: Ent[] = [];
  buildings: Bld[] = [];
  fx: SnapFx[] = [];
  time = 0;
  phase: "pick" | "play" | "over" = "pick";
  pickLeft = 18;
  winner: number | null = null;
  message = "Choose a hero";
  nextId = 1;
  cds = new Map<number, [number, number, number]>();

  constructor(roster: { slot: number; name: string; bot: boolean }[]) {
    this.map = buildMap();
    for (const r of roster) {
      const team = Math.floor(r.slot / 2);
      const origin = this.map.buildings.find((b) => b.kind === "barracks" && b.slot === r.slot)!;
      this.players.push({
        slot: r.slot,
        team,
        name: r.name,
        bot: r.bot,
        alive: true,
        gold: START_GOLD,
        tier: 0,
        race: null,
        attack: 0,
        armor: 0,
        hero: null,
        level: 1,
        xp: 0,
        items: [],
        rallyX: WORLD / 2,
        rallyY: WORLD / 2,
        spawnCd: 1.2 + r.slot * 0.15,
        respawn: 0,
        scroll: 0,
        connected: true,
      });
      this.cds.set(r.slot, [0, 0, 0]);
      void origin;
    }
    for (const b of this.map.buildings) {
      const barracks = b.kind === "barracks";
      const owner = this.players.find((p) => p.slot === b.slot);
      if (barracks && !owner) continue;
      this.buildings.push({
        id: b.id,
        kind: b.kind,
        slot: b.slot,
        team: b.team,
        x: b.x,
        y: b.y,
        hp: barracks ? 1600 : 1,
        mhp: barracks ? 1600 : 1,
        sprite: b.sprite,
        alive: true,
      });
    }
  }

  player(slot: number): PlayerState | undefined {
    return this.players.find((p) => p.slot === slot);
  }

  command(slot: number, msg: ClientMsg): void {
    const p = this.player(slot);
    if (!p || !p.alive) return;
    if (msg.t === "hero" && this.phase === "pick") {
      this.pickHero(p, msg.hero);
      return;
    }
    if (this.phase !== "play") return;
    const hero = this.units.find((u) => u.owner === slot && u.kind === "hero" && !u.dead);
    if (msg.t === "move" && hero) {
      hero.tx = msg.x;
      hero.ty = msg.y;
      hero.target = 0;
      hero.hall = "";
    } else if (msg.t === "attack" && hero) {
      const foe = this.units.find((u) => u.id === msg.id && !u.dead && u.team !== p.team);
      if (foe) {
        hero.target = foe.id;
        hero.hall = "";
      }
    } else if (msg.t === "attackHall" && hero) {
      const hall = this.buildings.find((b) => b.id === msg.id && b.kind === "barracks" && b.alive && b.team !== p.team);
      if (hall) {
        hero.hall = hall.id;
        hero.target = 0;
      }
    } else if (msg.t === "rally") {
      p.rallyX = msg.x;
      p.rallyY = msg.y;
    } else if (msg.t === "cast" && hero) {
      this.cast(p, hero, msg.slot, msg.x, msg.y, msg.id ?? 0);
    } else if (msg.t === "buy") {
      this.buy(p, hero, msg.item);
    } else if (msg.t === "upgrade") {
      this.upgrade(p, msg.what, msg.race);
    }
  }

  pickHero(p: PlayerState, hero: HeroId): void {
    if (p.hero || p.gold < HERO_COST) return;
    p.hero = hero;
    p.gold -= HERO_COST;
    this.spawnHero(p);
  }

  spawnHero(p: PlayerState): void {
    if (!p.hero) return;
    const b = this.buildings.find((x) => x.kind === "barracks" && x.slot === p.slot && x.alive);
    if (!b) return;
    const def = HEROES[p.hero];
    const bonusHp = p.items.includes("ring") ? 120 : 0;
    const levelHp = (p.level - 1) * 42;
    this.units.push({
      id: this.nextId++,
      owner: p.slot,
      team: p.team,
      kind: "hero",
      x: b.x + 36,
      y: b.y + 28,
      hp: def.hp + bonusHp + levelHp,
      mhp: def.hp + bonusHp + levelHp,
      mana: def.mana + (p.level - 1) * 12,
      mmana: def.mana + (p.level - 1) * 12,
      tx: b.x + 36,
      ty: b.y + 48,
      target: 0,
      hall: "",
      cd: 0,
      root: 0,
      haste: 0,
      shield: 0,
      venom: 0,
      fort: 0,
      dead: false,
      hero: p.hero,
    });
  }

  buy(p: PlayerState, hero: Ent | undefined, item: ItemId): void {
    const def = ITEMS[item];
    if (!def || p.gold < def.cost || !hero) return;
    const shop = this.buildings.find((b) => (def.shop === "center" ? b.kind === "vault" || b.kind === "shop" : b.kind === "home" && b.team === p.team));
    const near = this.buildings.some((b) => {
      const ok = def.shop === "center" ? b.kind === "vault" || b.kind === "shop" : b.kind === "home" && b.team === p.team;
      return ok && Math.hypot(hero.x - b.x, hero.y - b.y) < 150;
    });
    if (!near || !shop) return;
    if ((item === "claws" || item === "ring" || item === "boots") && p.items.includes(item)) return;
    p.gold -= def.cost;
    if (item === "salve") hero.hp = Math.min(hero.mhp, hero.hp + 220);
    else if (item === "clarity") hero.mana = Math.min(hero.mmana, hero.mana + 160);
    else if (item === "scroll") p.scroll = 12;
    else {
      p.items.push(item);
      if (item === "ring") {
        hero.mhp += 120;
        hero.hp += 120;
      }
    }
  }

  upgrade(p: PlayerState, what: "tier" | "attack" | "armor" | "race", race?: RaceId): void {
    const b = this.buildings.find((x) => x.kind === "barracks" && x.slot === p.slot && x.alive);
    if (!b) return;
    if (what === "race" && race && RACES[race]) {
      if (p.race) return;
      p.race = race;
      b.sprite = RACES[race].hall;
      return;
    }
    if (what === "attack" && p.attack < 3 && p.gold >= 180 + p.attack * 80) {
      p.gold -= 180 + p.attack * 80;
      p.attack += 1;
    } else if (what === "armor" && p.armor < 3 && p.gold >= 180 + p.armor * 80) {
      p.gold -= 180 + p.armor * 80;
      p.armor += 1;
    } else if (what === "tier" && p.tier < 3) {
      const next = p.tier + 1;
      if (this.time < TIER_DELAY[next] || p.gold < TIER_COST[next]) return;
      if (!p.race) p.race = "warden";
      p.gold -= TIER_COST[next];
      p.tier = next;
      b.sprite = RACES[p.race].hall;
      b.mhp += 500;
      b.hp += 500;
    }
  }

  cast(p: PlayerState, hero: Ent, slot: 0 | 1 | 2, x: number, y: number, targetId: number): void {
    if (!p.hero) return;
    const cds = this.cds.get(p.slot)!;
    if (cds[slot] > 0) return;
    const costs = [40, 70, 55];
    if (hero.mana < costs[slot]) return;
    hero.mana -= costs[slot];
    cds[slot] = slot === 1 ? 8 : 6;
    const foe = this.units.find((u) => u.id === targetId && !u.dead && u.team !== p.team);
    if (p.hero === "ember") {
      if (slot === 0) {
        const t = foe ?? this.nearestEnemy(hero, 220);
        if (t) this.hurt(t, 70 + p.level * 8, p.slot);
        this.fx.push({ x: t?.x ?? x, y: t?.y ?? y, kind: "bolt", life: 0.35 });
      } else if (slot === 1) {
        for (const u of this.units) {
          if (!u.dead && u.team !== p.team && Math.hypot(u.x - hero.x, u.y - hero.y) < 130) this.hurt(u, 55 + p.level * 6, p.slot);
        }
        this.fx.push({ x: hero.x, y: hero.y, kind: "nova", life: 0.45 });
      } else hero.shield = 4;
    } else if (p.hero === "shade") {
      if (slot === 0) {
        const t = foe ?? this.nearestEnemy(hero, 240);
        if (t) {
          hero.x = t.x - 18;
          hero.y = t.y;
          this.hurt(t, 60 + p.level * 7, p.slot);
        }
      } else if (slot === 1) hero.venom = 6;
      else hero.haste = 4;
    } else if (p.hero === "grove") {
      if (slot === 0) {
        const ally = this.units
          .filter((u) => !u.dead && u.team === p.team)
          .sort((a, b) => Math.hypot(a.x - hero.x, a.y - hero.y) - Math.hypot(b.x - hero.x, b.y - hero.y))[0];
        if (ally) ally.hp = Math.min(ally.mhp, ally.hp + 90 + p.level * 8);
        this.fx.push({ x: ally?.x ?? hero.x, y: ally?.y ?? hero.y, kind: "heal", life: 0.4 });
      } else if (slot === 1) {
        const t = foe ?? this.nearestEnemy(hero, 220);
        if (t) t.root = 2.2;
      } else {
        for (const u of this.units) {
          if (!u.dead && u.team === p.team && Math.hypot(u.x - hero.x, u.y - hero.y) < 150) u.hp = Math.min(u.mhp, u.hp + 40);
        }
        this.fx.push({ x: hero.x, y: hero.y, kind: "heal", life: 0.45 });
      }
    } else if (p.hero === "iron") {
      if (slot === 0) {
        for (const u of this.units) {
          if (!u.dead && u.team !== p.team && Math.hypot(u.x - hero.x, u.y - hero.y) < 110) this.hurt(u, 48 + p.level * 5, p.slot);
        }
        this.fx.push({ x: hero.x, y: hero.y, kind: "nova", life: 0.4 });
      } else if (slot === 1) {
        for (const u of this.units) {
          if (!u.dead && u.team !== p.team && Math.hypot(u.x - hero.x, u.y - hero.y) < 160) u.target = hero.id;
        }
      } else hero.fort = 5;
    }
  }

  nearestEnemy(hero: Ent, range: number): Ent | undefined {
    let best: Ent | undefined;
    let bestD = range;
    for (const u of this.units) {
      if (u.dead || u.team === hero.team) continue;
      const d = Math.hypot(u.x - hero.x, u.y - hero.y);
      if (d < bestD) {
        bestD = d;
        best = u;
      }
    }
    return best;
  }

  hurt(target: Ent, amount: number, fromSlot: number): void {
    const owner = this.player(target.owner);
    const armor = (owner?.armor ?? 0) * 1.4 + (target.fort > 0 ? 6 : 0);
    let dmg = Math.max(4, amount - armor);
    if (target.shield > 0) dmg *= 0.55;
    target.hp -= dmg;
    this.fx.push({ x: target.x, y: target.y - 10, kind: "hit", life: 0.22 });
    if (target.hp <= 0) this.kill(target, fromSlot);
  }

  kill(target: Ent, fromSlot: number): void {
    if (target.dead) return;
    target.dead = true;
    target.hp = 0;
    const killer = this.player(fromSlot);
    const victim = this.player(target.owner);
    const bounty = target.kind === "hero" ? HERO_BOUNTY : victim ? unitStats(victim.race, victim.tier).bounty : FOOTMAN_BOUNTY;
    if (killer) {
      killer.gold += bounty;
      const hero = this.units.find((u) => u.owner === killer.slot && u.kind === "hero");
      if (hero) this.grantXp(killer, hero, target.kind === "hero" ? 80 : 12);
    }
    if (target.kind === "hero" && victim) victim.respawn = 7 + victim.level;
    this.fx.push({ x: target.x, y: target.y, kind: "die", life: 0.4 });
  }

  grantXp(p: PlayerState, hero: Ent, amount: number): void {
    p.xp += amount;
    while (p.level < 10 && p.xp >= p.level * 70) {
      p.xp -= p.level * 70;
      p.level += 1;
      hero.mhp += 42;
      hero.hp += 42;
      hero.mmana += 12;
      hero.mana += 12;
    }
  }

  step(): void {
    if (this.phase === "over") return;
    this.time += DT;
    if (this.phase === "pick") {
      this.pickLeft -= DT;
      for (const p of this.players) {
        if (!p.hero) {
          if (p.bot || this.pickLeft <= 0) {
            const ids: HeroId[] = ["ember", "shade", "grove", "iron"];
            this.pickHero(p, ids[p.slot % 4]);
          }
        }
      }
      if (this.players.every((p) => p.hero) || this.pickLeft <= 0) {
        this.phase = "play";
        this.message = "Destroy the enemy barracks";
      }
      return;
    }

    for (const p of this.players) {
      if (!p.alive) continue;
      p.scroll = Math.max(0, p.scroll - DT);
      p.spawnCd -= DT;
      const hall = this.buildings.find((b) => b.kind === "barracks" && b.slot === p.slot);
      if (hall?.alive && p.spawnCd <= 0) {
        p.spawnCd = Math.max(2.2, SPAWN_EVERY - p.tier * 0.25);
        this.spawnUnit(p, hall);
      }
      if (p.respawn > 0) {
        p.respawn -= DT;
        if (p.respawn <= 0 && hall?.alive) this.spawnHero(p);
      }
      const hero = this.units.find((u) => u.owner === p.slot && u.kind === "hero" && !u.dead);
      if (hero) {
        const atVault = this.buildings.some((b) => b.kind === "vault" && Math.hypot(hero.x - b.x, hero.y - b.y) < 120);
        hero.mana = Math.min(hero.mmana, hero.mana + (atVault ? 18 : 4) * DT);
        hero.hp = Math.min(hero.mhp, hero.hp + 2 * DT);
      }
      if (p.bot) this.think(p);
    }

    const cdsAll = this.cds;
    for (const cds of cdsAll.values()) {
      cds[0] = Math.max(0, cds[0] - DT);
      cds[1] = Math.max(0, cds[1] - DT);
      cds[2] = Math.max(0, cds[2] - DT);
    }

    for (const u of this.units) {
      if (u.dead) continue;
      u.cd = Math.max(0, u.cd - DT);
      u.root = Math.max(0, u.root - DT);
      u.haste = Math.max(0, u.haste - DT);
      u.shield = Math.max(0, u.shield - DT);
      u.venom = Math.max(0, u.venom - DT);
      u.fort = Math.max(0, u.fort - DT);
      this.act(u);
    }

    this.units = this.units.filter((u) => !u.dead);
    for (const f of this.fx) f.life -= DT;
    this.fx = this.fx.filter((f) => f.life > 0);
    this.checkWin();
  }

  spawnUnit(p: PlayerState, hall: Bld): void {
    const living = this.units.filter((u) => u.owner === p.slot && u.kind === "unit" && !u.dead).length;
    if (living >= 14) return;
    const st = unitStats(p.race, p.tier);
    this.units.push({
      id: this.nextId++,
      owner: p.slot,
      team: p.team,
      kind: "unit",
      x: hall.x + (p.slot % 2 === 0 ? 30 : -30),
      y: hall.y + 34,
      hp: st.hp,
      mhp: st.hp,
      mana: 0,
      mmana: 0,
      tx: p.rallyX,
      ty: p.rallyY,
      target: 0,
      hall: "",
      cd: 0.2,
      root: 0,
      haste: 0,
      shield: 0,
      venom: 0,
      fort: 0,
      dead: false,
      hero: null,
    });
  }

  act(u: Ent): void {
    const p = this.player(u.owner)!;
    const base = u.kind === "hero" && u.hero ? HEROES[u.hero] : unitStats(p.race, p.tier);
    const st = { ...base, cooldown: "cooldown" in base ? base.cooldown : 0.85 };
    const dmgBonus = u.kind === "hero" ? (p.items.includes("claws") ? 10 : 0) + (p.level - 1) * 3 : p.attack * 3;
    let target = this.units.find((o) => o.id === u.target && !o.dead && o.team !== u.team);
    if (!target) u.target = 0;
    const orderedHall = u.kind === "hero" ? this.buildings.find((b) => b.id === u.hall && b.alive && b.team !== u.team) : undefined;
    if (!orderedHall) u.hall = "";
    if (!target && !orderedHall) {
      const aggro = u.kind === "hero" ? st.range + 28 : 210;
      if (u.kind !== "hero" || Math.hypot(u.tx - u.x, u.ty - u.y) < 12) {
        target = this.nearestEnemy(u, aggro);
        if (target) u.target = target.id;
      } else if (u.kind === "hero") {
        target = this.nearestEnemy(u, st.range + 8);
        if (target) u.target = target.id;
      }
    }
    if (!target && orderedHall) {
      const distHall = Math.hypot(orderedHall.x - u.x, orderedHall.y - u.y);
      if (distHall <= 74) {
        if (u.cd <= 0) {
          orderedHall.hp -= Math.max(6, st.damage + dmgBonus - 2);
          u.cd = 0.85;
          this.fx.push({ x: orderedHall.x, y: orderedHall.y - 20, kind: "hit", life: 0.22 });
          if (orderedHall.hp <= 0) this.raze(orderedHall, p.slot);
        }
        return;
      }
      u.tx = orderedHall.x;
      u.ty = orderedHall.y + 36;
    } else if (!target) {
      const hall = this.buildings.find((b) => b.kind === "barracks" && b.alive && b.team !== u.team && Math.hypot(b.x - u.x, b.y - u.y) < 78);
      if (hall && u.cd <= 0) {
        hall.hp -= Math.max(6, st.damage + dmgBonus - 2);
        u.cd = st.cooldown;
        this.fx.push({ x: hall.x, y: hall.y - 20, kind: "hit", life: 0.22 });
        if (hall.hp <= 0) this.raze(hall, p.slot);
        return;
      }
    }
    const goalX = target ? target.x : u.kind === "unit" ? p.rallyX : u.tx;
    const goalY = target ? target.y : u.kind === "unit" ? p.rallyY : u.ty;
    const dist = target ? Math.hypot(target.x - u.x, target.y - u.y) : Math.hypot(goalX - u.x, goalY - u.y);
    const range = st.range;
    if (target && dist <= range + 8) {
      if (u.cd <= 0) {
        const venom = u.venom > 0 ? 12 : 0;
        this.hurt(target, st.damage + dmgBonus + venom, u.owner);
        u.cd = u.kind === "hero" ? 0.85 : st.cooldown;
      }
      return;
    }
    if (u.root > 0) return;
    if (!target && u.kind === "hero" && dist < 6) return;
    let speed = st.speed + (u.haste > 0 ? 50 : 0) + (u.kind === "hero" && p.items.includes("boots") ? 18 : 0) + (u.kind === "unit" && p.scroll > 0 ? 28 : 0);
    const dx = goalX - u.x;
    const dy = goalY - u.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = u.x + (dx / len) * speed * DT;
    const ny = u.y + (dy / len) * speed * DT;
    if (!isBlockedWorld(this.map, nx, ny)) {
      u.x = nx;
      u.y = ny;
    } else if (!isBlockedWorld(this.map, nx, u.y)) u.x = nx;
    else if (!isBlockedWorld(this.map, u.x, ny)) u.y = ny;
    else {
      u.x += (Math.random() - 0.5) * 8;
      u.y += (Math.random() - 0.5) * 8;
    }
    // Soft separation.
    for (const o of this.units) {
      if (o.id === u.id || o.dead) continue;
      const d = Math.hypot(o.x - u.x, o.y - u.y);
      if (d > 0 && d < 16) {
        u.x += ((u.x - o.x) / d) * 0.6;
        u.y += ((u.y - o.y) / d) * 0.6;
      }
    }
  }

  raze(hall: Bld, fromSlot: number): void {
    hall.alive = false;
    hall.hp = 0;
    const victim = this.player(hall.slot);
    if (victim) {
      victim.alive = false;
      for (const u of this.units) if (u.owner === victim.slot) u.dead = true;
    }
    const killer = this.player(fromSlot);
    if (killer) killer.gold += 400;
    this.message = `${victim?.name ?? "A barracks"} has fallen`;
  }

  eliminate(slot: number): void {
    const hall = this.buildings.find((b) => b.kind === "barracks" && b.slot === slot);
    if (hall?.alive) this.raze(hall, -1);
    const p = this.player(slot);
    if (p) p.connected = false;
  }

  think(p: PlayerState): void {
    const hero = this.units.find((u) => u.owner === p.slot && u.kind === "hero" && !u.dead);
    if (!p.race && this.time > 8) this.upgrade(p, "race", (["warden", "swarm", "ranger", "bulwark"] as RaceId[])[p.team]);
    if (p.gold > 1400 && p.tier < 3) this.upgrade(p, "tier");
    if (p.gold > 500) this.upgrade(p, p.attack <= p.armor ? "attack" : "armor");
    if (!hero) return;
    const enemy = this.nearestEnemy(hero, 260);
    if (enemy) {
      hero.target = enemy.id;
      hero.hall = "";
      if (Math.hypot(enemy.x - hero.x, enemy.y - hero.y) < 150) this.cast(p, hero, 1, enemy.x, enemy.y, enemy.id);
    } else {
      hero.target = 0;
      hero.tx = WORLD / 2 + (p.team - 1.5) * 40;
      hero.ty = WORLD / 2;
    }
    const foeHall = this.buildings.find((b) => b.kind === "barracks" && b.alive && b.team !== p.team);
    if (foeHall && this.time > 70) {
      p.rallyX = foeHall.x;
      p.rallyY = foeHall.y;
    }
  }

  checkWin(): void {
    const teams = new Set(this.players.filter((p) => p.alive).map((p) => p.team));
    if (teams.size <= 1 && this.phase === "play") {
      this.phase = "over";
      this.winner = teams.size === 1 ? [...teams][0] : null;
      this.message = this.winner === null ? "No team remains" : `Team ${this.winner + 1} wins`;
    }
  }

  snapshot(slot: number): Snapshot {
    const p = this.player(slot) ?? this.players[0];
    const nextTier = Math.min(3, p.tier + 1);
    return {
      t: "snap",
      time: this.time,
      phase: this.phase,
      you: p.slot,
      gold: p.gold,
      tier: p.tier,
      race: p.race,
      attack: p.attack,
      armor: p.armor,
      hero: p.hero,
      level: p.level,
      xp: p.xp,
      respawn: Math.max(0, p.respawn),
      tierWait: Math.max(0, TIER_DELAY[nextTier] - this.time),
      items: p.items,
      cds: this.cds.get(p.slot) ?? [0, 0, 0],
      focus: this.units.find((u) => u.owner === p.slot && u.kind === "hero" && !u.dead)?.target ?? 0,
      focusHall: this.units.find((u) => u.owner === p.slot && u.kind === "hero" && !u.dead)?.hall ?? "",
      units: this.units.filter((u) => !u.dead).map((u) => {
        const owner = this.player(u.owner)!;
        return {
          id: u.id,
          x: u.x,
          y: u.y,
          hp: u.hp,
          mhp: u.mhp,
          mana: u.mana,
          mmana: u.mmana,
          owner: u.owner,
          team: u.team,
          kind: u.kind,
          sprite: unitSprite(owner.race, owner.tier, u.hero),
          dead: u.dead,
        };
      }),
      buildings: this.buildings.map((b) => ({
        id: b.id,
        x: b.x,
        y: b.y,
        hp: b.hp,
        mhp: b.mhp,
        team: b.team,
        slot: b.slot,
        kind: b.kind,
        sprite: b.sprite,
        alive: b.alive,
      })),
      fx: this.fx,
      winner: this.winner,
      message: this.phase === "pick" ? `Choose a hero · ${Math.ceil(this.pickLeft)}s` : this.message,
    };
  }
}
