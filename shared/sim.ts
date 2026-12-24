import {
  FOOTMAN_BOUNTY,
  HERO_BOUNTY,
  HERO_COST,
  HEROES,
  ITEMS,
  RACES,
  SPAWN_EVERY,
  SPELL_CD,
  SPELL_COST,
  START_GOLD,
  TICK_HZ,
  TIER_COST,
  TIER_DELAY,
  WORLD,
  armorFactor,
  attackVsArmor,
  spellRange,
  unitSprite,
  unitStats,
  type AttackType,
  type HeroId,
  type ItemId,
  type RaceId,
} from "./data";
import { buildMap, isBlockedWorld, type GameMap } from "./map";
import type { ClientMsg, SnapFx, SnapShot, Snapshot } from "./protocol";

const DT = 1 / TICK_HZ;
const ACQUIRE_EVERY = 0.5;

type Order = "idle" | "move" | "steer" | "attack" | "attackHall" | "attackMove" | "hold" | "follow";
type Who = "hero" | "army";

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
  order: Order;
  tx: number;
  ty: number;
  target: number;
  hall: string;
  follow: number;
  sx: number;
  sy: number;
  cd: number;
  windup: number;
  swingTarget: number;
  swingHall: string;
  scan: number;
  root: number;
  haste: number;
  shield: number;
  venom: number;
  fort: number;
  dead: boolean;
  hero: HeroId | null;
  castSlot: 0 | 1 | 2 | -1;
  castId: number;
  castX: number;
  castY: number;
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

interface Shot {
  x: number;
  y: number;
  target: number;
  hall: string;
  damage: number;
  attack: AttackType;
  from: number;
  speed: number;
}

interface Weapon {
  damage: number;
  range: number;
  speed: number;
  cooldown: number;
  armor: number;
  acquire: number;
  attack: AttackType;
}

function clampPoint(n: number): number {
  if (!Number.isFinite(n)) return WORLD / 2;
  return Math.max(24, Math.min(WORLD - 24, n));
}

export class Match {
  map: GameMap;
  players: PlayerState[] = [];
  units: Ent[] = [];
  buildings: Bld[] = [];
  shots: Shot[] = [];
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
        spawnCd: 2.8 + r.slot * 0.2,
        respawn: 0,
        scroll: 0,
        connected: true,
      });
      this.cds.set(r.slot, [0, 0, 0]);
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
    if (msg.t === "move") this.issue(p, "hero", "move", msg.x, msg.y);
    else if (msg.t === "steer") this.steer(p, msg.x, msg.y);
    else if (msg.t === "attack") this.issue(p, "hero", "attack", 0, 0, msg.id);
    else if (msg.t === "attackHall") this.issue(p, "hero", "attackHall", 0, 0, 0, msg.id);
    else if (msg.t === "smart") this.smart(p, msg.who, msg.x, msg.y, msg.id ?? 0, msg.hall ?? "");
    else if (msg.t === "order") this.order(p, msg);
    else if (msg.t === "rally") {
      p.rallyX = clampPoint(msg.x);
      p.rallyY = clampPoint(msg.y);
      this.issue(p, "army", "attackMove", p.rallyX, p.rallyY);
    } else if (msg.t === "cast") {
      const hero = this.heroOf(slot);
      if (hero) this.beginCast(p, hero, msg.slot, msg.x, msg.y, msg.id ?? 0);
    } else if (msg.t === "buy") this.buy(p, this.heroOf(slot), msg.item);
    else if (msg.t === "upgrade") this.upgrade(p, msg.what, msg.race);
  }

  private order(p: PlayerState, msg: Extract<ClientMsg, { t: "order" }>): void {
    if (msg.kind === "stop" || msg.kind === "hold") {
      for (const u of this.commanded(p.slot, msg.who)) this.setOrder(u, msg.kind === "hold" ? "hold" : "idle");
      return;
    }
    if (msg.kind === "attackMove") {
      if (msg.id) this.issue(p, msg.who, "attack", 0, 0, msg.id);
      else if (msg.hall) this.issue(p, msg.who, "attackHall", 0, 0, 0, msg.hall);
      else this.issue(p, msg.who, "attackMove", msg.x ?? 0, msg.y ?? 0);
      return;
    }
    this.issue(p, msg.who, "move", msg.x ?? 0, msg.y ?? 0);
  }

  private smart(p: PlayerState, who: Who, x: number, y: number, id: number, hallId: string): void {
    const foe = id ? this.units.find((u) => u.id === id && !u.dead && u.team !== p.team) : undefined;
    if (foe) {
      this.issue(p, who, "attack", 0, 0, foe.id);
      return;
    }
    const hall = hallId ? this.buildings.find((b) => b.id === hallId && b.kind === "barracks" && b.alive && b.team !== p.team) : undefined;
    if (hall) {
      this.issue(p, who, "attackHall", 0, 0, 0, hall.id);
      return;
    }
    const ally = id ? this.units.find((u) => u.id === id && !u.dead && u.team === p.team) : undefined;
    if (ally) {
      for (const u of this.commanded(p.slot, who)) {
        if (u.id === ally.id) continue;
        this.setOrder(u, "follow", 0, 0, 0, "", ally.id);
      }
      return;
    }
    this.issue(p, who, "move", x, y);
  }

  private issue(p: PlayerState, who: Who, order: Order, x: number, y: number, id = 0, hall = ""): void {
    if (order === "attack") {
      const foe = this.units.find((u) => u.id === id && !u.dead && u.team !== p.team);
      if (!foe) return;
      for (const u of this.commanded(p.slot, who)) this.setOrder(u, "attack", 0, 0, foe.id);
      return;
    }
    if (order === "attackHall") {
      const b = this.buildings.find((item) => item.id === hall && item.kind === "barracks" && item.alive && item.team !== p.team);
      if (!b) return;
      for (const u of this.commanded(p.slot, who)) this.setOrder(u, "attackHall", b.x, b.y, 0, b.id);
      return;
    }
    const px = clampPoint(x);
    const py = clampPoint(y);
    for (const u of this.commanded(p.slot, who)) this.setOrder(u, order, px, py);
  }

  private commanded(slot: number, who: Who): Ent[] {
    return this.units.filter((u) => u.owner === slot && !u.dead && (who === "army" ? u.kind === "unit" : u.kind === "hero"));
  }

  private setOrder(u: Ent, order: Order, x = u.x, y = u.y, target = 0, hall = "", follow = 0): void {
    u.order = order;
    u.tx = x;
    u.ty = y;
    u.target = target;
    u.hall = hall;
    u.follow = follow;
    u.sx = 0;
    u.sy = 0;
    u.windup = 0;
    u.swingTarget = 0;
    u.swingHall = "";
    u.castSlot = -1;
    u.scan = 0;
  }

  private steer(p: PlayerState, x: number, y: number): void {
    const hero = this.heroOf(p.slot);
    if (!hero) return;
    const dx = Number.isFinite(x) ? x : 0;
    const dy = Number.isFinite(y) ? y : 0;
    const mag = Math.hypot(dx, dy);
    if (mag < 0.18) {
      if (hero.order === "steer") this.setOrder(hero, "idle");
      return;
    }
    const scale = mag > 1 ? 1 / mag : 1;
    if (hero.order !== "steer") this.setOrder(hero, "steer");
    hero.sx = dx * scale;
    hero.sy = dy * scale;
    hero.windup = 0;
    hero.swingTarget = 0;
    hero.swingHall = "";
  }

  private heroOf(slot: number): Ent | undefined {
    return this.units.find((u) => u.owner === slot && u.kind === "hero" && !u.dead);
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
    this.units.push(this.makeEnt({
      owner: p.slot,
      team: p.team,
      kind: "hero",
      x: b.x + 36,
      y: b.y + 28,
      hp: def.hp + bonusHp + levelHp,
      mana: def.mana + (p.level - 1) * 12,
      hero: p.hero,
      order: "idle",
    }));
  }

  private makeEnt( partial: {
    owner: number;
    team: number;
    kind: "unit" | "hero";
    x: number;
    y: number;
    hp: number;
    mana: number;
    hero: HeroId | null;
    order: Order;
    tx?: number;
    ty?: number;
  }): Ent {
    return {
      id: this.nextId++,
      owner: partial.owner,
      team: partial.team,
      kind: partial.kind,
      x: partial.x,
      y: partial.y,
      hp: partial.hp,
      mhp: partial.hp,
      mana: partial.mana,
      mmana: partial.mana,
      order: partial.order,
      tx: partial.tx ?? partial.x,
      ty: partial.ty ?? partial.y,
      target: 0,
      hall: "",
      follow: 0,
      sx: 0,
      sy: 0,
      cd: 0.15,
      windup: 0,
      swingTarget: 0,
      swingHall: "",
      scan: (this.nextId % 10) * 0.05,
      root: 0,
      haste: 0,
      shield: 0,
      venom: 0,
      fort: 0,
      dead: false,
      hero: partial.hero,
      castSlot: -1,
      castId: 0,
      castX: 0,
      castY: 0,
    };
  }

  buy(p: PlayerState, hero: Ent | undefined, item: ItemId): void {
    const def = ITEMS[item];
    if (!def || p.gold < def.cost || !hero) return;
    const near = this.buildings.some((b) => {
      const ok = def.shop === "center" ? b.kind === "vault" || b.kind === "shop" : b.kind === "home" && b.team === p.team;
      return ok && Math.hypot(hero.x - b.x, hero.y - b.y) < 150;
    });
    if (!near) return;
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

  private beginCast(p: PlayerState, hero: Ent, slot: 0 | 1 | 2, x: number, y: number, targetId: number): void {
    if (!p.hero) return;
    const aim = HEROES[p.hero].aim[slot];
    hero.castSlot = slot;
    hero.castId = targetId;
    hero.castX = clampPoint(x);
    hero.castY = clampPoint(y);
    hero.windup = 0;
    if (aim === "none") this.tryCast(p, hero);
  }

  private tryCast(p: PlayerState, hero: Ent): void {
    if (hero.castSlot < 0 || !p.hero) return;
    const slot = hero.castSlot;
    if (slot !== 0 && slot !== 1 && slot !== 2) return;
    const aim = HEROES[p.hero].aim[slot];
    const range = spellRange(p.hero, slot);
    if (aim === "enemy") {
      const foe = this.units.find((u) => u.id === hero.castId && !u.dead && u.team !== p.team) ?? this.nearestEnemy(hero, range);
      if (!foe) {
        hero.castSlot = -1;
        return;
      }
      hero.castId = foe.id;
      if (Math.hypot(foe.x - hero.x, foe.y - hero.y) > range) {
        hero.tx = foe.x;
        hero.ty = foe.y;
        return;
      }
    } else if (aim === "ally") {
      const ally = this.units.find((u) => u.id === hero.castId && !u.dead && u.team === p.team)
        ?? this.units.filter((u) => !u.dead && u.team === p.team).sort((a, b) => Math.hypot(a.x - hero.x, a.y - hero.y) - Math.hypot(b.x - hero.x, b.y - hero.y))[0];
      if (!ally) {
        hero.castSlot = -1;
        return;
      }
      hero.castId = ally.id;
      if (ally.id !== hero.id && Math.hypot(ally.x - hero.x, ally.y - hero.y) > 220) {
        hero.tx = ally.x;
        hero.ty = ally.y;
        return;
      }
    }
    if (slot === 0 || slot === 1 || slot === 2) this.finishCast(p, hero, slot);
  }

  private finishCast(p: PlayerState, hero: Ent, slot: 0 | 1 | 2): void {
    const cds = this.cds.get(p.slot)!;
    if (cds[slot] > 0 || hero.mana < SPELL_COST[slot]) {
      hero.castSlot = -1;
      return;
    }
    hero.mana -= SPELL_COST[slot];
    cds[slot] = SPELL_CD[slot];
    const foe = this.units.find((u) => u.id === hero.castId && !u.dead && u.team !== p.team);
    const ally = this.units.find((u) => u.id === hero.castId && !u.dead && u.team === p.team);
    hero.castSlot = -1;
    if (p.hero === "ember") {
      if (slot === 0 && foe) {
        this.hurt(foe, 70 + p.level * 8, p.slot, "spell");
        this.fx.push({ x: foe.x, y: foe.y, kind: "bolt", life: 0.35 });
      } else if (slot === 1) {
        for (const u of this.units) {
          if (!u.dead && u.team !== p.team && Math.hypot(u.x - hero.x, u.y - hero.y) < 130) this.hurt(u, 55 + p.level * 6, p.slot, "spell");
        }
        this.fx.push({ x: hero.x, y: hero.y, kind: "nova", life: 0.45 });
      } else if (slot === 2) hero.shield = 4;
    } else if (p.hero === "shade") {
      if (slot === 0 && foe) {
        hero.x = foe.x - 18;
        hero.y = foe.y;
        this.hurt(foe, 60 + p.level * 7, p.slot, "spell");
        this.setOrder(hero, "attack", 0, 0, foe.id);
      } else if (slot === 1) hero.venom = 6;
      else if (slot === 2) hero.haste = 4;
    } else if (p.hero === "grove") {
      if (slot === 0 && ally) {
        ally.hp = Math.min(ally.mhp, ally.hp + 90 + p.level * 8);
        this.fx.push({ x: ally.x, y: ally.y, kind: "heal", life: 0.4 });
      } else if (slot === 1 && foe) foe.root = 2.2;
      else if (slot === 2) {
        for (const u of this.units) {
          if (!u.dead && u.team === p.team && Math.hypot(u.x - hero.x, u.y - hero.y) < 150) u.hp = Math.min(u.mhp, u.hp + 40);
        }
        this.fx.push({ x: hero.x, y: hero.y, kind: "heal", life: 0.45 });
      }
    } else if (p.hero === "iron") {
      if (slot === 0) {
        for (const u of this.units) {
          if (!u.dead && u.team !== p.team && Math.hypot(u.x - hero.x, u.y - hero.y) < 110) this.hurt(u, 48 + p.level * 5, p.slot, "spell");
        }
        this.fx.push({ x: hero.x, y: hero.y, kind: "nova", life: 0.4 });
      } else if (slot === 1) {
        for (const u of this.units) {
          if (!u.dead && u.team !== p.team && Math.hypot(u.x - hero.x, u.y - hero.y) < 160) this.setOrder(u, "attack", 0, 0, hero.id);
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

  weapon(u: Ent): Weapon {
    const p = this.player(u.owner)!;
    if (u.kind === "hero" && u.hero) {
      const def = HEROES[u.hero];
      return {
        damage: def.damage + (p.items.includes("claws") ? 10 : 0) + (p.level - 1) * 3,
        range: def.range,
        speed: def.speed,
        cooldown: def.cooldown,
        armor: def.armor + Math.floor((p.level - 1) / 3) + (u.fort > 0 ? 6 : 0),
        acquire: def.acquire,
        attack: def.attack,
      };
    }
    const st = unitStats(p.race, p.tier);
    return {
      damage: st.damage + p.attack * 3,
      range: st.range,
      speed: st.speed,
      cooldown: st.cooldown,
      armor: st.armor + p.armor * 2,
      acquire: st.acquire,
      attack: st.attack,
    };
  }

  hurt(target: Ent, amount: number, fromSlot: number, attack: AttackType): void {
    if (target.dead) return;
    const armor = this.weapon(target).armor;
    let dmg = Math.max(1, amount * armorFactor(armor));
    if (target.shield > 0 && attack !== "spell") dmg *= 0.55;
    else if (target.shield > 0) dmg *= 0.7;
    target.hp -= dmg;
    this.fx.push({ x: target.x, y: target.y - 10, kind: "hit", life: 0.22 });
    if (target.hp <= 0) this.kill(target, fromSlot);
    else this.retaliate(target, fromSlot);
  }

  private retaliate(target: Ent, fromSlot: number): void {
    if (target.order === "move" || target.order === "hold") return;
    if (target.order === "attack" || target.order === "attackHall") return;
    const attacker = this.units.find((u) => u.owner === fromSlot && !u.dead && u.team !== target.team);
    if (!attacker) return;
    if (target.order === "idle" || target.order === "follow" || (target.order === "attackMove" && target.target === 0)) {
      target.target = attacker.id;
      target.hall = "";
    }
  }

  hurtHall(hall: Bld, amount: number, attack: AttackType, fromSlot: number): void {
    if (!hall.alive) return;
    const dmg = Math.max(1, amount * attackVsArmor(attack, true) * armorFactor(5));
    hall.hp -= dmg;
    this.fx.push({ x: hall.x, y: hall.y - 20, kind: "hit", life: 0.22 });
    if (hall.hp <= 0) this.raze(hall, fromSlot);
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
      const hero = this.heroOf(killer.slot);
      if (hero) this.grantXp(killer, hero, target.kind === "hero" ? 80 : 12);
    }
    if (target.kind === "hero" && victim) victim.respawn = 12 + victim.level * 2;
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
        if (!p.hero && (p.bot || this.pickLeft <= 0)) {
          const ids: HeroId[] = ["ember", "shade", "grove", "iron"];
          this.pickHero(p, ids[p.slot % 4]);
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
        p.spawnCd = Math.max(4.6, SPAWN_EVERY - p.tier * 0.3);
        this.spawnUnit(p, hall);
      }
      if (p.respawn > 0) {
        p.respawn -= DT;
        if (p.respawn <= 0 && hall?.alive) this.spawnHero(p);
      }
      const hero = this.heroOf(p.slot);
      if (hero) {
        const atVault = this.buildings.some((b) => b.kind === "vault" && Math.hypot(hero.x - b.x, hero.y - b.y) < 120);
        hero.mana = Math.min(hero.mmana, hero.mana + (atVault ? 18 : 4) * DT);
        hero.hp = Math.min(hero.mhp, hero.hp + 2 * DT);
      }
      if (p.bot) this.think(p);
    }

    for (const cds of this.cds.values()) {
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
      u.scan = Math.max(0, u.scan - DT);
      this.act(u);
    }

    this.stepShots();
    this.units = this.units.filter((u) => !u.dead);
    for (const f of this.fx) f.life -= DT;
    this.fx = this.fx.filter((f) => f.life > 0);
    this.checkWin();
  }

  spawnUnit(p: PlayerState, hall: Bld): void {
    const living = this.units.filter((u) => u.owner === p.slot && u.kind === "unit" && !u.dead).length;
    if (living >= 14) return;
    const st = unitStats(p.race, p.tier);
    const spot = this.spawnSpot(hall, living);
    const unit = this.makeEnt({
      owner: p.slot,
      team: p.team,
      kind: "unit",
      x: spot.x,
      y: spot.y,
      hp: st.hp,
      mana: 0,
      hero: null,
      order: "hold",
      tx: spot.x,
      ty: spot.y,
    });
    this.units.push(unit);
  }

  private spawnSpot(hall: Bld, index: number): { x: number; y: number } {
    const inwardX = hall.x < WORLD / 2 ? 1 : -1;
    const inwardY = hall.y < WORLD / 2 ? 1 : -1;
    for (let n = 0; n < 16; n++) {
      const slot = index + n;
      const col = slot % 4;
      const row = Math.floor(slot / 4);
      const x = clampPoint(hall.x + inwardX * (28 + col * 24));
      const y = clampPoint(hall.y + inwardY * (58 + row * 24));
      if (!isBlockedWorld(this.map, x, y) && !this.units.some((u) => !u.dead && Math.hypot(u.x - x, u.y - y) < 20)) {
        return { x, y };
      }
    }
    return { x: clampPoint(hall.x + inwardX * 36), y: clampPoint(hall.y + inwardY * 72) };
  }

  private act(u: Ent): void {
    const p = this.player(u.owner)!;
    const gun = this.weapon(u);
    if (u.kind === "hero" && u.order === "steer") {
      u.windup = 0;
      u.swingTarget = 0;
      u.swingHall = "";
      u.target = 0;
      u.hall = "";
      if (u.root > 0) return;
      this.walkDir(u, u.sx, u.sy, gun);
      return;
    }

    if (u.kind === "hero" && u.castSlot >= 0) {
      this.tryCast(p, u);
      if (u.castSlot >= 0) {
        this.walk(u, u.tx, u.ty, gun);
        return;
      }
    }

    if (u.windup > 0) {
      u.windup -= DT;
      const still = this.swingStillValid(u, gun);
      if (!still) {
        u.windup = 0;
        u.swingTarget = 0;
        u.swingHall = "";
      } else if (u.windup <= 0) {
        this.release(u, gun);
        return;
      } else return;
    }

    this.refreshTarget(u, gun);
    const foe = u.target ? this.units.find((o) => o.id === u.target && !o.dead && o.team !== u.team) : undefined;
    const hall = u.hall ? this.buildings.find((b) => b.id === u.hall && b.alive && b.team !== u.team) : undefined;
    if (u.target && !foe) u.target = 0;
    if (u.hall && !hall) {
      u.hall = "";
      if (u.order === "attackHall") u.order = "idle";
    }

    if (foe && this.inRange(u, foe.x, foe.y, gun.range)) {
      this.startSwing(u, gun, foe.id, "");
      return;
    }
    if (hall && this.inRange(u, hall.x, hall.y, gun.range + 36)) {
      this.startSwing(u, gun, 0, hall.id);
      return;
    }

    if (u.order === "hold") return;
    if (u.root > 0) return;

    if (foe) {
      this.walk(u, foe.x, foe.y, gun);
      return;
    }
    if (hall) {
      this.walk(u, hall.x, hall.y + 28, gun);
      return;
    }
    if (u.order === "follow") {
      const ally = this.units.find((o) => o.id === u.follow && !o.dead);
      if (!ally) {
        u.order = "idle";
        return;
      }
      if (Math.hypot(ally.x - u.x, ally.y - u.y) > 42) this.walk(u, ally.x, ally.y, gun);
      return;
    }
    if (u.order === "move" || u.order === "attackMove") {
      if (Math.hypot(u.tx - u.x, u.ty - u.y) < 10) {
        u.order = "idle";
        return;
      }
      this.walk(u, u.tx, u.ty, gun);
    }
  }

  private refreshTarget(u: Ent, gun: Weapon): void {
    if (u.order === "move") {
      u.target = 0;
      u.hall = "";
      return;
    }
    if (u.order === "attack") {
      const foe = this.units.find((o) => o.id === u.target && !o.dead && o.team !== u.team);
      if (!foe) {
        u.target = 0;
        u.order = "idle";
      }
      return;
    }
    if (u.order === "attackHall") return;
    if (u.target) {
      const foe = this.units.find((o) => o.id === u.target && !o.dead);
      if (foe && u.order !== "hold") return;
      if (foe && u.order === "hold" && this.inRange(u, foe.x, foe.y, gun.range + 8)) return;
      u.target = 0;
    }
    if (u.scan > 0) return;
    u.scan = ACQUIRE_EVERY;
    const reach = u.order === "hold" ? gun.range : gun.acquire;
    const foe = this.nearestEnemy(u, reach);
    if (foe) {
      u.target = foe.id;
      u.hall = "";
      return;
    }
    if (u.order === "attackMove" || u.order === "idle") {
      const hall = this.buildings.find((b) => b.kind === "barracks" && b.alive && b.team !== u.team && Math.hypot(b.x - u.x, b.y - u.y) < reach + 20);
      if (hall) u.hall = hall.id;
    }
    if (u.order === "follow") {
      const ally = this.units.find((o) => o.id === u.follow && !o.dead);
      if (ally?.target) {
        const shared = this.units.find((o) => o.id === ally.target && !o.dead && o.team !== u.team);
        if (shared && Math.hypot(shared.x - u.x, shared.y - u.y) <= gun.acquire) u.target = shared.id;
      }
    }
  }

  private inRange(u: Ent, x: number, y: number, range: number): boolean {
    return Math.hypot(x - u.x, y - u.y) <= range + 6;
  }

  private swingStillValid(u: Ent, gun: Weapon): boolean {
    if (u.swingTarget) {
      const foe = this.units.find((o) => o.id === u.swingTarget && !o.dead);
      return !!foe && this.inRange(u, foe.x, foe.y, gun.range + 10);
    }
    if (u.swingHall) {
      const hall = this.buildings.find((b) => b.id === u.swingHall && b.alive);
      return !!hall && this.inRange(u, hall.x, hall.y, gun.range + 46);
    }
    return false;
  }

  private startSwing(u: Ent, gun: Weapon, target: number, hall: string): void {
    if (u.cd > 0 || u.windup > 0) return;
    u.windup = gun.range > 40 ? 0.16 : 0.28;
    u.swingTarget = target;
    u.swingHall = hall;
    u.cd = gun.cooldown;
  }

  private release(u: Ent, gun: Weapon): void {
    const roll = gun.damage + (Math.floor(Math.random() * 5) - 2) + (u.venom > 0 ? 12 : 0);
    if (gun.range > 40) {
      this.shots.push({
        x: u.x,
        y: u.y - 16,
        target: u.swingTarget,
        hall: u.swingHall,
        damage: roll,
        attack: gun.attack,
        from: u.owner,
        speed: 460,
      });
    } else if (u.swingTarget) {
      const foe = this.units.find((o) => o.id === u.swingTarget && !o.dead);
      if (foe) this.hurt(foe, roll, u.owner, gun.attack);
    } else if (u.swingHall) {
      const hall = this.buildings.find((b) => b.id === u.swingHall && b.alive);
      if (hall) this.hurtHall(hall, roll, gun.attack, u.owner);
    }
    u.swingTarget = 0;
    u.swingHall = "";
  }

  private stepShots(): void {
    const kept: Shot[] = [];
    for (const shot of this.shots) {
      const foe = shot.target ? this.units.find((u) => u.id === shot.target && !u.dead) : undefined;
      const hall = shot.hall ? this.buildings.find((b) => b.id === shot.hall && b.alive) : undefined;
      const tx = foe?.x ?? hall?.x;
      const ty = foe ? foe.y - 12 : hall?.y;
      if (tx === undefined || ty === undefined) continue;
      const dx = tx - shot.x;
      const dy = ty - shot.y;
      const dist = Math.hypot(dx, dy) || 1;
      const step = shot.speed * DT;
      if (dist <= step + 8) {
        if (foe) this.hurt(foe, shot.damage, shot.from, shot.attack);
        else if (hall) this.hurtHall(hall, shot.damage, shot.attack, shot.from);
        continue;
      }
      shot.x += (dx / dist) * step;
      shot.y += (dy / dist) * step;
      kept.push(shot);
    }
    this.shots = kept;
  }

  private walkDir(u: Ent, dx: number, dy: number, gun: Weapon): void {
    const mag = Math.hypot(dx, dy);
    if (mag < 0.18) return;
    const p = this.player(u.owner)!;
    const speed = gun.speed + (u.haste > 0 ? 50 : 0) + (p.items.includes("boots") ? 18 : 0);
    const step = speed * DT * Math.min(1, mag);
    const len = mag || 1;
    const radius = 15;
    const angles = [0, 0.55, -0.55, 1.05, -1.05, 1.6, -1.6];
    for (const a of angles) {
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const nx = u.x + ((dx / len) * ca - (dy / len) * sa) * step;
      const ny = u.y + ((dx / len) * sa + (dy / len) * ca) * step;
      if (isBlockedWorld(this.map, nx, ny) || this.overlaps(u, nx, ny, radius)) continue;
      u.x = nx;
      u.y = ny;
      return;
    }
  }

  private walk(u: Ent, gx: number, gy: number, gun: Weapon): void {
    const p = this.player(u.owner)!;
    let speed = gun.speed + (u.haste > 0 ? 50 : 0) + (u.kind === "hero" && p.items.includes("boots") ? 18 : 0) + (u.kind === "unit" && p.scroll > 0 ? 28 : 0);
    const dx = gx - u.x;
    const dy = gy - u.y;
    const len = Math.hypot(dx, dy) || 1;
    const step = speed * DT;
    const radius = u.kind === "hero" ? 15 : 11;
    const angles = [0, 0.55, -0.55, 1.05, -1.05, 1.6, -1.6, 2.2, -2.2];
    let moved = false;
    for (const a of angles) {
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const nx = u.x + ((dx / len) * ca - (dy / len) * sa) * step;
      const ny = u.y + ((dx / len) * sa + (dy / len) * ca) * step;
      if (isBlockedWorld(this.map, nx, ny) || this.overlaps(u, nx, ny, radius)) continue;
      u.x = nx;
      u.y = ny;
      moved = true;
      break;
    }
    if (!moved) {
      const side = (u.id % 2 === 0 ? 1 : -1) * step;
      const nx = u.x + (-dy / len) * side;
      const ny = u.y + (dx / len) * side;
      if (!isBlockedWorld(this.map, nx, ny) && !this.overlaps(u, nx, ny, radius)) {
        u.x = nx;
        u.y = ny;
      }
    }
  }

  private overlaps(u: Ent, x: number, y: number, radius: number): boolean {
    for (const o of this.units) {
      if (o.id === u.id || o.dead) continue;
      if (u.team === o.team && (u.kind === "hero" || o.kind === "hero")) continue;
      const need = radius + (o.kind === "hero" ? 15 : 11) - 2;
      if (Math.hypot(o.x - x, o.y - y) < need) return true;
    }
    return false;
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
    const hero = this.heroOf(p.slot);
    if (!p.race && this.time > 8) this.upgrade(p, "race", (["warden", "swarm", "ranger", "bulwark"] as RaceId[])[p.team]);
    if (p.gold > 1400 && p.tier < 3) this.upgrade(p, "tier");
    if (p.gold > 500) this.upgrade(p, p.attack <= p.armor ? "attack" : "armor");
    if (!hero) return;
    const enemy = this.nearestEnemy(hero, 280);
    if (enemy) {
      if (hero.order !== "attack" || hero.target !== enemy.id) this.setOrder(hero, "attack", 0, 0, enemy.id);
      if (Math.hypot(enemy.x - hero.x, enemy.y - hero.y) < 200 && hero.castSlot < 0 && (this.cds.get(p.slot)?.[1] ?? 0) <= 0) {
        const aim = p.hero ? HEROES[p.hero].aim[1] : "none";
        this.beginCast(p, hero, 1, enemy.x, enemy.y, aim === "enemy" ? enemy.id : 0);
      }
    } else if (hero.order === "idle" || hero.order === "attack") {
      this.setOrder(hero, "attackMove", WORLD / 2 + (p.team - 1.5) * 40, WORLD / 2);
    }
    const foeHall = this.buildings.find((b) => b.kind === "barracks" && b.alive && b.team !== p.team);
    if (foeHall && this.time > 70) {
      p.rallyX = foeHall.x;
      p.rallyY = foeHall.y;
    }
    const waiting = this.commanded(p.slot, "army").some((u) => u.order === "hold");
    if (waiting && this.time > 16) {
      const dest = foeHall && this.time > 70 ? foeHall : { x: WORLD / 2, y: WORLD / 2 };
      this.issue(p, "army", "attackMove", dest.x, dest.y);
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
    const hero = this.heroOf(p.slot);
    const shots: SnapShot[] = this.shots.map((s) => ({ x: s.x, y: s.y }));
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
      focus: hero?.target || hero?.swingTarget || 0,
      focusHall: hero?.hall || hero?.swingHall || "",
      order: hero?.order ?? "",
      markX: hero && (hero.order === "move" || hero.order === "attackMove") ? hero.tx : 0,
      markY: hero && (hero.order === "move" || hero.order === "attackMove") ? hero.ty : 0,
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
      shots,
      fx: this.fx,
      winner: this.winner,
      message: this.phase === "pick" ? `Choose a hero · ${Math.ceil(this.pickLeft)}s` : this.message,
    };
  }
}
