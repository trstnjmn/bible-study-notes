// vitest/config erweitert Vites defineConfig um den test-Abschnitt.
import { defineConfig } from "vitest/config";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { readFileSync } from "node:fs";

// App-Version zur Build-Zeit aus package.json injizieren (Versions-Bug
// Dez 2026: src/lib/version.ts hardcodet eine Literal-Version und lief
// so dauerhaft mit falschem Stand davon). `__APP_VERSION__` wird in
// src/lib/version.ts deklariert; der Define greift für Build,
// Dev-Server und Vitest, weil alle denselben Vite-Konfig-Block nutzen.
const pkg = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf8"),
) as { version: string };

// Tauri expects a fixed dev server port and no clear screen on reload.
export default defineConfig({
  plugins: [svelte()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  resolve: {
    // jsdom-Tests: Svelte-Client-Build erzwingen. Ohne "browser"-Condition
    // löst `svelte` über das "default"-Export auf den Server-Build auf
    // (mount() wirft dann "lifecycle_function_unavailable").
    conditions: ["browser"],
  },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
  },
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 1500,
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test-setup.ts"],
    include: ["src/**/*.test.ts"],
  },
});