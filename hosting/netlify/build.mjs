import react from "@vitejs/plugin-react";
import { build } from "vite";
import { copyFile, lstat, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const frontend = fileURLToPath(new URL("../../frontend/", import.meta.url));
const output = fileURLToPath(new URL("../../dist/hosted-web", import.meta.url));
const logo = "indian-railways-logo.png";
const logoPath = join(frontend, "public", "assets", logo);

if (!(await lstat(logoPath)).isFile())
  throw new Error("The approved logo must be a regular file.");

await build({
  configFile: false,
  root: frontend,
  envDir: false,
  envPrefix: [],
  plugins: [react()],
  resolve: {
    alias: [
      {
        find: /^(?:.*\/)?web-print-output\.js$/,
        replacement: fileURLToPath(
          new URL("./hosted-print-output.ts", import.meta.url),
        ),
      },
    ],
  },
  publicDir: false,
  build: { outDir: output, emptyOutDir: true, sourcemap: false },
});

const topLevel = (await readdir(output)).sort();
if (topLevel.join(",") !== "assets,index.html")
  throw new Error("Unexpected hosted publish structure.");

const assets = join(output, "assets");
for (const asset of await readdir(assets, { withFileTypes: true })) {
  if (!asset.isFile() || !/^[\w-]+-[\w-]+\.(js|css)$/.test(asset.name))
    throw new Error("Unexpected hosted publish asset.");
  const content = await readFile(join(assets, asset.name));
  if (
    content.includes(Buffer.from("SQLite format 3\0")) ||
    content.subarray(0, 5).toString() === "%PDF-"
  )
    throw new Error("A private document format appeared in the hosted output.");
}

await copyFile(logoPath, join(assets, logo));
