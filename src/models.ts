import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/addons/utils/SkeletonUtils.js";

const FILES: Record<string, string> = {
  hero_ember: "Priestess.glb",
  hero_shade: "Scout.glb",
  hero_warden: "King.glb",
  hero_bulwark: "HeavyWarrior.glb",
  unit_footman: "Footman.glb",
  unit_rifle: "Scout.glb",
  unit_knight: "KnightCaptain.glb",
  unit_grunt: "HeavyWarrior.glb",
  unit_tauren: "HeavyWarrior.glb",
  unit_ghoul: "PeasantMilitia.glb",
  unit_archer: "Archer.glb",
  unit_dryad: "Priestess.glb",
};

const HEIGHT: Record<string, number> = {
  hero_ember: 92,
  hero_shade: 90,
  hero_warden: 96,
  hero_bulwark: 98,
  unit_footman: 74,
  unit_rifle: 72,
  unit_knight: 80,
  unit_grunt: 76,
  unit_tauren: 88,
  unit_ghoul: 70,
  unit_archer: 74,
  unit_dryad: 76,
};

interface Loaded {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
  height: number;
}

const loaded = new Map<string, Loaded>();

function fileFor(sprite: string): string {
  return FILES[sprite] ?? "Footman.glb";
}

export async function loadCharacters(onProgress?: (n: number) => void): Promise<void> {
  const loader = new GLTFLoader();
  const files = [...new Set(Object.values(FILES))];
  let done = 0;
  await Promise.all(
    files.map(async (file) => {
      const gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}models/gobkit/${file}`);
      gltf.scene.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(gltf.scene, true);
      const height = Math.max(0.01, box.max.y - box.min.y);
      loaded.set(file, { scene: gltf.scene, animations: gltf.animations, height });
      done += 1;
      onProgress?.(done / files.length);
    }),
  );
}

function tint(root: THREE.Object3D, team: string): void {
  const wash = new THREE.Color(team);
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const source = mesh.material;
    const paint = (mat: THREE.Material): THREE.Material => {
      const copy = mat.clone();
      const colored = copy as THREE.MeshStandardMaterial;
      if (colored.color) colored.color.lerp(wash, 0.28);
      return copy;
    };
    mesh.material = Array.isArray(source) ? source.map(paint) : paint(source);
    mesh.castShadow = false;
    mesh.frustumCulled = false;
  });
}

function action(group: THREE.Group, name: string): THREE.AnimationAction | undefined {
  const actions = group.userData.actions as Record<string, THREE.AnimationAction> | undefined;
  return actions?.[name];
}

function play(group: THREE.Group, name: string, loop: boolean): void {
  if (group.userData.clip === name) return;
  const next = action(group, name);
  if (!next) return;
  const prevName = group.userData.clip as string | undefined;
  const prev = prevName ? action(group, prevName) : undefined;
  next.reset();
  next.enabled = true;
  next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
  next.clampWhenFinished = !loop;
  next.fadeIn(0.1);
  next.play();
  prev?.fadeOut(0.1);
  group.userData.clip = name;
}

export function buildCharacter(sprite: string, team: string): THREE.Group {
  const file = fileFor(sprite);
  const src = loaded.get(file);
  if (!src) throw new Error(`Model ${file} is not loaded`);
  const group = new THREE.Group();
  const model = cloneSkinned(src.scene) as THREE.Group;
  tint(model, team);
  const target = HEIGHT[sprite] ?? 52;
  model.scale.setScalar(target / src.height);
  group.add(model);

  const hero = sprite.startsWith("hero_");
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(hero ? 12 : 9.5, hero ? 15.5 : 12.5, 28),
    new THREE.MeshBasicMaterial({ color: team, side: THREE.DoubleSide, toneMapped: false }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.35;
  group.add(ring);

  const mixer = new THREE.AnimationMixer(model);
  const actions: Record<string, THREE.AnimationAction> = {};
  for (const clip of src.animations) actions[clip.name] = mixer.clipAction(clip);
  group.userData.kind = sprite;
  group.userData.mixer = mixer;
  group.userData.actions = actions;
  group.userData.hp = -1;
  play(group, "Idle", true);
  mixer.update(0);
  return group;
}

export function poseCharacter(group: THREE.Group, dt: number, moving: boolean, hp: number): void {
  const mixer = group.userData.mixer as THREE.AnimationMixer | undefined;
  if (!mixer || group.userData.dying) return;
  const prev = group.userData.hp as number;
  if (prev >= 0 && hp < prev - 0.5) {
    group.userData.hurtUntil = performance.now() + 280;
    play(group, "Hit", false);
  }
  group.userData.hp = hp;
  const hurtUntil = (group.userData.hurtUntil as number | undefined) ?? 0;
  if (performance.now() < hurtUntil) {
    mixer.update(dt);
    return;
  }
  if (group.userData.clip === "Hit") group.userData.clip = "";
  play(group, moving ? "Run" : "Idle", true);
  mixer.update(dt);
}

export function beginDeath(group: THREE.Group): void {
  if (group.userData.dying) return;
  group.userData.dying = true;
  group.userData.clip = "";
  play(group, "Death", false);
}

export function tickCharacter(group: THREE.Group, dt: number): void {
  const mixer = group.userData.mixer as THREE.AnimationMixer | undefined;
  mixer?.update(dt);
}
