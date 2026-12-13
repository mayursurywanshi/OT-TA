import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import console from "node:console";
import process from "node:process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, normalize, resolve } from "node:path";
import { extractFile, listPackage, statFile } from "@electron/asar";

import {
  checkedPaths,
  compiledFileInventory,
  discoverStartupImports,
  exactApplicationAllowlist,
  verifyStartupInventory,
} from "./startup-imports.mjs";

const manifest = JSON.parse(readFileSync("package.json", "utf8"));
const runtimeFiles = new Set([
  "OT-TA.exe",
  "LICENSE.electron.txt",
  "LICENSES.chromium.html",
  "version",
  "chrome_100_percent.pak",
  "chrome_200_percent.pak",
  "resources.pak",
  "snapshot_blob.bin",
  "v8_context_snapshot.bin",
  "icudtl.dat",
  "ffmpeg.dll",
  "electron_wer.dll",
  "d3dcompiler_47.dll",
  "dxcompiler.dll",
  "dxil.dll",
  "libEGL.dll",
  "libGLESv2.dll",
  "vulkan-1.dll",
  "vk_swiftshader.dll",
  "vk_swiftshader_icd.json",
  "resources/app.asar",
]);
const electronSources = [
  "main.js",
  "window.js",
  "preload.cjs",
  "ipc.js",
  "protocol.js",
  "storage.js",
  "smoke-profile.js",
  "smoke.js",
].map((name) => `dist/desktop/backend/src/electron/${name}`);
export const applicationPaths = [
  ...electronSources,
  "dist/desktop/backend/src/electron/printing/preparation.js",
  "dist/desktop/backend/src/electron/printing/native-print.js",
  "dist/desktop/backend/src/electron/printing/offline-pdf.js",
  "dist/desktop/backend/src/electron/printing/pdf-storage.js",
  "dist/desktop/backend/src/electron/printing/saved-document-viewer.js",
  "dist/desktop/backend/src/electron/printing/documents-ipc.js",
  "dist/desktop/backend/src/electron/printing/document-history.js",
  "dist/desktop/backend/src/electron/printing/render-context.js",
  "dist/desktop/backend/src/electron/database.js",
  "dist/desktop/backend/src/electron/ipc/business.js",
  "dist/desktop/backend/src/electron/ipc/business-smoke.js",
  "dist/desktop/backend/src/electron/ipc/common/handler.js",
  "dist/desktop/backend/src/electron/ipc/ot/register/register.ipc.js",
  "dist/desktop/backend/src/electron/ipc/ot/duty-entry/duty.ipc.js",
  "dist/desktop/backend/src/electron/ipc/train/train.ipc.js",
  "dist/desktop/backend/src/electron/ipc/train/station.ipc.js",
  "dist/desktop/backend/src/electron/ipc/train/online-lookup.credential.js",
  "dist/desktop/backend/src/electron/ipc/train/online-lookup.ipc.js",
  "dist/desktop/backend/src/database/connection.js",
  "dist/desktop/backend/src/database/location.js",
  "dist/desktop/backend/src/database/migrations.js",
  "dist/desktop/backend/src/database/migrations/001-initial.js",
  "dist/desktop/backend/src/database/migrations/002-duty-calculation.js",
  "dist/desktop/backend/src/database/migrations/003-printed-documents.js",
  "dist/desktop/backend/src/database/migrations/004-continuous-duty.js",
  "dist/desktop/backend/src/database/migrations/005-manual-train-record.js",
  "dist/desktop/backend/src/modules/ot/common/ot.errors.js",
  "dist/desktop/backend/src/modules/ot/register/register.repository.js",
  "dist/desktop/backend/src/modules/ot/register/register.service.js",
  "dist/desktop/backend/src/modules/ot/duty-entry/duty.repository.js",
  "dist/desktop/backend/src/modules/ot/duty-entry/duty.service.js",
  "dist/desktop/backend/src/modules/ot/duty-entry/duty.calculation.js",
  "dist/desktop/backend/src/modules/ot/calculation/calculate-register.js",
  "dist/desktop/backend/src/modules/ot/calculation/civil-time.js",
  "dist/desktop/backend/src/modules/ot/calculation/daily-allocation.js",
  "dist/desktop/backend/src/modules/ot/calculation/duty-duration.js",
  "dist/desktop/backend/src/modules/ot/calculation/journey-timings.js",
  "dist/desktop/backend/src/modules/ot/calculation/late-memo.js",
  "dist/desktop/backend/src/modules/ot/calculation/progressive.js",
  "dist/desktop/backend/src/modules/ot/calculation/rest-fields.js",
  "dist/desktop/backend/src/modules/ot/calculation/signing.js",
  "dist/desktop/backend/src/modules/ot/calculation/special-duty.js",
  "dist/desktop/backend/src/modules/train/train/train.repository.js",
  "dist/desktop/backend/src/modules/train/train/train.service.js",
  "dist/desktop/backend/src/modules/train/station/station.repository.js",
  "dist/desktop/backend/src/modules/train/station/station.service.js",
  "dist/desktop/backend/src/modules/train/common/lookup.errors.js",
  "dist/desktop/backend/src/modules/train/common/lookup.repository.js",
  "dist/desktop/backend/src/electron/ipc/train/gateway-client.js",
  "dist/desktop/backend/src/modules/train/online-lookup/provider.js",
  "dist/desktop/shared/validations/ot/register.js",
  "dist/desktop/shared/validations/ot/duty-entry.js",
  "dist/desktop/shared/validations/train/common.js",
  "dist/desktop/shared/validations/train/online-lookup.js",
  "dist/desktop/shared/validations/train/station.js",
  "dist/desktop/shared/validations/train/train.js",
  "dist/desktop/backend/src/services/health.js",
  "dist/desktop/shared/constants/application.js",
  "dist/desktop/shared/validations/health.js",
  "dist/frontend/index.html",
  "dist/frontend/assets/indian-railways-logo.png",
];
const isAsset = (name) =>
  /^dist\/frontend\/assets\/[\w-]+\.(js|css)$/.test(name);
const isDependency = (name) =>
  /^node_modules\/zod\/(package\.json|LICENSE|index\.js|v4\/[\w/.-]+\.js)$/.test(
    name,
  );

function fileList(root, directory = "") {
  return readdirSync(join(root, directory)).flatMap((name) => {
    const child = directory ? `${directory}/${name}` : name;
    const info = lstatSync(join(root, child));
    if (info.isDirectory()) {
      assert.ok(
        ["locales", "resources"].includes(child),
        "Unexpected package directory.",
      );
      return fileList(root, child);
    }
    assert.ok(info.isFile(), "Unexpected package filesystem entry.");
    return [child];
  });
}

function readExecutable(file, machines) {
  const bytes = readFileSync(file);
  assert.equal(bytes.toString("ascii", 0, 2), "MZ");
  const offset = bytes.readUInt32LE(0x3c);
  assert.equal(bytes.readUInt32LE(offset), 0x4550);
  const machine = bytes.readUInt16LE(offset + 4);
  assert.ok(machines.includes(machine), "Unexpected PE architecture.");
  const opt = offset + 24;
  const directories = bytes.readUInt16LE(opt) === 0x20b ? 112 : 96;
  return {
    machine: machine === 0x8664 ? "x64" : "x86",
    bytes: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    authenticodeTable: bytes.readUInt32LE(opt + directories + 36) !== 0,
  };
}

export const smokeProfilePath =
  "dist/desktop/backend/src/electron/smoke-profile.js";
export const releaseSmokeProfile = "export function createSmokeProfile() {}\n";
export const smokeOnlyFiles = new Set([
  "dist/desktop/backend/src/electron/smoke.js",
  "dist/desktop/backend/src/electron/ipc/business-smoke.js",
]);

export function verifyStartupConfiguration(root = ".", release = false) {
  const paths = release
    ? applicationPaths.filter((file) => !smokeOnlyFiles.has(file))
    : applicationPaths;
  const allowed = exactApplicationAllowlist(
    readFileSync(join(root, "electron-builder.yml"), "utf8"),
  );
  const allowlist = release
    ? new Set([...allowed].filter((file) => !smokeOnlyFiles.has(file)))
    : allowed;
  const readInput = (path) =>
    release && path === smokeProfilePath
      ? Buffer.from(releaseSmokeProfile)
      : readFileSync(join(root, path));
  const startup = discoverStartupImports(
    compiledFileInventory(root).filter(
      (file) => !release || !smokeOnlyFiles.has(file),
    ),
    (file) => readInput(file).toString("utf8"),
  );
  for (const pkg of startup.external)
    assert.equal(
      pkg,
      "zod",
      `Startup dependency is outside the packaged dependency policy: ${pkg}`,
    );
  verifyStartupInventory(startup, allowlist, paths);
  return { allowlist, startup, paths, readInput };
}

function verifyDirectory(
  root,
  portablePayload,
  { allowlist, startup, paths, readInput },
) {
  const expectedApplicationFiles = new Set(paths);
  const files = fileList(root);
  checkedPaths(files, "package inventory");
  assert.ok(
    files.some((name) => /^locales\/[a-z0-9-]+\.pak$/i.test(name)),
    "Missing Electron locales.",
  );
  for (const name of files) {
    if (portablePayload && name === "resources/elevate.exe") {
      const hash = createHash("sha256")
        .update(readFileSync(join(root, name)))
        .digest("hex");
      assert.equal(
        hash,
        "bb01cf9f5e651ab16804d37a7269db932664989c34d26ccd204038995aa8fad3",
      );
      continue;
    }
    assert.ok(
      runtimeFiles.has(name) || /^locales\/[a-z0-9-]+\.pak$/i.test(name),
      "Unexpected packaged file.",
    );
  }
  for (const required of [
    "OT-TA.exe",
    "icudtl.dat",
    "resources.pak",
    "ffmpeg.dll",
    "resources/app.asar",
  ]) {
    assert.ok(
      files.includes(required),
      `Missing required runtime file: ${required}`,
    );
  }

  const archive = join(root, "resources", "app.asar");
  const archiveFile = (name) => extractFile(archive, normalize(name), false);
  const names = checkedPaths(
    listPackage(archive).map((path) =>
      path.replace(/^[/\\]/, "").replaceAll("\\", "/"),
    ),
    "ASAR inventory",
  );
  const entries = new Set();
  for (const name of names) {
    const entry = statFile(archive, normalize(name), false);
    if ("files" in entry) continue;
    assert.ok(
      !("link" in entry) && !entry.unpacked,
      "Unexpected ASAR link or unpacked file.",
    );
    assert.ok(
      name === "package.json" ||
        expectedApplicationFiles.has(name) ||
        isAsset(name) ||
        isDependency(name),
      "Unexpected file in ASAR.",
    );
    entries.add(name);
    if (name === "package.json") continue;
    const packaged = archiveFile(name);
    const source = readInput(name);
    if (name === "node_modules/zod/package.json") {
      const expected = JSON.parse(source.toString("utf8"));
      for (const key of ["keywords", "bugs", "scripts"]) delete expected[key];
      assert.deepEqual(JSON.parse(packaged.toString("utf8")), expected);
    } else {
      assert.ok(
        packaged.equals(source),
        "Packaged bytes differ from the build input.",
      );
    }
  }
  for (const required of [
    ...expectedApplicationFiles,
    "node_modules/zod/package.json",
    "node_modules/zod/index.js",
  ]) {
    assert.ok(entries.has(required), `Missing required ASAR file: ${required}`);
  }

  const packagedStartup = discoverStartupImports(
    [...entries].filter((name) => name.startsWith("dist/desktop/")),
    (name) => archiveFile(name).toString("utf8"),
  );
  verifyStartupInventory(packagedStartup, allowlist, paths);
  assert.deepEqual(
    packagedStartup,
    startup,
    "Packaged startup imports differ from the verified build",
  );

  const html = archiveFile("dist/frontend/index.html").toString("utf8");
  const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[\w.-]+)"/g)];
  assert.ok(
    assets.some((match) => match[1].endsWith(".js")),
    "Missing compiled renderer entry.",
  );
  assert.ok(
    assets.every((match) => entries.has("dist/frontend" + match[1])),
    "Missing referenced renderer asset.",
  );
  const metadata = JSON.parse(archiveFile("package.json").toString("utf8"));
  const metadataFields = [
    "name",
    "version",
    "main",
    "type",
    "private",
    "engines",
    "dependencies",
  ];
  assert.deepEqual(
    metadata,
    Object.fromEntries(metadataFields.map((key) => [key, manifest[key]])),
  );

  const size = files.reduce(
    (total, name) => total + lstatSync(join(root, name)).size,
    0,
  );
  console.log(
    JSON.stringify({
      directory: root,
      bytes: size,
      asarFiles: entries.size,
      executable: readExecutable(join(root, "OT-TA.exe"), [0x8664]),
    }),
  );
}

if (import.meta.main) {
  const flags = process.argv.slice(2);
  const release = flags.includes("--release");
  const [target, alternate] = flags.filter((flag) => flag !== "--release");
  const configuration = verifyStartupConfiguration(".", release);
  if (target === "--startup-only") {
    console.log(JSON.stringify(configuration.startup, null, 2));
  } else {
    const root = resolve(target ?? "packaging-output/win-unpacked");
    const portablePayload = alternate === "--portable-payload";
    verifyDirectory(root, portablePayload, configuration);
    if (alternate && !portablePayload) {
      const launcher = resolve(alternate);
      assert.equal(dirname(launcher), resolve("packaging-output/portable"));
      console.log(
        JSON.stringify({
          portableLauncher: launcher,
          ...readExecutable(launcher, [0x14c, 0x8664]),
        }),
      );
    }
  }
}
