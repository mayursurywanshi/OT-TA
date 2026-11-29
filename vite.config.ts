import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { loadEnvironment } from "./backend/src/config/environment.js";

export default defineConfig(({ command }) => {
  const config = command === "serve" ? loadEnvironment() : undefined;
  return {
    root: fileURLToPath(new URL("./frontend", import.meta.url)),
    plugins: [react()],
    envDir: false,
    envPrefix: [],
    build: {
      outDir: "../dist/frontend",
      emptyOutDir: true,
    },
    server: config && {
      host: config.LISTEN_HOST,
      port: config.FRONTEND_PORT,
      strictPort: true,
      proxy: {
        "^/api(?:/|$)": {
          target: `http://${config.BACKEND_HOST}:${config.BACKEND_PORT}`,
        },
      },
    },
  };
});
