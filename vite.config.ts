import { createReadStream, existsSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { defineConfig, type Plugin } from "vite";
import { assetMounts, copyGameAssets } from "./scripts/game-assets.mjs";

const mime: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".glb": "model/gltf-binary",
  ".txt": "text/plain",
};

function gameAssets(): Plugin {
  return {
    name: "game-assets",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url?.split("?")[0] || "";
        const mount = assetMounts.find((item) => url === item.url || url.startsWith(`${item.url}/`));
        if (!mount) {
          next();
          return;
        }
        const rel = url.slice(mount.url.length).replace(/^\/+/, "");
        const file = normalize(join(mount.dir, rel));
        if (!file.startsWith(mount.dir) || !existsSync(file) || !statSync(file).isFile()) {
          next();
          return;
        }
        res.setHeader("content-type", mime[extname(file)] || "application/octet-stream");
        createReadStream(file).pipe(res);
      });
    },
    closeBundle() {
      copyGameAssets();
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [gameAssets()],
  server: {
    host: "127.0.0.1",
    port: 43173,
    proxy: {
      "/ws": {
        target: "ws://127.0.0.1:43174",
        ws: true,
      },
      "/cannon-ws": {
        target: "ws://127.0.0.1:43174",
        ws: true,
      },
    },
  },
  build: {
    target: "es2020",
    rollupOptions: {
      input: {
        main: "index.html",
        footmen: "footmen.html",
        cannon: "cannon.html",
      },
    },
  },
});
