import type { HeroId, ItemId, RaceId } from "./data";

export type ClientMsg =
  | { t: "create"; name: string }
  | { t: "join"; name: string; code: string }
  | { t: "practice"; name: string }
  | { t: "slot"; slot: number }
  | { t: "ready"; ready: boolean }
  | { t: "start" }
  | { t: "hero"; hero: HeroId }
  | { t: "move"; x: number; y: number }
  | { t: "steer"; x: number; y: number }
  | { t: "attack"; id: number }
  | { t: "attackHall"; id: string }
  | { t: "smart"; who: "hero" | "army"; x: number; y: number; id?: number; hall?: string }
  | { t: "order"; who: "hero" | "army"; kind: "move" | "attackMove" | "stop" | "hold"; x?: number; y?: number; id?: number; hall?: string }
  | { t: "cast"; slot: 0 | 1 | 2; x: number; y: number; id?: number }
  | { t: "rally"; x: number; y: number }
  | { t: "buy"; item: ItemId }
  | { t: "upgrade"; what: "tier" | "attack" | "armor" | "race"; race?: RaceId }
  | { t: "leave" };

export interface LobbySlot {
  slot: number;
  name: string;
  ready: boolean;
  you: boolean;
  bot: boolean;
}

export interface SnapUnit {
  id: number;
  x: number;
  y: number;
  hp: number;
  mhp: number;
  mana: number;
  mmana: number;
  owner: number;
  team: number;
  kind: "unit" | "hero";
  sprite: string;
  dead: boolean;
}

export interface SnapBuilding {
  id: string;
  x: number;
  y: number;
  hp: number;
  mhp: number;
  team: number;
  slot: number;
  kind: string;
  sprite: string;
  alive: boolean;
}

export interface SnapFx {
  x: number;
  y: number;
  kind: string;
  life: number;
}

export interface SnapShot {
  x: number;
  y: number;
}

export interface Snapshot {
  t: "snap";
  time: number;
  phase: "pick" | "play" | "over";
  you: number;
  gold: number;
  tier: number;
  race: RaceId | null;
  attack: number;
  armor: number;
  hero: HeroId | null;
  level: number;
  xp: number;
  respawn: number;
  tierWait: number;
  items: ItemId[];
  cds: [number, number, number];
  focus: number;
  focusHall: string;
  order: string;
  markX: number;
  markY: number;
  units: SnapUnit[];
  buildings: SnapBuilding[];
  shots: SnapShot[];
  fx: SnapFx[];
  winner: number | null;
  message: string;
}

export type ServerMsg =
  | { t: "welcome"; id: string; code: string; practice: boolean }
  | { t: "lobby"; code: string; host: boolean; slots: LobbySlot[]; canStart: boolean }
  | { t: "error"; message: string }
  | Snapshot;
