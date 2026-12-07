import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { nodePolyfills } from "vite-plugin-node-polyfills";

// base "./" so the static build works from any path (GitHub Pages project site).
export default defineConfig({
  base: "./",
  plugins: [react(), nodePolyfills({ include: ["buffer", "crypto", "stream", "util"] })],
});
