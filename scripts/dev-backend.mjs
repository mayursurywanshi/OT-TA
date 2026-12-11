import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";

// Set the workspace before the server reads application settings from .env.
if (process.env.OTTA_NATIVE_WORKSPACE === undefined) {
  const workspace = join(realpathSync(process.cwd()), ".otta-dev");
  mkdirSync(workspace, { recursive: true, mode: 0o700 });
  if (!lstatSync(workspace).isDirectory()) {
    throw new Error(".otta-dev must be a real directory.");
  }
  process.env.OTTA_NATIVE_WORKSPACE = workspace;
}

await import("../backend/src/server.ts");
