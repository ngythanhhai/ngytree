/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
import process from "node:process";
const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(() => ({
  plugins: [react(), tailwindcss()],

  build: {
    // The app loads from disk inside Tauri, so bundle size costs no download time. Monaco is the
    // one big chunk (about 2.8 MB) and is already split off and loaded lazily with the file tab.
    chunkSizeWarningLimit: 3000,
    // Never ship sourcemaps: they would hand out the original TypeScript next to the bundle.
    sourcemap: false,
  },

  // Unit tests live in tests/units at the repo root; they import app code through the "@" alias.
  test: {
    include: ["../tests/units/**/*.test.ts"],
    environment: "node",
  },

  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "./src") },
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
