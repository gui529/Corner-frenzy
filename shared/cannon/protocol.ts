import type { CannonMode } from "./data";

export type CannonClientMsg =
  | { t: "create"; name: string; mode: CannonMode }
  | { t: "join"; name: string; code: string }
  | { t: "practice"; name: string; mode: CannonMode }
  | { t: "slot"; slot: number }
  | { t: "ready"; ready: boolean }
  | { t: "start" }
  | { t: "aim"; yaw: number; pitch: number; power: number }
  | { t: "fire" }
  | { t: "leave" };

export interface CannonLobbySlot {
  slot: number;
  side: number;
  name: string;
  ready: boolean;
  you: boolean;
  bot: boolean;
}

export interface CannonGunSnap {
  slot: number;
  side: number;
  name: string;
  yaw: number;
  pitch: number;
  power: number;
  reload: number;
  bot: boolean;
}

export interface CannonSideSnap {
  side: number;
  name: string;
  hp: number;
  mhp: number;
  alive: boolean;
}

export interface CannonBallSnap {
  id: number;
  x: number;
  y: number;
  z: number;
  owner: number;
  side: number;
}

export interface CannonFxSnap {
  x: number;
  y: number;
  z: number;
  kind: "hit" | "splash";
  life: number;
}

export type CannonServerMsg =
  | { t: "welcome"; id: string; code: string; practice: boolean; slot: number; mode: CannonMode }
  | {
      t: "lobby";
      code: string;
      host: boolean;
      mode: CannonMode;
      slots: CannonLobbySlot[];
      canStart: boolean;
    }
  | { t: "error"; message: string }
  | {
      t: "snap";
      time: number;
      phase: "play" | "over";
      you: number;
      practice: boolean;
      code: string;
      mode: CannonMode;
      sides: CannonSideSnap[];
      guns: CannonGunSnap[];
      balls: CannonBallSnap[];
      fx: CannonFxSnap[];
      winner: number | null;
    };
