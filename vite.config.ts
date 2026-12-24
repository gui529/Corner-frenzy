import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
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
        cannon: "cannon.html",
      },
    },
  },
});
