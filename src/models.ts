import * as THREE from "three";

const mats = new Map<string, THREE.MeshStandardMaterial>();

function mat(color: string, metal = 0.12, rough = 0.72): THREE.MeshStandardMaterial {
  const key = `${color}|${metal}|${rough}`;
  let found = mats.get(key);
  if (!found) {
    found = new THREE.MeshStandardMaterial({ color, metalness: metal, roughness: rough });
    mats.set(key, found);
  }
  return found;
}

function mesh(geo: THREE.BufferGeometry, color: string, x: number, y: number, z: number, metal = 0.12): THREE.Mesh {
  const item = new THREE.Mesh(geo, mat(color, metal));
  item.position.set(x, y, z);
  item.castShadow = false;
  return item;
}

function box(w: number, h: number, d: number, color: string, x: number, y: number, z: number, metal = 0.12): THREE.Mesh {
  return mesh(new THREE.BoxGeometry(w, h, d), color, x, y, z, metal);
}

function cyl(rTop: number, rBot: number, h: number, color: string, x: number, y: number, z: number, metal = 0.12): THREE.Mesh {
  return mesh(new THREE.CylinderGeometry(rTop, rBot, h, 8), color, x, y, z, metal);
}

function ball(r: number, color: string, x: number, y: number, z: number, metal = 0.08): THREE.Mesh {
  return mesh(new THREE.SphereGeometry(r, 10, 8), color, x, y, z, metal);
}

function addBody(group: THREE.Group, skin: string, cloth: string, scale: number, team: string): void {
  group.add(cyl(2.1 * scale, 2.4 * scale, 7 * scale, cloth, -2.1 * scale, 4.2 * scale, 0));
  group.add(cyl(2.1 * scale, 2.4 * scale, 7 * scale, cloth, 2.1 * scale, 4.2 * scale, 0));
  group.add(box(8.2 * scale, 9 * scale, 5.2 * scale, cloth, 0, 12 * scale, 0));
  group.add(box(9.2 * scale, 1.4 * scale, 5.6 * scale, team, 0, 10.2 * scale, 0.2));
  group.add(ball(3.3 * scale, skin, 0, 18.4 * scale, 0.2));
  group.add(cyl(1.3 * scale, 1.5 * scale, 7 * scale, skin, -5.4 * scale, 12.2 * scale, 0));
  group.add(cyl(1.3 * scale, 1.5 * scale, 7 * scale, skin, 5.4 * scale, 12.2 * scale, 0));
}

export function buildCharacter(sprite: string, team: string): THREE.Group {
  const group = new THREE.Group();
  const hero = sprite.startsWith("hero_");
  const scale = hero ? 1.18 : sprite === "unit_tauren" ? 1.28 : sprite === "unit_ghoul" ? 0.92 : 1;

  if (sprite === "hero_ember") {
    addBody(group, "#e7c2a0", "#8d1d24", scale, team);
    group.add(cyl(4.6, 5.4, 8, "#6d1218", 0, 8.5, 0));
    group.add(ball(3.6, "#f2f0ea", 0, 18.6, 1.4));
    group.add(cyl(0.45, 0.45, 22, "#6a4a28", 6.2, 14, 1.2));
    group.add(ball(1.7, "#ffb347", 6.2, 25.4, 1.2, 0.05));
  } else if (sprite === "hero_shade") {
    addBody(group, "#d7c4b0", "#2a1840", scale, team);
    group.add(ball(3.8, "#1a1028", 0, 19.2, -0.2));
    group.add(box(1.1, 8, 0.4, "#d9dde6", -6.4, 10, 2.2, 0.7));
    group.add(box(1.1, 8, 0.4, "#d9dde6", 6.4, 10, 2.2, 0.7));
    group.add(box(7, 10, 1.2, "#3a2460", 0, 13, -3.2));
  } else if (sprite === "hero_warden") {
    addBody(group, "#c9a27a", "#2f5a32", scale, team);
    group.add(cyl(0.4, 0.7, 4.5, "#d8c7a0", -2.2, 22.2, 0));
    group.add(cyl(0.4, 0.7, 4.5, "#d8c7a0", 2.2, 22.2, 0));
    group.add(cyl(0.5, 0.5, 20, "#6b4a28", 6.1, 13, 1));
    group.add(ball(1.5, "#8dff9a", 6.1, 23.4, 1));
    group.add(box(8, 11, 1.4, "#1e3d24", 0, 13, -3.1));
  } else if (sprite === "hero_bulwark") {
    addBody(group, "#c4b09a", "#5c6570", scale, team);
    group.add(box(9.4, 8, 6, "#8b949e", 0, 13, 0, 0.55));
    group.add(box(7.2, 9, 1.4, "#c5ced6", -7.2, 12, 1.4, 0.6));
    group.add(box(2.2, 10, 2.2, "#9aa3ad", 7.1, 12, 1, 0.5));
    group.add(box(4.2, 2.2, 3.2, "#d5dde4", 7.1, 17.4, 1, 0.5));
  } else if (sprite === "unit_tauren") {
    addBody(group, "#8a5a32", "#5a3a22", scale, team);
    group.add(cyl(0.7, 1.3, 5, "#efe6d2", -3.4, 23, 0.4));
    group.add(cyl(0.7, 1.3, 5, "#efe6d2", 3.4, 23, 0.4));
    group.add(box(3, 8, 1.2, "#cfd6de", 7.4, 11, 1.2, 0.45));
  } else if (sprite === "unit_ghoul") {
    addBody(group, "#c5d0b0", "#3d4a38", scale, team);
    group.children.forEach((child) => {
      child.rotation.x = 0.35;
    });
    group.add(box(1.2, 5, 0.5, "#e8efe0", -6.2, 9, 2));
    group.add(box(1.2, 5, 0.5, "#e8efe0", 6.2, 9, 2));
  } else if (sprite === "unit_grunt") {
    addBody(group, "#6f8f45", "#4a3424", scale, team);
    group.add(box(1.4, 9, 1.4, "#8a6232", 6.6, 12, 1));
    group.add(box(4.5, 2.4, 1.2, "#b7c0c8", 6.6, 16.6, 1, 0.5));
  } else if (sprite === "unit_archer" || sprite === "unit_dryad") {
    const skin = sprite === "unit_dryad" ? "#d7c4a4" : "#e0c2a0";
    const cloth = sprite === "unit_dryad" ? "#3d6b45" : "#3d5a38";
    addBody(group, skin, cloth, scale, team);
    if (sprite === "unit_dryad") {
      group.add(cyl(0.35, 0.6, 4, "#e6d3a4", -2, 22, 0));
      group.add(cyl(0.35, 0.6, 4, "#e6d3a4", 2, 22, 0));
    }
    const bow = new THREE.Mesh(new THREE.TorusGeometry(4.2, 0.35, 6, 12, Math.PI), mat("#6b4a28"));
    bow.position.set(6.4, 13, 1);
    bow.rotation.y = Math.PI / 2;
    group.add(bow);
  } else if (sprite === "unit_rifle") {
    addBody(group, "#e0c2a0", "#3d4c6b", scale, team);
    group.add(box(1.2, 1.2, 10, "#4a4038", 6.2, 13, 3, 0.4));
  } else if (sprite === "unit_knight") {
    addBody(group, "#d7c4b0", "#8b949e", scale, team);
    group.add(box(8.6, 8, 5.6, "#c5ced6", 0, 13, 0, 0.55));
    group.add(box(1.2, 11, 0.5, "#e6edf2", 6.8, 12, 1.4, 0.7));
    group.add(box(5.4, 7, 1.1, "#d5dde4", -6.6, 12, 1.2, 0.55));
  } else {
    addBody(group, "#e0c2a0", "#6d7884", scale, team);
    group.add(box(1.1, 10, 0.45, "#e6edf2", 6.6, 12, 1.3, 0.7));
    group.add(box(5.2, 6.6, 1.1, "#3d6ea8", -6.5, 12, 1.2, 0.4));
  }

  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(hero ? 7.5 : 6, 16),
    new THREE.MeshBasicMaterial({ color: "#000000", transparent: true, opacity: 0.28 }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.15;
  group.add(shadow);
  group.scale.setScalar(hero ? 3.15 : 2.75);
  group.userData.kind = sprite;
  return group;
}
