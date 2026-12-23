export const TICK_HZ = 20;
export const SNAP_HZ = 8;
export const TILE = 32;
export const MAP = 72;
export const WORLD = MAP * TILE;

export const START_GOLD = 2000;
export const HERO_COST = 1200;
export const FOOTMAN_BOUNTY = 38;
export const HERO_BOUNTY = 267;
export const SPAWN_EVERY = 3.4;
export const TIER_DELAY = [0, 40, 95, 160];
export const TIER_COST = [0, 1050, 1400, 2200];

export type RaceId = "warden" | "swarm" | "ranger" | "bulwark";
export type HeroId = "ember" | "shade" | "grove" | "iron";
export type ItemId = "salve" | "clarity" | "claws" | "ring" | "boots" | "scroll";

export const RACES: Record<RaceId, { name: string; blurb: string; hall: string; tiers: [string, string, string] }> = {
  warden: { name: "Wardens", blurb: "Steady melee and rifles.", hall: "hall_human", tiers: ["unit_rifle", "unit_knight", "unit_knight"] },
  swarm: { name: "Swarm", blurb: "Fast bodies, thinner armor.", hall: "hall_undead", tiers: ["unit_ghoul", "unit_ghoul", "unit_ghoul"] },
  ranger: { name: "Rangers", blurb: "Ranged shots from the tree line.", hall: "shrine_elf", tiers: ["unit_archer", "unit_dryad", "unit_dryad"] },
  bulwark: { name: "Bulwark", blurb: "Slow, heavy hitters.", hall: "hall_orc", tiers: ["unit_grunt", "unit_tauren", "unit_tauren"] },
};

export const HEROES: Record<HeroId, {
  name: string;
  role: string;
  sprite: string;
  hp: number;
  mana: number;
  speed: number;
  range: number;
  damage: number;
  abilities: [string, string, string];
  tips: [string, string, string];
}> = {
  ember: {
    name: "Ember Sage",
    role: "Area damage",
    sprite: "hero_ember",
    hp: 540,
    mana: 320,
    speed: 112,
    range: 52,
    damage: 26,
    abilities: ["Cinderbolt", "Fire Nova", "Ash Guard"],
    tips: ["Bolt a single foe.", "Burn units around you.", "Shield yourself."],
  },
  shade: {
    name: "Dusk Shade",
    role: "Hero killer",
    sprite: "hero_shade",
    hp: 500,
    mana: 220,
    speed: 132,
    range: 30,
    damage: 38,
    abilities: ["Lunge", "Venom", "Fade"],
    tips: ["Dash to a target.", "Poison the next strikes.", "Burst of speed."],
  },
  grove: {
    name: "Grove Warden",
    role: "Support",
    sprite: "hero_warden",
    hp: 580,
    mana: 300,
    speed: 116,
    range: 46,
    damage: 24,
    abilities: ["Mend", "Root", "Bloom"],
    tips: ["Heal a nearby ally.", "Hold a foe in place.", "Pulse heal your army."],
  },
  iron: {
    name: "Iron Bulwark",
    role: "Tank",
    sprite: "hero_bulwark",
    hp: 860,
    mana: 180,
    speed: 96,
    range: 30,
    damage: 34,
    abilities: ["Quake", "Challenge", "Fortify"],
    tips: ["Slam nearby enemies.", "Force foes to face you.", "Harden your armor."],
  },
};

export const ITEMS: Record<ItemId, { name: string; cost: number; shop: "center" | "home"; blurb: string }> = {
  salve: { name: "Healing Salve", cost: 90, shop: "center", blurb: "Restore 220 health." },
  clarity: { name: "Clarity Draught", cost: 70, shop: "center", blurb: "Restore 160 mana." },
  claws: { name: "Claws", cost: 320, shop: "home", blurb: "+10 hero damage." },
  ring: { name: "Life Ring", cost: 280, shop: "home", blurb: "+120 hero health." },
  boots: { name: "March Boots", cost: 220, shop: "home", blurb: "+18 hero speed." },
  scroll: { name: "Speed Scroll", cost: 120, shop: "home", blurb: "Army moves faster for 12s." },
};

export const TEAM_COLORS = ["#e23b32", "#f08a24", "#3d7dff", "#2ec4c7", "#9b5de5", "#f2d04b", "#3cb44b", "#f032e6"];
export const CORNER_NAMES = ["Northwest", "Northeast", "Southwest", "Southeast"];

export function unitSprite(race: RaceId | null, tier: number, hero: HeroId | null): string {
  if (hero) return HEROES[hero].sprite;
  if (!race || tier <= 0) return "unit_footman";
  const list = RACES[race].tiers;
  return list[Math.min(2, tier - 1)];
}

export function unitStats(race: RaceId | null, tier: number) {
  const t = Math.max(0, tier);
  if (!race || t === 0) {
    return { hp: 230, damage: 15, range: 26, speed: 72, bounty: 38, cooldown: 1.15 };
  }
  const table: Record<RaceId, { hp: number; damage: number; range: number; speed: number; bounty: number; cooldown: number }> = {
    warden: { hp: 280, damage: 18, range: 88, speed: 70, bounty: 46, cooldown: 1.2 },
    swarm: { hp: 210, damage: 16, range: 24, speed: 96, bounty: 42, cooldown: 0.9 },
    ranger: { hp: 200, damage: 17, range: 100, speed: 78, bounty: 44, cooldown: 1.05 },
    bulwark: { hp: 360, damage: 24, range: 28, speed: 60, bounty: 52, cooldown: 1.35 },
  };
  const base = table[race];
  const scale = 1 + (t - 1) * 0.38;
  return {
    hp: Math.round(base.hp * scale),
    damage: Math.round(base.damage * scale),
    range: base.range + (t - 1) * 4,
    speed: base.speed,
    bounty: Math.round(base.bounty * scale),
    cooldown: base.cooldown,
  };
}
