import { execFileSync } from "node:child_process";
import {
  cp,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";
import {
  releaseSmokeProfile,
  smokeOnlyFiles,
  smokeProfilePath,
  verifyStartupConfiguration,
} from "./verify.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const [target, ...options] = process.argv.slice(2);
const release = options.includes("--release");
const args = options.filter((option) => option !== "--release");
if (!["dir", "portable"].includes(target)) {
  throw new Error("Expected a Windows dir or portable target.");
}
verifyStartupConfiguration(root, release);
const require = createRequire(import.meta.url);
const manifest = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
const {
  name,
  version,
  main,
  type,
  private: privatePackage,
  engines,
  dependencies,
} = manifest;
const staged = await mkdtemp(join(root, ".otta-package-app-"));

try {
  await writeFile(
    join(staged, "package.json"),
    JSON.stringify(
      {
        name,
        version,
        main,
        type,
        private: privatePackage,
        engines,
        dependencies,
      },
      null,
      2,
    ) + "\n",
    { flag: "wx" },
  );
  await cp(join(root, "dist"), join(staged, "dist"), { recursive: true });
  if (release) {
    for (const path of smokeOnlyFiles) await rm(join(staged, path));
    await writeFile(join(staged, smokeProfilePath), releaseSmokeProfile);
  }
  await symlink(
    join(root, "node_modules"),
    join(staged, "node_modules"),
    "junction",
  );
  execFileSync(
    process.execPath,
    [
      require.resolve("electron-builder/cli.js"),
      "--config",
      "electron-builder.yml",
      "--win",
      target,
      "--x64",
      "--publish",
      "never",
      ...args,
      `--config.directories.app=${staged}`,
    ],
    { cwd: root, stdio: "inherit" },
  );
} finally {
  await rm(staged, { recursive: true, force: true });
}
