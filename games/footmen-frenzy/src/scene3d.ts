import * as THREE from "three";
import { TEAM_COLORS, WORLD } from "../shared/data";
import type { GameMap } from "../shared/map";
import type { Snapshot } from "../shared/protocol";
import type { Atlas } from "./assets";
import { beginDeath, buildCharacter, poseCharacter, tickCharacter } from "./models";

export class WorldView {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 4000);
  private units = new Map<number, THREE.Group>();
  private corpses: THREE.Group[] = [];
  private lastNow = 0;
  private aimRing: THREE.Mesh;
  private aimLine: THREE.Line;
  private ray = new THREE.Raycaster();
  private ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private hit = new THREE.Vector3();
  private viewW = 800;
  private viewH = 600;
  private scale = 1;

  constructor(canvas: HTMLCanvasElement, atlas: Atlas, terrain: HTMLCanvasElement, map: GameMap) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
    this.renderer.setClearColor("#0c120a", 1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene.add(new THREE.HemisphereLight("#d7ecff", "#3d4a28", 1.15));
    const sun = new THREE.DirectionalLight("#fff4d8", 1.35);
    sun.position.set(-180, 320, 140);
    this.scene.add(sun);

    const groundTex = new THREE.CanvasTexture(terrain);
    groundTex.colorSpace = THREE.SRGBColorSpace;
    groundTex.anisotropy = 4;
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(WORLD, WORLD),
      new THREE.MeshStandardMaterial({ map: groundTex, roughness: 1, metalness: 0 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(WORLD / 2, 0, WORLD / 2);
    this.scene.add(ground);

    for (const d of map.doodads) this.scene.add(this.billboard(atlas[d.sprite], d.x, d.y, d.scale));
    this.aimRing = new THREE.Mesh(
      new THREE.RingGeometry(0.92, 1, 40),
      new THREE.MeshBasicMaterial({ color: "#78c8ff", side: THREE.DoubleSide, transparent: true, opacity: 0.9 }),
    );
    this.aimRing.rotation.x = -Math.PI / 2;
    this.aimRing.visible = false;
    this.scene.add(this.aimRing);
    const lineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    this.aimLine = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: "#78c8ff" }));
    this.aimLine.visible = false;
    this.scene.add(this.aimLine);
  }

  resize(w: number, h: number, scale: number): void {
    this.viewW = w;
    this.viewH = h;
    this.scale = scale;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    const halfW = w / 2 / scale;
    const halfH = h / 2 / scale;
    this.camera.left = -halfW;
    this.camera.right = halfW;
    this.camera.top = halfH;
    this.camera.bottom = -halfH;
    this.camera.updateProjectionMatrix();
  }

  placeCamera(camX: number, camY: number): void {
    this.camera.position.set(camX, 340, camY + 250);
    this.camera.lookAt(camX, 0, camY);
    this.camera.updateMatrixWorld();
  }

  screenToWorld(sx: number, sy: number, camX: number, camY: number): { x: number; y: number } {
    this.placeCamera(camX, camY);
    const ndc = new THREE.Vector2((sx / this.viewW) * 2 - 1, -(sy / this.viewH) * 2 + 1);
    this.ray.setFromCamera(ndc, this.camera);
    const hit = this.ray.ray.intersectPlane(this.ground, this.hit);
    if (!hit) return { x: camX, y: camY };
    return { x: hit.x, y: hit.z };
  }

  worldToScreen(x: number, y: number, height: number): { x: number; y: number } {
    const v = new THREE.Vector3(x, height, y).project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * this.viewW, y: (-v.y * 0.5 + 0.5) * this.viewH };
  }

  sync(snap: Snapshot | null, atlas: Atlas, aim: { x: number; y: number; range: number; tone: string; line?: boolean } | null, now: number): void {
    const dt = this.lastNow ? Math.min(0.05, (now - this.lastNow) / 1000) : 0.016;
    this.lastNow = now;
    const seen = new Set<number>();
    if (snap) {
      for (const b of snap.buildings) {
        const key = `b:${b.id}`;
        let sprite = this.scene.getObjectByName(key) as THREE.Sprite | undefined;
        if (!sprite && b.alive) {
          sprite = this.billboard(atlas[b.sprite] ?? atlas.hall_human, b.x, b.y, b.kind === "barracks" ? 1.15 : 0.95);
          sprite.name = key;
          this.scene.add(sprite);
        }
        if (sprite) sprite.visible = b.alive || b.kind !== "barracks";
      }
      for (const u of snap.units) {
        seen.add(u.id);
        let model = this.units.get(u.id);
        if (!model) {
          model = buildCharacter(u.sprite, TEAM_COLORS[u.owner] ?? "#ffffff");
          model.rotation.y = 0;
          this.units.set(u.id, model);
          this.scene.add(model);
        }
        const prevX = (model.userData.x as number | undefined) ?? u.x;
        const prevY = (model.userData.y as number | undefined) ?? u.y;
        const dx = u.x - prevX;
        const dy = u.y - prevY;
        if (Math.hypot(dx, dy) > 0.4) model.rotation.y = Math.atan2(dx, dy);
        if (Math.hypot(dx, dy) > 0.15) model.userData.movedAt = now;
        const moving = now - ((model.userData.movedAt as number | undefined) ?? 0) < 180;
        model.position.set(u.x, 0, u.y);
        model.userData.x = u.x;
        model.userData.y = u.y;
        poseCharacter(model, dt, moving, u.hp);
      }
    }
    for (const [id, model] of this.units) {
      if (seen.has(id)) continue;
      this.units.delete(id);
      beginDeath(model);
      model.userData.dieAt = now;
      this.corpses.push(model);
    }
    for (let i = this.corpses.length - 1; i >= 0; i--) {
      const corpse = this.corpses[i];
      tickCharacter(corpse, dt);
      if (now - (corpse.userData.dieAt as number) < 900) continue;
      this.scene.remove(corpse);
      this.corpses.splice(i, 1);
    }
    if (aim && snap) {
      const hero = snap.units.find((u) => u.owner === snap.you && u.kind === "hero");
      if (hero) {
        const color = aim.tone === "ally" || aim.tone === "self" ? "#78dc9a" : aim.tone === "attack" ? "#ffd278" : "#78c8ff";
        (this.aimRing.material as THREE.MeshBasicMaterial).color.set(color);
        (this.aimLine.material as THREE.LineBasicMaterial).color.set(color);
        this.aimRing.visible = true;
        this.aimRing.position.set(hero.x, 0.4, hero.y);
        this.aimRing.scale.setScalar(aim.range);
        const showLine = aim.tone !== "self" && aim.line !== false;
        this.aimLine.visible = showLine;
        if (showLine) {
          const pos = this.aimLine.geometry.getAttribute("position") as THREE.BufferAttribute;
          pos.setXYZ(0, hero.x, 1.2, hero.y);
          pos.setXYZ(1, aim.x, 1.2, aim.y);
          pos.needsUpdate = true;
        }
      }
    } else {
      this.aimRing.visible = false;
      this.aimLine.visible = false;
    }
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  private billboard(img: HTMLImageElement | undefined, x: number, y: number, scale: number): THREE.Sprite {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texture(img), transparent: true }));
    const w = (img?.width ?? 32) * scale;
    const h = (img?.height ?? 32) * scale;
    sprite.scale.set(w, h, 1);
    sprite.position.set(x, h / 2, y);
    sprite.center.set(0.5, 0);
    return sprite;
  }

  private texture(img: HTMLImageElement | undefined): THREE.Texture {
    const tex = new THREE.Texture(img ?? document.createElement("canvas"));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }
}
