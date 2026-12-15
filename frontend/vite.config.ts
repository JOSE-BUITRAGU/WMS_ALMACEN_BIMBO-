import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  // GitHub Pages sirve este proyecto bajo /wms/. La build que PocketBase
  // continúa sirviendo desde pb_public usa la raíz, por lo que el base path
  // se inyecta únicamente en el workflow de Pages.
  base: process.env.VITE_BASE_PATH || "/",
  plugins: [react()],
  server: {
    proxy: {
      "/api": "http://localhost:8085",
      "/_": "http://localhost:8085",
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
});
