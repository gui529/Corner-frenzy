import { MAP, TEAM_COLORS, TILE, WORLD } from "../shared/data";
import { TILE_KEYS, buildMap, type GameMap } from "../shared/map";
import type { Snapshot } from "../shared/protocol";
import type { Atlas } from "./assets";

export class Renderer {
  map: GameMap = buildMap();
  terrain: HTMLCanvasElement;
  camX = WORLD / 2;
  camY = WORLD / 2;
  scale = 1;

  constructor(private atlas: Atlas) {
    this.terrain = document.createElement("canvas");
    this.terrain.width = WORLD;
    this.terrain.height = WORLD;
    const ctx = this.terrain.getContext("2d")!;
    for (let y = 0; y < MAP; y++) {
      for (let x = 0; x < MAP; x++) {
        const tile = this.map.tiles[y * MAP + x];
        const img = this.atlas[`tile_${TILE_KEYS[tile]}`];
        ctx.drawImage(img, x * TILE, y * TILE, TILE, TILE);
      }
    }
  }

  resize(canvas: HTMLCanvasElement): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    const short = Math.min(w, h);
    this.scale = short / 560;
  }

  screenToWorld(canvas: HTMLCanvasElement, sx: number, sy: number): { x: number; y: number } {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    return {
      x: this.camX + (sx - w / 2) / this.scale,
      y: this.camY + (sy - h / 2) / this.scale,
    };
  }

  interpolate(prev: Snapshot | null, next: Snapshot, alpha: number): Snapshot {
    if (!prev || alpha >= 1) return next;
    const before = new Map(prev.units.map((u) => [u.id, u]));
    return {
      ...next,
      units: next.units.map((u) => {
        const old = before.get(u.id);
        if (!old) return u;
        return { ...u, x: old.x + (u.x - old.x) * alpha, y: old.y + (u.y - old.y) * alpha };
      }),
    };
  }

  follow(snap: Snapshot, dt: number): void {
    const hero = snap.units.find((u) => u.owner === snap.you && u.kind === "hero");
    const hall = snap.buildings.find((b) => b.kind === "barracks" && b.slot === snap.you);
    const target = hero ?? hall;
    if (!target) return;
    const k = 1 - Math.pow(0.001, dt);
    this.camX += (target.x - this.camX) * k;
    this.camY += (target.y - this.camY) * k;
    this.camX = Math.max(0, Math.min(WORLD, this.camX));
    this.camY = Math.max(0, Math.min(WORLD, this.camY));
  }

  draw(canvas: HTMLCanvasElement, snap: Snapshot | null): void {
    const ctx = canvas.getContext("2d")!;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    ctx.fillStyle = "#0c120a";
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.scale(this.scale, this.scale);
    ctx.translate(-this.camX, -this.camY);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.terrain, 0, 0);

    const drawables: { y: number; draw: () => void }[] = [];
    for (const d of this.map.doodads) {
      drawables.push({
        y: d.y,
        draw: () => {
          const img = this.atlas[d.sprite];
          if (!img) return;
          const dw = img.width * d.scale;
          const dh = img.height * d.scale;
          ctx.drawImage(img, d.x - dw / 2, d.y - dh, dw, dh);
        },
      });
    }
    if (snap) {
      for (const b of snap.buildings) {
        if (!b.alive && b.kind === "barracks") continue;
        drawables.push({
          y: b.y,
          draw: () => this.drawBuilding(ctx, b),
        });
      }
      for (const u of snap.units) {
        drawables.push({
          y: u.y,
          draw: () => this.drawUnit(ctx, u, snap.you),
        });
      }
      for (const f of snap.fx) {
        drawables.push({
          y: f.y + 1,
          draw: () => {
            ctx.beginPath();
            ctx.fillStyle = f.kind === "heal" ? "rgba(120,220,140,0.45)" : "rgba(255,150,60,0.4)";
            ctx.arc(f.x, f.y, f.kind === "nova" ? 70 : 22, 0, Math.PI * 2);
            ctx.fill();
          },
        });
      }
    }
    drawables.sort((a, b) => a.y - b.y);
    for (const d of drawables) d.draw();
    ctx.restore();
  }

  drawMinimap(canvas: HTMLCanvasElement, snap: Snapshot | null): void {
    const ctx = canvas.getContext("2d")!;
    const s = canvas.width;
    ctx.drawImage(this.terrain, 0, 0, s, s);
    if (!snap) return;
    for (const b of snap.buildings) {
      if (b.kind !== "barracks" || !b.alive) continue;
      ctx.fillStyle = TEAM_COLORS[b.slot] ?? "#fff";
      ctx.fillRect((b.x / WORLD) * s - 2, (b.y / WORLD) * s - 2, 4, 4);
    }
    for (const u of snap.units) {
      ctx.fillStyle = u.kind === "hero" ? "#fff" : TEAM_COLORS[u.owner] ?? "#ccc";
      ctx.fillRect((u.x / WORLD) * s, (u.y / WORLD) * s, u.kind === "hero" ? 3 : 2, u.kind === "hero" ? 3 : 2);
    }
    ctx.strokeStyle = "#fff";
    ctx.strokeRect((this.camX / WORLD) * s - 8, (this.camY / WORLD) * s - 8, 16, 16);
  }

  private drawBuilding(ctx: CanvasRenderingContext2D, b: Snapshot["buildings"][number]): void {
    const img = this.atlas[b.sprite] ?? this.atlas.hall_human;
    const dw = b.kind === "barracks" ? 92 : 78;
    const dh = (img.height / img.width) * dw;
    ctx.drawImage(img, b.x - dw / 2, b.y - dh + 18, dw, dh);
    if (b.kind === "barracks") {
      ctx.fillStyle = TEAM_COLORS[b.slot] ?? "#fff";
      ctx.fillRect(b.x - 16, b.y - dh + 8, 32, 4);
      this.bar(ctx, b.x, b.y - dh + 4, b.hp / b.mhp, 46);
    }
  }

  private drawUnit(ctx: CanvasRenderingContext2D, u: Snapshot["units"][number], you: number): void {
    const img = this.atlas[u.sprite] ?? this.atlas.unit_footman;
    const dh = u.kind === "hero" ? 46 : 34;
    const dw = (img.width / img.height) * dh;
    ctx.fillStyle = "rgba(0,0,0,0.28)";
    ctx.beginPath();
    ctx.ellipse(u.x, u.y + 2, dw * 0.35, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.drawImage(img, u.x - dw / 2, u.y - dh, dw, dh);
    ctx.fillStyle = TEAM_COLORS[u.owner] ?? "#fff";
    ctx.fillRect(u.x - 8, u.y + 4, 16, 3);
    if (u.kind === "hero" || u.owner === you) this.bar(ctx, u.x, u.y - dh - 4, u.hp / u.mhp, u.kind === "hero" ? 36 : 24);
  }

  private bar(ctx: CanvasRenderingContext2D, x: number, y: number, pct: number, w: number): void {
    ctx.fillStyle = "#1a120c";
    ctx.fillRect(x - w / 2, y, w, 4);
    ctx.fillStyle = pct > 0.4 ? "#6dce5a" : "#e25b45";
    ctx.fillRect(x - w / 2, y, w * Math.max(0, pct), 4);
  }
}
