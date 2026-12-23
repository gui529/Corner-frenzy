import * as THREE from "three";

const mats = new Map<string, THREE.MeshLambertMaterial>();

function mat(color: string): THREE.MeshLambertMaterial {
  let found = mats.get(color);
  if (!found) {
    found = new THREE.MeshLambertMaterial({ color });
    mats.set(color, found);
  }
  return found;
}

function mesh(geo: THREE.BufferGeometry, color: string, x: number, y: number, z: number): THREE.Mesh {
  const item = new THREE.Mesh(geo, mat(color));
  item.position.set(x, y, z);
  return item;
}

function box(w: number, h: number, d: number, color: string, x: number, y: number, z: number): THREE.Mesh {
  return mesh(new THREE.BoxGeometry(w, h, d), color, x, y, z);
}

function cyl(rTop: number, rBot: number, h: number, color: string, x: number, y: number, z: number, sides = 8): THREE.Mesh {
  return mesh(new THREE.CylinderGeometry(rTop, rBot, h, sides), color, x, y, z);
}

function ball(r: number, color: string, x: number, y: number, z: number): THREE.Mesh {
  return mesh(new THREE.SphereGeometry(r, 10, 8), color, x, y, z);
}

function cone(r: number, h: number, color: string, x: number, y: number, z: number): THREE.Mesh {
  return mesh(new THREE.ConeGeometry(r, h, 8), color, x, y, z);
}

function addLegs(group: THREE.Group, color: string, spread: number, thick: number, tall: number): void {
  group.add(cyl(thick * 0.85, thick, tall, color, -spread, tall / 2, 0));
  group.add(cyl(thick * 0.85, thick, tall, color, spread, tall / 2, 0));
  group.add(box(thick * 2.1, thick * 0.7, thick * 2.6, "#2a2118", -spread, thick * 0.35, 0.4));
  group.add(box(thick * 2.1, thick * 0.7, thick * 2.6, "#2a2118", spread, thick * 0.35, 0.4));
}

function addArms(group: THREE.Group, color: string, y: number, reach: number, thick: number): void {
  const left = cyl(thick * 0.8, thick, reach, color, -reach * 0.15, y, 0);
  left.rotation.z = 0.85;
  const right = cyl(thick * 0.8, thick, reach, color, reach * 0.15, y, 0);
  right.rotation.z = -0.85;
  group.add(left, right);
  group.add(ball(thick * 1.15, color, -reach * 0.72, y - reach * 0.28, 0.4));
  group.add(ball(thick * 1.15, color, reach * 0.72, y - reach * 0.28, 0.4));
}

function addPauldrons(group: THREE.Group, color: string, y: number, span: number, size: number): void {
  group.add(ball(size, color, -span, y, 0));
  group.add(ball(size, color, span, y, 0));
  group.add(box(size * 1.3, size * 0.7, size * 1.5, color, -span, y - size * 0.2, 0));
  group.add(box(size * 1.3, size * 0.7, size * 1.5, color, span, y - size * 0.2, 0));
}

function sword(group: THREE.Group, x: number, y: number, len: number): void {
  const side = x < 0 ? -1 : 1;
  const reach = Math.abs(x) + 1.4;
  group.add(box(0.85, len, 0.34, "#e7eef5", side * reach, y + 1.2, 2.2));
  group.add(box(3.1, 0.55, 0.55, "#c6a15a", side * reach, y - len * 0.28, 2.2));
  group.add(cyl(0.32, 0.32, 1.8, "#5a3a22", side * reach, y - len * 0.42, 2.2));
}

function shield(group: THREE.Group, x: number, y: number, team: string, tall: number): void {
  const side = x < 0 ? -1 : 1;
  const reach = Math.abs(x) + 1.6;
  group.add(box(tall * 0.78, tall * 1.15, 0.7, team, side * reach, y, 2.4));
  group.add(box(tall * 0.4, tall * 0.5, 0.85, "#d7c27a", side * reach, y + 0.3, 2.7));
}

function staff(group: THREE.Group, x: number, glow: string): void {
  group.add(cyl(0.38, 0.48, 20, "#6a4528", x, 12, 1.4));
  group.add(ball(1.7, glow, x, 22.6, 1.4));
  group.add(cone(1.1, 2.2, "#f0d48a", x, 24.6, 1.4));
}

export function buildCharacter(sprite: string, team: string): THREE.Group {
  const group = new THREE.Group();
  const hero = sprite.startsWith("hero_");

  if (sprite === "hero_ember") {
    addLegs(group, "#6d1c24", 2.2, 1.7, 6.5);
    group.add(cyl(5.6, 7.2, 9, "#8d1d24", 0, 10.2, 0, 10));
    group.add(box(8.4, 7.5, 5.4, "#a3262c", 0, 15.2, 0));
    group.add(box(9.2, 1.6, 5.8, team, 0, 13.2, 0.3));
    addPauldrons(group, "#d7b15a", 17.4, 5.6, 2.3);
    addArms(group, "#e7c2a0", 15.2, 7.2, 1.5);
    group.add(ball(3.1, "#e7c2a0", 0, 20.2, 0.3));
    group.add(ball(2.6, "#f4f1ea", 0, 18.6, 1.8));
    group.add(cone(3.4, 6.2, "#6d1c24", 0, 24.2, 0));
    group.add(cyl(3.6, 3.6, 0.7, "#d7b15a", 0, 21.4, 0));
    staff(group, 7.2, "#ffb347");
  } else if (sprite === "hero_shade") {
    addLegs(group, "#1a1224", 1.8, 1.4, 7);
    group.add(box(7.2, 8.5, 4.4, "#2a1840", 0, 13.2, 0));
    group.add(box(8.4, 11, 1.6, "#3a2460", 0, 13.5, -2.8));
    group.add(box(8, 1.3, 4.8, team, 0, 11.4, 0.2));
    addArms(group, "#d7c4b0", 14.4, 6.6, 1.25);
    group.add(ball(2.8, "#d7c4b0", 0, 19.4, 0.2));
    group.add(ball(3.3, "#140e1c", 0, 20.2, -0.2));
    group.add(cone(2.6, 3.4, "#140e1c", 0, 22.6, -0.4));
    sword(group, -6.6, 11.5, 8);
    sword(group, 6.6, 11.5, 8);
  } else if (sprite === "hero_warden") {
    addLegs(group, "#243820", 2, 1.6, 6.8);
    group.add(cyl(4.8, 6.2, 8.5, "#2f5a32", 0, 10.4, 0, 10));
    group.add(box(8, 7.2, 5, "#3d6b3a", 0, 15, 0));
    group.add(box(8.8, 1.4, 5.4, team, 0, 13, 0.2));
    addPauldrons(group, "#6b8f45", 17.2, 5.4, 2.1);
    addArms(group, "#c9a27a", 15, 7, 1.45);
    group.add(ball(3, "#c9a27a", 0, 20, 0.3));
    group.add(cyl(0.45, 0.8, 5.2, "#efe2b8", -2.3, 23.4, -0.2));
    group.add(cyl(0.45, 0.8, 5.2, "#efe2b8", 2.3, 23.4, -0.2));
    group.add(box(7.4, 10, 1.4, "#1e3d24", 0, 14, -3));
    staff(group, 7, "#8dff9a");
  } else if (sprite === "hero_bulwark") {
    addLegs(group, "#4d5560", 2.6, 2.2, 6.2);
    group.add(box(10.5, 9, 7, "#6d7682", 0, 13.2, 0));
    group.add(box(11.2, 1.8, 7.4, team, 0, 11.2, 0.3));
    addPauldrons(group, "#c5ced6", 17.6, 6.6, 3.1);
    addArms(group, "#c4b09a", 14.6, 8, 1.9);
    group.add(ball(3.2, "#c4b09a", 0, 20.2, 0.4));
    group.add(box(5.2, 2.2, 3.4, "#c4b09a", 0, 18.2, 1.6));
    group.add(cyl(3.3, 3.6, 2.4, "#8b949e", 0, 22.2, 0));
    group.add(box(1.2, 2.8, 3.2, "#d7b15a", 0, 23.6, 0.4));
    shield(group, -8.2, 12.5, "#c5ced6", 9);
    group.add(cyl(0.7, 0.8, 12, "#5a3a22", 8, 13, 1.2));
    group.add(box(4.6, 2.6, 3.2, "#9aa3ad", 8, 19.2, 1.2));
  } else if (sprite === "unit_tauren") {
    addLegs(group, "#5a3a22", 3, 2.4, 6.4);
    group.add(box(12, 10, 8, "#6b4428", 0, 13.4, 0));
    group.add(box(12.6, 1.8, 8.4, team, 0, 11.2, 0.3));
    addPauldrons(group, "#8a5a32", 18, 7.2, 3.2);
    addArms(group, "#8a5a32", 15, 8.4, 2.1);
    group.add(ball(3.6, "#8a5a32", 0, 20.6, 0.6));
    group.add(cyl(0.7, 1.4, 5.4, "#efe6d2", -3.6, 23.6, 0.2));
    group.add(cyl(0.7, 1.4, 5.4, "#efe6d2", 3.6, 23.6, 0.2));
    group.add(box(2.2, 1.4, 2.4, "#efe6d2", 0, 19.2, 2.4));
    group.add(cyl(0.8, 0.9, 13, "#5a3a22", 8.2, 13, 1.2));
    group.add(box(5.2, 3.2, 1.6, "#cfd6de", 8.2, 19.4, 1.2));
  } else if (sprite === "unit_ghoul") {
    addLegs(group, "#3d4a38", 2.2, 1.5, 5.2);
    const torso = box(8.4, 7.2, 5, "#4a5640", 0, 11.2, 1.2);
    torso.rotation.x = 0.45;
    group.add(torso);
    group.add(box(8.8, 1.2, 5.2, team, 0, 9.6, 1.4));
    addArms(group, "#c5d0b0", 12.4, 7.4, 1.3);
    group.add(ball(2.7, "#c5d0b0", 0, 16.4, 2.2));
    group.add(box(1.1, 4.6, 0.45, "#e8efe0", -6.4, 8.2, 2.4));
    group.add(box(1.1, 4.6, 0.45, "#e8efe0", 6.4, 8.2, 2.4));
  } else if (sprite === "unit_grunt") {
    addLegs(group, "#3d4a28", 2.5, 2.1, 5.8);
    const torso = box(10.2, 8.4, 6.4, "#4a3424", 0, 12.2, 0.6);
    torso.rotation.x = 0.28;
    group.add(torso);
    group.add(box(10.6, 1.6, 6.6, team, 0, 10.4, 0.8));
    addPauldrons(group, "#6f8f45", 16.4, 6.4, 3);
    addArms(group, "#6f8f45", 13.6, 8, 2);
    group.add(ball(3.1, "#6f8f45", 0, 18.6, 1.4));
    group.add(cone(0.55, 1.8, "#efe6d2", -1.3, 17.4, 2.6));
    group.add(cone(0.55, 1.8, "#efe6d2", 1.3, 17.4, 2.6));
    group.add(cyl(0.7, 0.8, 11, "#6a4528", 7.6, 12.5, 1.4));
    group.add(box(5.4, 2.8, 1.3, "#c5ced6", 7.6, 18.2, 1.4));
  } else if (sprite === "unit_archer" || sprite === "unit_dryad") {
    const skin = sprite === "unit_dryad" ? "#d7c4a4" : "#e0c2a0";
    const cloth = sprite === "unit_dryad" ? "#2f5a38" : "#3d5a38";
    addLegs(group, cloth, 1.8, 1.4, 6.6);
    group.add(box(7.2, 7.6, 4.4, cloth, 0, 12.6, 0));
    group.add(box(7.8, 1.3, 4.8, team, 0, 10.8, 0.2));
    addPauldrons(group, sprite === "unit_dryad" ? "#6b8f45" : "#6a7a45", 16.2, 4.6, 1.8);
    addArms(group, skin, 14, 6.4, 1.2);
    group.add(ball(2.7, skin, 0, 18.6, 0.2));
    group.add(cone(2.8, 3.2, cloth, 0, 21.2, -0.2));
    if (sprite === "unit_dryad") {
      group.add(cyl(0.35, 0.65, 4.2, "#efe2b8", -2, 22.2, 0));
      group.add(cyl(0.35, 0.65, 4.2, "#efe2b8", 2, 22.2, 0));
    }
    const bow = new THREE.Mesh(new THREE.TorusGeometry(4.6, 0.38, 6, 14, Math.PI), mat("#6b4a28"));
    bow.position.set(6.6, 13.2, 1.2);
    bow.rotation.y = Math.PI / 2;
    group.add(bow);
    group.add(box(1.4, 5.5, 1.4, "#5a3a22", -4.6, 14.5, -1.6));
  } else if (sprite === "unit_rifle") {
    addLegs(group, "#2c3a58", 2, 1.6, 6.4);
    group.add(box(8, 8, 5, "#3d4c6b", 0, 12.8, 0));
    group.add(box(8.6, 1.4, 5.4, team, 0, 11, 0.2));
    addPauldrons(group, "#8b949e", 16.6, 5, 2);
    addArms(group, "#e0c2a0", 14.2, 6.6, 1.3);
    group.add(ball(2.8, "#e0c2a0", 0, 19, 0.2));
    group.add(cyl(2.6, 2.8, 1.5, "#3d4c6b", 0, 21.2, 0));
    group.add(box(3.6, 0.5, 3.2, team, 0, 21.8, 0.8));
    group.add(box(1.1, 1.1, 12, "#4a4038", 6.4, 13.4, 4.2));
    group.add(box(1.6, 1.6, 2.2, "#8b949e", 6.4, 13.4, 9.4));
  } else if (sprite === "unit_knight") {
    addLegs(group, "#5c6570", 2.3, 1.9, 6.4);
    group.add(box(9.4, 8.6, 6.2, "#8b949e", 0, 13.2, 0));
    group.add(box(10, 1.6, 6.6, team, 0, 11.2, 0.3));
    addPauldrons(group, "#d5dde4", 17.4, 5.8, 2.6);
    addArms(group, "#c5ced6", 14.6, 7.2, 1.6);
    group.add(ball(2.9, "#d7c4b0", 0, 19.6, 0.3));
    group.add(box(4.4, 2, 2.6, "#d7c4b0", 0, 18, 1.5));
    group.add(cyl(3, 3.3, 2.6, "#c5ced6", 0, 21.4, 0));
    group.add(box(0.8, 3.4, 1.6, team, 0, 23.6, -0.4));
    sword(group, 7.2, 13.2, 12);
    shield(group, -7.2, 12.4, team, 7.4);
  } else {
    addLegs(group, "#4d5560", 2.1, 1.7, 6.2);
    group.add(box(8.6, 8.2, 5.6, "#6d7884", 0, 12.8, 0));
    group.add(box(9.2, 1.5, 6, team, 0, 11, 0.25));
    addPauldrons(group, "#c5ced6", 16.8, 5.4, 2.4);
    addArms(group, "#e0c2a0", 14.2, 6.8, 1.45);
    group.add(ball(2.8, "#e0c2a0", 0, 19.2, 0.25));
    group.add(cyl(2.9, 3.2, 2.5, "#8b949e", 0, 21.2, 0));
    group.add(box(0.7, 3.6, 1.2, team, 0, 23.4, -0.2));
    sword(group, 6.8, 12.6, 10);
    shield(group, -6.8, 12.2, team, 7);
  }

  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(hero ? 8 : 6.4, 16),
    new THREE.MeshBasicMaterial({ color: "#000000", transparent: true, opacity: 0.3 }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.15;
  group.add(shadow);
  group.scale.setScalar(hero ? 2.95 : 2.8);
  group.userData.kind = sprite;
  return group;
}
