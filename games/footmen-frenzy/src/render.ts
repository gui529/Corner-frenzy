import { MAP, TEAM_COLORS, TILE, WORLD } from "../shared/data";
import { TILE_KEYS, buildMap, type GameMap } from "../shared/map";
import type { Snapshot } from "../shared/protocol";
import type { Atlas } from "./assets";
import { WorldView } from "./scene3d";

export class Renderer {
  map: GameMap = buildMap();
  terrain: HTMLCanvasElement;
  camX = WORLD / 2;
  camY = WORLD / 2;
  scale = 1;
  viewW = 800;
  viewH = 600;
  aim: { x: number; y: number; range: number; tone: "enemy" | "ally" | "self" | "attack"; line?: boolean } | null = null;
  world: WorldView | null = null;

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
    this.viewW = w;
    this.viewH = h;
    this.ensureWorld();
    this.world?.resize(w, h, this.scale);
  }

  screenToWorld(canvas: HTMLCanvasElement, sx: number, sy: number): { x: number; y: number } {
    if (this.world) return this.world.screenToWorld(sx, sy, this.camX, this.camY);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    return {
      x: this.camX + (sx - w / 2) / this.scale,
      y: this.camY + (sy - h / 2) / this.scale,
    };
  }

  private ensureWorld(): void {
    const canvas = document.querySelector<HTMLCanvasElement>("#world");
    if (!canvas) return;
    if (this.world?.renderer.domElement === canvas) return;
    try {
      this.world = new WorldView(canvas, this.atlas, this.terrain, this.map);
    } catch {
      this.world = null;
    }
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
    const halfW = this.viewW / 2 / this.scale;
    const halfH = this.viewH / 2 / this.scale;
    this.camX = halfW * 2 >= WORLD ? WORLD / 2 : Math.max(halfW, Math.min(WORLD - halfW, this.camX));
    this.camY = halfH * 2 >= WORLD ? WORLD / 2 : Math.max(halfH, Math.min(WORLD - halfH, this.camY));
  }

  draw(canvas: HTMLCanvasElement, snap: Snapshot | null): void {
    this.ensureWorld();
    if (this.world) {
      this.world.resize(canvas.clientWidth, canvas.clientHeight, this.scale);
      this.world.placeCamera(this.camX, this.camY);
      this.world.sync(snap, this.atlas, this.aim, performance.now());
      this.world.render();
      this.drawOverlay(canvas, snap);
      return;
    }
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
    ctx.fillStyle = "rgba(8, 28, 10, 0.18)";
    ctx.fillRect(0, 0, WORLD, WORLD);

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
          draw: () => this.drawBuilding(ctx, b, snap?.focusHall === b.id),
        });
      }
      for (const u of snap.units) {
        drawables.push({
          y: u.y,
          draw: () => this.drawUnit(ctx, u, snap.you, snap.focus === u.id),
        });
      }
      for (const shot of snap.shots ?? []) {
        drawables.push({
          y: shot.y,
          draw: () => {
            ctx.fillStyle = "#ffe08a";
            ctx.beginPath();
            ctx.arc(shot.x, shot.y, 3.5, 0, Math.PI * 2);
            ctx.fill();
          },
        });
      }
      if (snap.markX || snap.markY) {
        drawables.push({
          y: snap.markY,
          draw: () => {
            ctx.strokeStyle = snap.order === "attackMove" ? "#ff8d7a" : "#9dffb0";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(snap.markX, snap.markY, 10, 0, Math.PI * 2);
            ctx.stroke();
          },
        });
      }
      for (const f of snap.fx) {
        drawables.push({
          y: f.y + 1,
          draw: () => {
            ctx.beginPath();
            if (f.kind === "hit") {
              ctx.strokeStyle = "rgba(255, 230, 140, 0.95)";
              ctx.lineWidth = 3;
              ctx.moveTo(f.x - 10, f.y + 8);
              ctx.lineTo(f.x + 12, f.y - 10);
              ctx.stroke();
              return;
            }
            ctx.fillStyle = f.kind === "heal" ? "rgba(120,220,140,0.45)" : "rgba(255,150,60,0.4)";
            ctx.arc(f.x, f.y, f.kind === "nova" ? 70 : 22, 0, Math.PI * 2);
            ctx.fill();
          },
        });
      }
    }
    drawables.sort((a, b) => a.y - b.y);
    for (const d of drawables) d.draw();
    if (this.aim && snap) {
      const hero = snap.units.find((u) => u.owner === snap.you && u.kind === "hero");
      if (hero) {
        const tone = this.aim.tone === "ally" || this.aim.tone === "self" ? "rgba(120, 220, 160, 0.9)" : this.aim.tone === "attack" ? "rgba(255, 210, 120, 0.9)" : "rgba(120, 200, 255, 0.95)";
        ctx.strokeStyle = tone;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(hero.x, hero.y, this.aim.range, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = this.aim.tone === "ally" || this.aim.tone === "self" ? "rgba(120, 220, 160, 0.12)" : "rgba(80, 170, 255, 0.1)";
        ctx.fill();
        if (this.aim.tone !== "self") {
          ctx.beginPath();
          ctx.moveTo(hero.x, hero.y);
          ctx.lineTo(this.aim.x, this.aim.y);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(this.aim.x, this.aim.y, 16, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }
    ctx.restore();
  }

  private drawOverlay(canvas: HTMLCanvasElement, snap: Snapshot | null): void {
    const ctx = canvas.getContext("2d")!;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
    if (!snap || !this.world) return;
    for (const u of snap.units) {
      const feet = this.world.worldToScreen(u.x, u.y, 0);
      const head = this.world.worldToScreen(u.x, u.y, u.kind === "hero" ? 112 : 92);
      const enemy = Math.floor(u.owner / 2) !== Math.floor(snap.you / 2);
      ctx.strokeStyle = snap.focus === u.id || enemy ? "#ff5a45" : u.owner === snap.you ? "rgba(244,239,226,0.8)" : "rgba(255,255,255,0.35)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(feet.x, feet.y, u.kind === "hero" ? 22 : 16, 8, 0, 0, Math.PI * 2);
      ctx.stroke();
      this.bar(ctx, head.x, head.y - 8, u.hp / u.mhp, u.kind === "hero" ? 40 : 28);
      if (u.kind === "hero" && u.owner === snap.you) {
        ctx.fillStyle = "#f4efe2";
        ctx.font = "12px Trebuchet MS, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("Hero", head.x, head.y - 12);
      }
    }
    for (const b of snap.buildings) {
      if (b.kind !== "barracks" || !b.alive) continue;
      const p = this.world.worldToScreen(b.x, b.y, 70);
      this.bar(ctx, p.x, p.y, b.hp / b.mhp, 46);
    }
    for (const shot of snap.shots ?? []) {
      const p = this.world.worldToScreen(shot.x, shot.y, 12);
      ctx.fillStyle = "#ffe08a";
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const f of snap.fx) {
      const p = this.world.worldToScreen(f.x, f.y, 8);
      ctx.beginPath();
      if (f.kind === "hit") {
        ctx.strokeStyle = "rgba(255, 230, 140, 0.95)";
        ctx.lineWidth = 3;
        ctx.moveTo(p.x - 10, p.y + 8);
        ctx.lineTo(p.x + 12, p.y - 10);
        ctx.stroke();
        continue;
      }
      ctx.fillStyle = f.kind === "heal" ? "rgba(120,220,140,0.45)" : "rgba(255,150,60,0.4)";
      ctx.arc(p.x, p.y, f.kind === "nova" ? 28 : 12, 0, Math.PI * 2);
      ctx.fill();
    }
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

  private drawBuilding(ctx: CanvasRenderingContext2D, b: Snapshot["buildings"][number], focused = false): void {
    const img = this.atlas[b.sprite] ?? this.atlas.hall_human;
    const dw = b.kind === "barracks" ? 118 : 92;
    const dh = (img.height / img.width) * dw;
    if (focused) {
      ctx.strokeStyle = "#ff5a45";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(b.x, b.y + 8, 46, 16, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.drawImage(img, b.x - dw / 2, b.y - dh + 18, dw, dh);
    if (b.kind === "barracks") {
      ctx.fillStyle = TEAM_COLORS[b.slot] ?? "#fff";
      ctx.fillRect(b.x - 16, b.y - dh + 8, 32, 4);
      this.bar(ctx, b.x, b.y - dh + 4, b.hp / b.mhp, 46);
    }
  }

  private drawUnit(ctx: CanvasRenderingContext2D, u: Snapshot["units"][number], you: number, focused = false): void {
    const img = this.atlas[u.sprite] ?? this.atlas.unit_footman;
    const dh = u.kind === "hero" ? 62 : 44;
    const dw = (img.width / img.height) * dh;
    ctx.fillStyle = "rgba(0,0,0,0.32)";
    ctx.beginPath();
    ctx.ellipse(u.x, u.y + 2, dw * 0.35, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    if (focused) {
      ctx.strokeStyle = "#ff5a45";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(u.x, u.y + 2, Math.max(16, dw * 0.42), 8, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (u.owner === you) {
      ctx.strokeStyle = "rgba(244, 239, 226, 0.7)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(u.x, u.y + 2, Math.max(14, dw * 0.38), 7, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.drawImage(img, u.x - dw / 2, u.y - dh, dw, dh);
    ctx.fillStyle = TEAM_COLORS[u.owner] ?? "#fff";
    ctx.fillRect(u.x - 8, u.y + 4, 16, 3);
    const enemy = Math.floor(u.owner / 2) !== Math.floor(you / 2);
    if (enemy) {
      ctx.strokeStyle = "#ff5a45";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(u.x, u.y + 2, Math.max(14, dw * 0.4), 7, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    this.bar(ctx, u.x, u.y - dh - 4, u.hp / u.mhp, u.kind === "hero" ? 40 : 28);
    if (u.kind === "hero" && u.owner === you) {
      ctx.fillStyle = "#f4efe2";
      ctx.font = "12px Trebuchet MS, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("Hero", u.x, u.y - dh - 8);
    }
  }

  private bar(ctx: CanvasRenderingContext2D, x: number, y: number, pct: number, w: number): void {
    ctx.fillStyle = "#1a120c";
    ctx.fillRect(x - w / 2, y, w, 4);
    ctx.fillStyle = pct > 0.4 ? "#6dce5a" : "#e25b45";
    ctx.fillRect(x - w / 2, y, w * Math.max(0, pct), 4);
  }
}
