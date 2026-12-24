export const TICK_HZ = 30;
export const SNAP_HZ = 15;

export const GRAVITY = 14;
export const WATER_Y = 0.18;

export const SHIP_HP = 100;
export const HIT_DAMAGE = 20;
export const HIT_RADIUS = 3.35;
export const HIT_Y_MIN = 0.25;
export const HIT_Y_MAX = 5.4;

export const SIDE_RADIUS = 22;
export const MUZZLE_Y = 2.55;
export const MUZZLE_FORWARD = 4.8;
export const GUN_SPREAD = 1.45;

export const YAW_MIN = -1.72;
export const YAW_MAX = 1.72;
export const PITCH_MIN = 0.16;
export const PITCH_MAX = 0.92;
export const POWER_MIN = 16;
export const POWER_MAX = 36;

export const RELOAD_SEC = 2.15;
export const BALL_RADIUS = 0.38;
export const MATCH_TIME_LIMIT = 210;

export const SIDE_NAMES = ["South", "East", "North", "West"] as const;
export const SIDE_COLORS = ["#3ecf8e", "#4eb4ef", "#e4c36a", "#ef6b5a"] as const;

export type CannonMode = "solo" | "duo";

export const DEFAULT_AIM = { yaw: 0, pitch: 0.5, power: 27 };

export function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

export function seatsPerSide(mode: CannonMode): number {
  return mode === "duo" ? 2 : 1;
}

export function seatCount(mode: CannonMode): number {
  return 4 * seatsPerSide(mode);
}

export function sideOf(slot: number, mode: CannonMode): number {
  return Math.floor(slot / seatsPerSide(mode));
}

export function gunOf(slot: number, mode: CannonMode): number {
  return slot % seatsPerSide(mode);
}

export function wrapAngle(a: number): number {
  let out = a;
  while (out > Math.PI) out -= Math.PI * 2;
  while (out < -Math.PI) out += Math.PI * 2;
  return out;
}

export function sideAnchor(side: number): { x: number; z: number; facing: number } {
  if (side === 0) return { x: 0, z: -SIDE_RADIUS, facing: 0 };
  if (side === 1) return { x: SIDE_RADIUS, z: 0, facing: -Math.PI / 2 };
  if (side === 2) return { x: 0, z: SIDE_RADIUS, facing: Math.PI };
  return { x: -SIDE_RADIUS, z: 0, facing: Math.PI / 2 };
}

export function gunAnchor(slot: number, mode: CannonMode): { x: number; z: number; facing: number; side: number } {
  const side = sideOf(slot, mode);
  const gun = gunOf(slot, mode);
  const anchor = sideAnchor(side);
  const seats = seatsPerSide(mode);
  const spread = seats === 1 ? 0 : gun === 0 ? -GUN_SPREAD : GUN_SPREAD;
  const rightX = Math.cos(anchor.facing);
  const rightZ = -Math.sin(anchor.facing);
  return {
    x: anchor.x + rightX * spread,
    z: anchor.z + rightZ * spread,
    facing: anchor.facing,
    side,
  };
}

export function muzzle(
  slot: number,
  mode: CannonMode,
  yaw: number,
  pitch: number,
): { x: number; y: number; z: number } {
  const gun = gunAnchor(slot, mode);
  const worldYaw = gun.facing + yaw;
  const cy = Math.cos(pitch);
  return {
    x: gun.x + Math.sin(worldYaw) * MUZZLE_FORWARD * cy,
    y: MUZZLE_Y + Math.sin(pitch) * 0.85,
    z: gun.z + Math.cos(worldYaw) * MUZZLE_FORWARD * cy,
  };
}

export function launchVelocity(
  slot: number,
  mode: CannonMode,
  yaw: number,
  pitch: number,
  power: number,
): { vx: number; vy: number; vz: number } {
  const worldYaw = gunAnchor(slot, mode).facing + yaw;
  const cy = Math.cos(pitch);
  return {
    vx: Math.sin(worldYaw) * power * cy,
    vy: Math.sin(pitch) * power,
    vz: Math.cos(worldYaw) * power * cy,
  };
}

export function aimToward(
  slot: number,
  mode: CannonMode,
  targetX: number,
  targetZ: number,
): { yaw: number; dist: number } {
  const gun = gunAnchor(slot, mode);
  const dx = targetX - gun.x;
  const dz = targetZ - gun.z;
  const world = Math.atan2(dx, dz);
  return { yaw: wrapAngle(world - gun.facing), dist: Math.hypot(dx, dz) };
}
