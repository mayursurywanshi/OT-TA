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
      fs: {
        // The browser needs shared code and draft calculations, not the workspace.
        allow: [
          "./frontend",
          "./shared",
          "./backend/src/modules/ot/calculation",
          "./node_modules",
        ].map((directory) =>
          fileURLToPath(new URL(directory, import.meta.url)),
        ),
        deny: [
          ".env",
          ".env.*",
          "*.{crt,pem,key,p12,pfx,cer,der}",
          ".npmrc",
          ".yarnrc.yml",
          "**/.git/**",
          "**/.otta-dev/**",
          "**/.runtime/**",
          "**/packaging-output/**",
          "*.{db,db3,sqlite,sqlite3}{,-*}",
          "*.{pdf,PDF}",
        ],
      },
      proxy: {
        "^/api(?:/|$)": {
          target: `http://${config.BACKEND_HOST}:${config.BACKEND_PORT}`,
        },
      },
    },
  };
});
