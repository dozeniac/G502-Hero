// Builds the two pages Tauri loads: the settings window and the switch popup.
import { defineConfig } from "vite";
import { resolve } from "node:path";

/** Port Tauri's devUrl points at (app/tauri.conf.json). */
const DEV_PORT = 1420;

export default defineConfig({
  clearScreen: false,
  server: { port: DEV_PORT, strictPort: true },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    // WebView2 is current Chromium: top-level await and modern syntax are fine.
    target: "es2022",
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, "index.html"),
        popup: resolve(import.meta.dirname, "popup.html"),
      },
    },
  },
  css: { preprocessorOptions: { scss: { api: "modern-compiler" } } },
});
