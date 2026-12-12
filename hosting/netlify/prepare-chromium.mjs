import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const directory = fileURLToPath(
  new URL("../../dist/hosted-runtime/", import.meta.url),
);
const archive = join(directory, "chrome-headless-shell-linux64.zip");
const releaseUrl =
  "https://storage.googleapis.com/chrome-for-testing-public/159.0.8154.59/linux64/chrome-headless-shell-linux64.zip";
const expectedHash =
  "175781202ddace36fc99c5f7ea3d610bb43a6e0bebe318ac61fd4480b0d3f693";
const expectedLength = 131_910_365;

async function verified(file) {
  const digest = createHash("sha256");
  for await (const bytes of createReadStream(file)) digest.update(bytes);
  return digest.digest("hex") === expectedHash;
}

await mkdir(directory, { recursive: true });
if (!(await verified(archive).catch(() => false))) {
  const temporary = await mkdtemp(join(directory, "download-"));
  const file = join(temporary, "runtime.zip");
  try {
    const response = await fetch(releaseUrl, {
      redirect: "error",
      signal: AbortSignal.timeout(120_000),
    });
    if (!response.ok || !response.body)
      throw Error("Official Chrome Headless Shell download failed.");
    let total = 0;
    await pipeline(
      Readable.fromWeb(response.body),
      async function* (chunks) {
        for await (const chunk of chunks) {
          total += chunk.length;
          if (total > expectedLength)
            throw Error("Unexpected Chromium archive length.");
          yield chunk;
        }
      },
      createWriteStream(file, { flags: "wx", mode: 0o600 }),
    );
    if (total !== expectedLength || !(await verified(file)))
      throw Error("Official Chrome Headless Shell checksum mismatch.");
    await rename(file, archive);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}
const staging = await mkdtemp(join(directory, "extract-"));
try {
  const packed = join(staging, "chrome-headless-shell-linux64.tar.gz");
  execFileSync("unzip", ["-q", archive, "-d", staging]);
  execFileSync(
    "tar",
    ["-czf", packed, "-C", staging, "chrome-headless-shell-linux64"],
    {
      env: { ...process.env, COPYFILE_DISABLE: "1" },
    },
  );
  await rename(packed, join(directory, "chrome-headless-shell-linux64.tar.gz"));
} finally {
  await rm(staging, { recursive: true, force: true });
}
console.log("Verified and packed pinned Linux Chrome Headless Shell.");
