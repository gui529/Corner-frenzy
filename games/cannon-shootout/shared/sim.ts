import {
  BALL_RADIUS,
  DEFAULT_AIM,
  GRAVITY,
  HIT_DAMAGE,
  HIT_RADIUS,
  HIT_Y_MAX,
  HIT_Y_MIN,
  MATCH_TIME_LIMIT,
  PITCH_MAX,
  PITCH_MIN,
  POWER_MAX,
  POWER_MIN,
  RELOAD_SEC,
  SHIP_HP,
  SIDE_NAMES,
  TICK_HZ,
  WATER_Y,
  YAW_MAX,
  YAW_MIN,
  aimToward,
  clamp,
  launchVelocity,
  muzzle,
  seatCount,
  sideAnchor,
  sideOf,
  type CannonMode,
} from "./data";
import type {
  CannonBallSnap,
  CannonFxSnap,
  CannonGunSnap,
  CannonServerMsg,
  CannonSideSnap,
} from "./protocol";

interface Side {
  side: number;
  hp: number;
}

interface Gun {
  slot: number;
  side: number;
  name: string;
  bot: boolean;
  yaw: number;
  pitch: number;
  power: number;
  reload: number;
  think: number;
}

interface Ball {
  id: number;
  owner: number;
  side: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

interface Fx {
  x: number;
  y: number;
  z: number;
  kind: "hit" | "splash";
  life: number;
}

export interface RosterEntry {
  slot: number;
  name: string;
  bot: boolean;
}

export class CannonMatch {
  readonly practice: boolean;
  readonly code: string;
  readonly mode: CannonMode;
  time = 0;
  phase: "play" | "over" = "play";
  winner: number | null = null;
  sides: Side[];
  guns: Gun[];
  balls: Ball[] = [];
  fx: Fx[] = [];
  private nextBall = 1;

  constructor(code: string, practice: boolean, mode: CannonMode, roster: RosterEntry[]) {
    this.code = code;
    this.practice = practice;
    this.mode = mode;
    this.sides = [0, 1, 2, 3].map((side) => ({ side, hp: SHIP_HP }));
    this.guns = Array.from({ length: seatCount(mode) }, (_, slot) => {
      const entry = roster.find((r) => r.slot === slot);
      const side = sideOf(slot, mode);
      return {
        slot,
        side,
        name: entry?.name || `Computer ${SIDE_NAMES[side]}`,
        bot: entry?.bot ?? true,
        yaw: DEFAULT_AIM.yaw,
        pitch: DEFAULT_AIM.pitch,
        power: DEFAULT_AIM.power,
        reload: 1.1 + (slot % 4) * 0.2,
        think: 2.8 + slot * 0.4,
      };
    });
  }

  setAim(slot: number, yaw: number, pitch: number, power: number): void {
    const gun = this.guns[slot];
    if (!gun || gun.bot || this.phase !== "play") return;
    if (this.sides[gun.side].hp <= 0) return;
    gun.yaw = clamp(yaw, YAW_MIN, YAW_MAX);
    gun.pitch = clamp(pitch, PITCH_MIN, PITCH_MAX);
    gun.power = clamp(power, POWER_MIN, POWER_MAX);
  }

  fire(slot: number): void {
    const gun = this.guns[slot];
    if (!gun || this.phase !== "play") return;
    if (gun.reload > 0 || this.sides[gun.side].hp <= 0) return;
    const origin = muzzle(gun.slot, this.mode, gun.yaw, gun.pitch);
    const vel = launchVelocity(gun.slot, this.mode, gun.yaw, gun.pitch, gun.power);
    this.balls.push({
      id: this.nextBall++,
      owner: gun.slot,
      side: gun.side,
      x: origin.x,
      y: origin.y,
      z: origin.z,
      vx: vel.vx,
      vy: vel.vy,
      vz: vel.vz,
    });
    gun.reload = RELOAD_SEC;
  }

  dropBall(side: number, x: number, y: number, z: number): void {
    this.balls.push({
      id: this.nextBall++,
      owner: -1,
      side,
      x,
      y,
      z,
      vx: 0,
      vy: 0,
      vz: 0,
    });
  }

  leaveSeat(slot: number): void {
    const gun = this.guns[slot];
    if (!gun) return;
    gun.bot = true;
    gun.name = `Computer ${SIDE_NAMES[gun.side]}`;
  }

  step(): void {
    if (this.phase !== "play") {
      this.ageFx();
      return;
    }
    const dt = 1 / TICK_HZ;
    this.time += dt;
    for (const gun of this.guns) {
      gun.reload = Math.max(0, gun.reload - dt);
      if (gun.bot) this.thinkBot(gun, dt);
    }
    this.stepBalls(dt);
    this.ageFx();
    this.checkWinner();
    if (this.phase === "play" && this.time >= MATCH_TIME_LIMIT) this.finishByHp();
  }

  snapshot(you: number): CannonServerMsg {
    const sides: CannonSideSnap[] = this.sides.map((s) => ({
      side: s.side,
      name: SIDE_NAMES[s.side],
      hp: s.hp,
      mhp: SHIP_HP,
      alive: s.hp > 0,
    }));
    const guns: CannonGunSnap[] = this.guns.map((g) => ({
      slot: g.slot,
      side: g.side,
      name: g.name,
      yaw: g.yaw,
      pitch: g.pitch,
      power: g.power,
      reload: g.reload,
      bot: g.bot,
    }));
    const balls: CannonBallSnap[] = this.balls.map((b) => ({
      id: b.id,
      x: b.x,
      y: b.y,
      z: b.z,
      owner: b.owner,
      side: b.side,
    }));
    const fx: CannonFxSnap[] = this.fx.map((f) => ({ ...f }));
    return {
      t: "snap",
      time: this.time,
      phase: this.phase,
      you,
      practice: this.practice,
      code: this.code,
      mode: this.mode,
      sides,
      guns,
      balls,
      fx,
      winner: this.winner,
    };
  }

  private thinkBot(gun: Gun, dt: number): void {
    if (this.sides[gun.side].hp <= 0) return;
    gun.think -= dt;
    const foes = this.sides.filter((s) => s.hp > 0 && s.side !== gun.side);
    if (foes.length === 0) return;
    const target = foes[(Math.floor(this.time * 0.35) + gun.slot) % foes.length];
    const anchor = sideAnchor(target.side);
    const aim = aimToward(gun.slot, this.mode, anchor.x, anchor.z);
    const skill = Math.min(1, this.time / 55);
    const wobble = 0.1 + (1 - skill) * 0.32;
    const pitch = clamp(0.48 + Math.sin(this.time * 0.7 + gun.slot) * 0.05, PITCH_MIN, PITCH_MAX);
    const speedGuess = Math.sqrt((aim.dist * GRAVITY) / Math.max(0.35, Math.sin(2 * pitch)));
    gun.pitch = pitch;
    gun.power = clamp(speedGuess + (Math.random() - 0.5) * 5.2 * (1.2 - skill), POWER_MIN, POWER_MAX);
    gun.yaw = clamp(aim.yaw + (Math.random() - 0.5) * wobble * 2, YAW_MIN, YAW_MAX);
    if (gun.think <= 0 && gun.reload <= 0) {
      this.fire(gun.slot);
      gun.think = 2.5 + Math.random() * 1.1;
    }
  }

  private stepBalls(dt: number): void {
    const keep: Ball[] = [];
    for (const ball of this.balls) {
      ball.vy -= GRAVITY * dt;
      ball.x += ball.vx * dt;
      ball.y += ball.vy * dt;
      ball.z += ball.vz * dt;
      const hit = this.hitSide(ball);
      if (hit !== null && hit !== ball.side) {
        this.sides[hit].hp = Math.max(0, this.sides[hit].hp - HIT_DAMAGE);
        this.fx.push({ x: ball.x, y: ball.y, z: ball.z, kind: "hit", life: 0.7 });
        continue;
      }
      if (ball.y <= WATER_Y + BALL_RADIUS * 0.2) {
        this.fx.push({ x: ball.x, y: WATER_Y, z: ball.z, kind: "splash", life: 0.55 });
        continue;
      }
      if (Math.abs(ball.z) > 56 || Math.abs(ball.x) > 56 || ball.y > 42) continue;
      keep.push(ball);
    }
    this.balls = keep;
  }

  private hitSide(ball: Ball): number | null {
    if (ball.y < HIT_Y_MIN || ball.y > HIT_Y_MAX) return null;
    for (const side of this.sides) {
      if (side.hp <= 0) continue;
      const anchor = sideAnchor(side.side);
      const dx = ball.x - anchor.x;
      const dz = ball.z - anchor.z;
      if (dx * dx + dz * dz <= HIT_RADIUS * HIT_RADIUS) return side.side;
    }
    return null;
  }

  private checkWinner(): void {
    const alive = this.sides.filter((s) => s.hp > 0);
    if (alive.length <= 1) this.finish(alive[0]?.side ?? null);
  }

  private finishByHp(): void {
    const ranked = [...this.sides].sort((a, b) => b.hp - a.hp);
    if (ranked[0].hp === ranked[1].hp) this.finish(null);
    else this.finish(ranked[0].side);
  }

  private ageFx(): void {
    const dt = 1 / TICK_HZ;
    this.fx = this.fx.filter((f) => {
      f.life -= dt;
      return f.life > 0;
    });
  }

  private finish(winner: number | null): void {
    this.phase = "over";
    this.winner = winner;
  }
}

export function previewArc(
  slot: number,
  mode: CannonMode,
  yaw: number,
  pitch: number,
  power: number,
  steps = 28,
): { x: number; y: number; z: number }[] {
  const origin = muzzle(slot, mode, yaw, pitch);
  const vel = launchVelocity(slot, mode, yaw, pitch, power);
  const dt = 0.07;
  let x = origin.x;
  let y = origin.y;
  let z = origin.z;
  let vx = vel.vx;
  let vy = vel.vy;
  let vz = vel.vz;
  const pts = [{ x, y, z }];
  for (let i = 0; i < steps; i++) {
    vy -= GRAVITY * dt;
    x += vx * dt;
    y += vy * dt;
    z += vz * dt;
    pts.push({ x, y, z });
    if (y <= WATER_Y) break;
  }
  return pts;
}

export function practiceRoster(mode: CannonMode, playerName: string): RosterEntry[] {
  return Array.from({ length: seatCount(mode) }, (_, slot) => ({
    slot,
    name: slot === 0 ? playerName : `Computer ${SIDE_NAMES[sideOf(slot, mode)]}`,
    bot: slot !== 0,
  }));
}
