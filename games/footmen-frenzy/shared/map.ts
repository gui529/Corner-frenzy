import { MAP, TILE, WORLD } from "./data";

export type TileId = number;

export const TILE_KEYS = [
  "grass",
  "grass_flowers",
  "grass_pebbles",
  "forest",
  "dirt",
  "road",
  "moss",
  "cracked",
  "cobble",
  "stone",
  "water_shallow",
  "water",
  "cliff",
  "snow",
  "bridge",
  "mud",
] as const;

export interface Doodad {
  sprite: string;
  x: number;
  y: number;
  scale: number;
  block: number;
}

export interface MapBuilding {
  id: string;
  kind: "barracks" | "vault" | "shop" | "home";
  slot: number;
  team: number;
  x: number;
  y: number;
  sprite: string;
}

export interface GameMap {
  tiles: Uint8Array;
  blocked: Uint8Array;
  doodads: Doodad[];
  buildings: MapBuilding[];
}

function hash(x: number, y: number): number {
  let n = x * 374761393 + y * 668265263;
  n = (n ^ (n >> 13)) * 1274126177;
  return (n ^ (n >> 16)) >>> 0;
}

function idx(x: number, y: number): number {
  return y * MAP + x;
}

export function tileAt(map: GameMap, x: number, y: number): number {
  const tx = Math.max(0, Math.min(MAP - 1, Math.floor(x / TILE)));
  const ty = Math.max(0, Math.min(MAP - 1, Math.floor(y / TILE)));
  return map.tiles[idx(tx, ty)];
}

export function isBlockedWorld(map: GameMap, x: number, y: number): boolean {
  if (x < 18 || y < 18 || x > WORLD - 18 || y > WORLD - 18) return true;
  const tx = Math.floor(x / TILE);
  const ty = Math.floor(y / TILE);
  if (tx < 0 || ty < 0 || tx >= MAP || ty >= MAP) return true;
  return map.blocked[idx(tx, ty)] === 1;
}

export function cornerOrigin(team: number): { x: number; y: number } {
  const m = 9;
  const far = MAP - 10;
  if (team === 0) return { x: m, y: m };
  if (team === 1) return { x: far, y: m };
  if (team === 2) return { x: m, y: far };
  return { x: far, y: far };
}

export function buildMap(): GameMap {
  const tiles = new Uint8Array(MAP * MAP);
  const blocked = new Uint8Array(MAP * MAP);
  const doodads: Doodad[] = [];

  for (let y = 0; y < MAP; y++) {
    for (let x = 0; x < MAP; x++) {
      const h = hash(x, y);
      const edge = x < 3 || y < 3 || x >= MAP - 3 || y >= MAP - 3;
      let tile = h % 7 === 0 ? 1 : h % 11 === 0 ? 2 : 0;
      if (h % 19 === 0) tile = 6;
      if (edge) tile = 12;
      tiles[idx(x, y)] = tile;
      if (edge) blocked[idx(x, y)] = 1;
    }
  }

  const paintDisk = (cx: number, cy: number, r: number, tile: number, block = false) => {
    for (let y = cy - r; y <= cy + r; y++) {
      for (let x = cx - r; x <= cx + r; x++) {
        if (x < 1 || y < 1 || x >= MAP - 1 || y >= MAP - 1) continue;
        if ((x - cx) * (x - cx) + (y - cy) * (y - cy) <= r * r) {
          tiles[idx(x, y)] = tile;
          if (block) blocked[idx(x, y)] = 1;
        }
      }
    }
  };

  const paintRoad = (x0: number, y0: number, x1: number, y1: number) => {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2;
    for (let i = 0; i <= steps; i++) {
      const x = Math.round(x0 + ((x1 - x0) * i) / steps);
      const y = Math.round(y0 + ((y1 - y0) * i) / steps);
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const tx = x + ox;
          const ty = y + oy;
          if (tx < 2 || ty < 2 || tx >= MAP - 2 || ty >= MAP - 2) continue;
          tiles[idx(tx, ty)] = Math.abs(ox) + Math.abs(oy) === 0 ? 9 : 8;
          blocked[idx(tx, ty)] = 0;
        }
      }
    }
  };

  const mid = Math.floor(MAP / 2);
  paintDisk(mid, mid, 8, 9);
  paintDisk(mid, mid, 4, 7);
  // Dark tiled lanes, like the Footmen Frenzy stone courts.
  for (let y = 3; y < MAP - 3; y++) {
    for (let x = 3; x < MAP - 3; x++) {
      const onLane = Math.abs(x - mid) <= 2 || Math.abs(y - mid) <= 2;
      const court = (x < 16 || x > MAP - 17) && (y < 16 || y > MAP - 17);
      if (onLane || court) tiles[idx(x, y)] = court ? 7 : 9;
    }
  }

  // Side ponds, like a Warcraft melee map's water cuts.
  paintDisk(mid, 8, 3, 11, true);
  paintDisk(mid, MAP - 9, 3, 11, true);
  paintDisk(8, mid, 3, 10, true);
  paintDisk(MAP - 9, mid, 3, 10, true);

  const buildings: MapBuilding[] = [];
  for (let team = 0; team < 4; team++) {
    const o = cornerOrigin(team);
    paintDisk(o.x, o.y, 6, 9);
    paintRoad(o.x, o.y, mid, mid);
    const dx = team === 0 || team === 2 ? 1 : -1;
    const dy = team === 0 || team === 1 ? 1 : -1;
    for (let s = 0; s < 2; s++) {
      const slot = team * 2 + s;
      const bx = o.x + dx * (s === 0 ? -2 : 3);
      const by = o.y + dy * (s === 0 ? 3 : -2);
      buildings.push({
        id: `b${slot}`,
        kind: "barracks",
        slot,
        team,
        x: bx * TILE + TILE / 2,
        y: by * TILE + TILE / 2,
        sprite: "hall_human",
      });
      paintDisk(bx, by, 2, 8);
    }
    buildings.push({
      id: `h${team}`,
      kind: "home",
      slot: team * 2,
      team,
      x: (o.x - dx * 3) * TILE,
      y: (o.y - dy * 3) * TILE,
      sprite: "shop",
    });
  }

  buildings.push({ id: "vault", kind: "vault", slot: -1, team: -1, x: mid * TILE, y: mid * TILE, sprite: "vault" });
  buildings.push({ id: "shopN", kind: "shop", slot: -1, team: -1, x: mid * TILE, y: 14 * TILE, sprite: "shop" });
  buildings.push({ id: "shopS", kind: "shop", slot: -1, team: -1, x: mid * TILE, y: (MAP - 15) * TILE, sprite: "shop" });

  // Tree lines and rock clusters, kept off roads and bases.
  for (let y = 4; y < MAP - 4; y++) {
    for (let x = 4; x < MAP - 4; x++) {
      if (blocked[idx(x, y)]) continue;
      const tile = tiles[idx(x, y)];
      if (tile === 4 || tile === 5 || tile === 7 || tile === 8 || tile === 9) continue;
      const h = hash(x + 9, y + 3);
      const nearBase = [0, 1, 2, 3].some((team) => {
        const o = cornerOrigin(team);
        return Math.hypot(x - o.x, y - o.y) < 8;
      });
      if (nearBase || Math.hypot(x - mid, y - mid) < 9) continue;
      if (h % 37 === 0) {
        doodads.push({
          sprite: h % 2 === 0 ? "tree_oak" : h % 3 === 0 ? "tree_pine" : "tree_autumn",
          x: x * TILE + 16,
          y: y * TILE + 22,
          scale: 0.72 + (h % 5) * 0.04,
          block: 16,
        });
        blocked[idx(x, y)] = 1;
      } else if (h % 41 === 0) {
        doodads.push({ sprite: "rocks", x: x * TILE + 16, y: y * TILE + 18, scale: 0.55, block: 12 });
        blocked[idx(x, y)] = 1;
      } else if (h % 53 === 0) {
        doodads.push({ sprite: "bush", x: x * TILE + 16, y: y * TILE + 18, scale: 0.45, block: 0 });
      }
    }
  }

  for (const b of buildings) {
    doodads.push({ sprite: "torch", x: b.x + 28, y: b.y + 10, scale: 0.42, block: 0 });
  }

  return { tiles, blocked, doodads, buildings };
}
