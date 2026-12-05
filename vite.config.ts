// SPDX-License-Identifier: LicenseRef-Proprietary
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// Tauri serves the dev build on a fixed port and expects the env prefix below.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  envPrefix: ["VITE_", "TAURI_ENV_"],
  build: { target: "es2022", sourcemap: true },
  test: { environment: "jsdom", setupFiles: ["src/test-setup.ts"] },
});
