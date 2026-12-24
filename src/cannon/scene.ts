import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { gunAnchor, sideAnchor, sideOf, type CannonMode } from "../../shared/cannon/data";
import { previewArc } from "../../shared/cannon/sim";
import type {
  CannonBallSnap,
  CannonFxSnap,
  CannonGunSnap,
  CannonSideSnap,
} from "../../shared/cannon/protocol";

const FILES = [
  "cannon-mobile.glb",
  "cannon-ball.glb",
  "ship-pirate-medium.glb",
  "barrel.glb",
  "crate.glb",
  "chest.glb",
  "structure-platform-dock.glb",
  "flag-pirate.glb",
  "flag.glb",
  "palm-straight.glb",
  "palm-bend.glb",
  "rocks-sand-a.glb",
  "rocks-a.glb",
  "tower-complete-small.glb",
  "castle-wall.glb",
  "castle-gate.glb",
  "patch-sand.glb",
  "structure.glb",
] as const;

type ModelName = (typeof FILES)[number];

export class CannonScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera: THREE.PerspectiveCamera;
  private readonly scene = new THREE.Scene();
  private readonly models = new Map<ModelName, THREE.Group>();
  private readonly ships: THREE.Group[] = [];
  private readonly cannons: THREE.Group[] = [];
  private readonly balls = new Map<number, THREE.Object3D>();
  private readonly fx: { mesh: THREE.Mesh; life: number }[] = [];
  private readonly arc: THREE.Line;
  private water!: THREE.Mesh;
  private you = 0;
  private mode: CannonMode = "solo";
  private built = false;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.camera = new THREE.PerspectiveCamera(55, 1, 0.1, 240);
    this.scene.background = new THREE.Color("#7eb7d6");
    this.scene.fog = new THREE.Fog("#7eb7d6", 52, 150);
    const hemi = new THREE.HemisphereLight("#d7f1ff", "#1c4a3a", 1.05);
    const sun = new THREE.DirectionalLight("#fff4d6", 1.35);
    sun.position.set(-18, 28, 12);
    this.scene.add(hemi, sun);
    const arcGeo = new THREE.BufferGeometry();
    this.arc = new THREE.Line(arcGeo, new THREE.LineBasicMaterial({ color: "#ffe08a" }));
    this.scene.add(this.arc);
  }

  async load(onProgress?: (n: number) => void): Promise<void> {
    const loader = new GLTFLoader();
    let done = 0;
    await Promise.all(
      FILES.map(async (file) => {
        const gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}models/kenney-pirate/${file}`);
        this.models.set(file, gltf.scene);
        done += 1;
        onProgress?.(done / FILES.length);
      }),
    );
    this.buildWorld();
    this.resize();
  }

  setYou(slot: number, mode: CannonMode): void {
    this.you = slot;
    this.mode = mode;
  }

  resize(): void {
    const canvas = this.renderer.domElement;
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  draw(
    sides: CannonSideSnap[],
    guns: CannonGunSnap[],
    balls: CannonBallSnap[],
    fx: CannonFxSnap[],
    aim: { yaw: number; pitch: number; power: number },
    dt: number,
  ): void {
    this.ensureGuns(guns.length);
    for (const side of sides) {
      const group = this.ships[side.side];
      if (!group) continue;
      group.position.y = 0.12 + Math.sin(performance.now() / 700 + side.side) * 0.06;
      group.visible = side.alive;
      group.rotation.z = side.alive ? 0 : 0.42;
    }
    for (const gun of guns) {
      const cannon = this.cannons[gun.slot];
      if (!cannon) continue;
      const facing = sideAnchor(gun.side).facing;
      cannon.rotation.set(-gun.pitch * 0.55, facing + gun.yaw, 0);
      cannon.visible = sides[gun.side]?.alive ?? true;
    }
    const seen = new Set<number>();
    for (const ball of balls) {
      seen.add(ball.id);
      let mesh = this.balls.get(ball.id);
      if (!mesh) {
        mesh = this.clone("cannon-ball.glb");
        mesh.scale.setScalar(1.15);
        this.scene.add(mesh);
        this.balls.set(ball.id, mesh);
      }
      mesh.position.set(ball.x, ball.y, ball.z);
    }
    for (const [id, mesh] of this.balls) {
      if (!seen.has(id)) {
        this.scene.remove(mesh);
        this.balls.delete(id);
      }
    }
    for (const burst of fx) {
      if (burst.life > 0.5) this.spawnFx(burst);
    }
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const item = this.fx[i];
      item.life -= dt;
      item.mesh.scale.addScalar(dt * 2.4);
      (item.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, item.life * 1.6);
      if (item.life <= 0) {
        this.scene.remove(item.mesh);
        this.fx.splice(i, 1);
      }
    }
    this.updateArc(aim);
    this.placeCamera();
    if (this.water) {
      this.water.position.y = 0.02 + Math.sin(performance.now() / 900) * 0.03;
    }
    this.renderer.render(this.scene, this.camera);
  }

  private ensureGuns(count: number): void {
    if (this.cannons.length === count) return;
    for (const cannon of this.cannons) this.scene.remove(cannon);
    this.cannons.length = 0;
    const mode: CannonMode = count > 4 ? "duo" : "solo";
    this.mode = mode;
    for (let slot = 0; slot < count; slot++) {
      const gun = gunAnchor(slot, mode);
      const cannon = new THREE.Group();
      const body = this.clone("cannon-mobile.glb");
      body.rotation.y = Math.PI;
      cannon.add(body);
      cannon.position.set(gun.x, 1.55, gun.z);
      this.scene.add(cannon);
      this.cannons[slot] = cannon;
    }
  }

  private buildWorld(): void {
    if (this.built) return;
    this.built = true;
    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(200, 200, 1, 1),
      new THREE.MeshStandardMaterial({ color: "#1d6f8a", roughness: 0.28, metalness: 0.18 }),
    );
    water.rotation.x = -Math.PI / 2;
    this.water = water;
    this.scene.add(water);

    for (const side of [0, 1, 2, 3]) {
      const anchor = sideAnchor(side);
      const backX = -Math.sin(anchor.facing);
      const backZ = -Math.cos(anchor.facing);
      const rightX = Math.cos(anchor.facing);
      const rightZ = -Math.sin(anchor.facing);

      const island = this.clone("patch-sand.glb");
      island.scale.set(7.2, 1.4, 5.4);
      island.position.set(anchor.x + backX * 8.2, 0.02, anchor.z + backZ * 8.2);
      island.rotation.y = anchor.facing;
      this.scene.add(island);

      const dock = this.clone("structure-platform-dock.glb");
      dock.position.set(anchor.x + rightX * 6.2, 0.05, anchor.z + rightZ * 6.2);
      dock.rotation.y = anchor.facing + Math.PI / 2;
      this.scene.add(dock);

      const palmA = this.clone(side % 2 === 0 ? "palm-straight.glb" : "palm-bend.glb");
      palmA.position.set(anchor.x + backX * 8.6 - rightX * 4.8, 0.1, anchor.z + backZ * 8.6 - rightZ * 4.8);
      palmA.scale.setScalar(1.3);
      this.scene.add(palmA);
      const palmB = this.clone("palm-bend.glb");
      palmB.position.set(anchor.x + backX * 8.1 + rightX * 4.6, 0.1, anchor.z + backZ * 8.1 + rightZ * 4.6);
      palmB.scale.setScalar(1.15);
      this.scene.add(palmB);

      const rocks = this.clone(side % 2 === 0 ? "rocks-sand-a.glb" : "rocks-a.glb");
      rocks.position.set(anchor.x + backX * 6.4 + rightX * 7.1, 0.05, anchor.z + backZ * 6.4 + rightZ * 7.1);
      this.scene.add(rocks);

      const powderKeg = this.clone("barrel.glb");
      powderKeg.position.set(anchor.x + backX * 5.8 - rightX * 3.2, 0.12, anchor.z + backZ * 5.8 - rightZ * 3.2);
      this.scene.add(powderKeg);
      const crate = this.clone("crate.glb");
      crate.position.set(anchor.x + backX * 6.1 + rightX * 3.1, 0.12, anchor.z + backZ * 6.1 + rightZ * 3.1);
      this.scene.add(crate);
      const chest = this.clone("chest.glb");
      chest.position.set(anchor.x + backX * 6.8 + rightX * 4.2, 0.12, anchor.z + backZ * 6.8 + rightZ * 4.2);
      this.scene.add(chest);

      const tower = this.clone("tower-complete-small.glb");
      tower.position.set(anchor.x + backX * 10.2 - rightX * 7.4, 0.05, anchor.z + backZ * 10.2 - rightZ * 7.4);
      tower.scale.setScalar(1.12);
      this.scene.add(tower);
      const wall = this.clone("castle-wall.glb");
      wall.position.set(anchor.x + backX * 10.4 - rightX * 4.6, 0.05, anchor.z + backZ * 10.4 - rightZ * 4.6);
      wall.rotation.y = anchor.facing;
      this.scene.add(wall);
      const gate = this.clone("castle-gate.glb");
      gate.position.set(anchor.x + backX * 11.1, 0.05, anchor.z + backZ * 11.1);
      gate.rotation.y = anchor.facing;
      this.scene.add(gate);
      const hut = this.clone("structure.glb");
      hut.position.set(anchor.x + backX * 9.8 + rightX * 7.2, 0.05, anchor.z + backZ * 9.8 + rightZ * 7.2);
      hut.rotation.y = anchor.facing;
      this.scene.add(hut);

      const ship = this.clone("ship-pirate-medium.glb");
      ship.position.set(anchor.x, 0.12, anchor.z);
      ship.rotation.y = anchor.facing;
      this.ships[side] = ship;
      this.scene.add(ship);

      const flag = this.clone(side % 2 === 0 ? "flag.glb" : "flag-pirate.glb");
      flag.position.set(0, 8.6, 0);
      ship.add(flag);
    }
    this.ensureGuns(4);
  }

  private clone(name: ModelName): THREE.Group {
    const src = this.models.get(name);
    if (!src) throw new Error(`Missing model ${name}`);
    return src.clone(true);
  }

  private updateArc(aim: { yaw: number; pitch: number; power: number }): void {
    const pts = previewArc(this.you, this.mode, aim.yaw, aim.pitch, aim.power);
    const arr = new Float32Array(pts.length * 3);
    pts.forEach((p, i) => {
      arr[i * 3] = p.x;
      arr[i * 3 + 1] = p.y;
      arr[i * 3 + 2] = p.z;
    });
    this.arc.geometry.dispose();
    this.arc.geometry = new THREE.BufferGeometry();
    this.arc.geometry.setAttribute("position", new THREE.BufferAttribute(arr, 3));
  }

  private placeCamera(): void {
    const side = sideOf(this.you, this.mode);
    const anchor = sideAnchor(side);
    const backX = -Math.sin(anchor.facing);
    const backZ = -Math.cos(anchor.facing);
    const rightX = Math.cos(anchor.facing);
    const rightZ = -Math.sin(anchor.facing);
    this.camera.position.set(anchor.x + backX * 21 + rightX * 3.4, 15.6, anchor.z + backZ * 21 + rightZ * 3.4);
    this.camera.lookAt(anchor.x * 0.15, 1.4, anchor.z * 0.15);
  }

  private spawnFx(burst: CannonFxSnap): void {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(burst.kind === "hit" ? 0.7 : 0.45, 10, 10),
      new THREE.MeshBasicMaterial({
        color: burst.kind === "hit" ? "#ffb347" : "#d7f4ff",
        transparent: true,
        opacity: 0.85,
      }),
    );
    mesh.position.set(burst.x, burst.y, burst.z);
    this.scene.add(mesh);
    this.fx.push({ mesh, life: burst.life });
  }
}
