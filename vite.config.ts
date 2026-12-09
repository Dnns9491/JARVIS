import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

const BACKEND_PORT = process.env.PORT || "8787";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@picovoice/porcupine-web": path.resolve(
        __dirname,
        "node_modules/@picovoice/porcupine-web/dist/esm/index.js"
      ),
      "@picovoice/web-voice-processor": path.resolve(
        __dirname,
        "node_modules/@picovoice/web-voice-processor/dist/esm/index.js"
      ),
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: `http://localhost:${BACKEND_PORT}`,
        changeOrigin: true,
      },
      "/realtime-relay": {
        target: `ws://localhost:${BACKEND_PORT}`,
        ws: true,
      },
    },
  },
});
