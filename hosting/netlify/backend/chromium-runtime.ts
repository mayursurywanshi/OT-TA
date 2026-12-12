import { chmod, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createReadStream } from "node:fs";
import { createGunzip } from "node:zlib";
import { pipeline } from "node:stream/promises";
import { unpackTar } from "modern-tar/fs";
import { renderHostedPdf } from "./render-pdf.js";
import type { HostedRenderer } from "./pdf-output.js";

let unpacked: Promise<string> | undefined;

async function unpackExecutable() {
  const directory = await mkdtemp(join(tmpdir(), "otta-hosted-chromium-"));
  try {
    await pipeline(
      createReadStream(
        resolve("dist/hosted-runtime/chrome-headless-shell-linux64.tar.gz"),
      ),
      createGunzip(),
      unpackTar(directory),
    );
    const executable = join(
      directory,
      "chrome-headless-shell-linux64",
      "chrome-headless-shell",
    );
    await chmod(executable, 0o700);
    return executable;
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}

export const renderInNetlify: HostedRenderer = async (snapshot, signal) => {
  if (process.platform !== "linux" || process.arch !== "x64")
    throw Error("The packaged Chromium requires a Linux x64 runtime.");
  unpacked ??= unpackExecutable().catch((error) => {
    unpacked = undefined;
    throw error;
  });
  const executablePath = await unpacked;
  signal.throwIfAborted();
  return renderHostedPdf(
    snapshot,
    {
      executablePath,
      directory: resolve("dist/hosted-web"),
      // Lambda provides the outer isolation boundary. This browser only
      // receives the packaged print UI and one validated register snapshot.
      args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
    },
    signal,
  );
};
