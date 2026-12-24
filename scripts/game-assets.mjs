import { cpSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const dist = join(root, "dist");

export const assetMounts = [
  { url: "/sprites", dir: join(root, "games/footmen-frenzy/public/sprites") },
  { url: "/models/gobkit", dir: join(root, "games/footmen-frenzy/public/gobkit") },
  { url: "/models/kenney-pirate", dir: join(root, "games/cannon-shootout/public/models/kenney-pirate") },
];

export function copyGameAssets(target = dist) {
  for (const mount of assetMounts) {
    const dest = join(target, mount.url.slice(1));
    mkdirSync(dest, { recursive: true });
    if (existsSync(mount.dir)) cpSync(mount.dir, dest, { recursive: true });
  }
}

if (process.argv[1] && process.argv[1].endsWith("game-assets.mjs")) copyGameAssets();
