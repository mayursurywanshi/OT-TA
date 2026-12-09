import { constants, type Stats } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { extname, isAbsolute, resolve } from "node:path";

const limit = 4096;
type Picker = () => Promise<string | null>;

function sameFile(expected: Stats, entry: Stats) {
  return (
    entry.isFile() &&
    entry.nlink === 1 &&
    entry.dev === expected.dev &&
    entry.ino === expected.ino &&
    entry.size === expected.size &&
    entry.mtimeMs === expected.mtimeMs &&
    entry.ctimeMs === expected.ctimeMs
  );
}

async function readCredential(path: string) {
  if (
    !isAbsolute(path) ||
    ![".key", ".txt"].includes(extname(path).toLowerCase())
  )
    return null;
  const physical = await realpath(path);
  if (
    process.platform === "win32" &&
    resolve(path).toLowerCase() !== resolve(physical).toLowerCase()
  ) {
    return null;
  }
  const before = await lstat(path);
  if (
    !before.isFile() ||
    before.nlink !== 1 ||
    before.size < 1 ||
    before.size > limit
  )
    return null;
  const handle = await open(
    path,
    constants.O_RDONLY |
      (constants.O_NOFOLLOW ?? 0) |
      (constants.O_NONBLOCK ?? 0),
  );
  const bytes = Buffer.alloc(limit + 1);
  try {
    const file = await handle.stat();
    const current = await lstat(path);
    if (!sameFile(before, file) || !sameFile(before, current)) return null;
    let size = 0;
    while (size <= limit) {
      const { bytesRead } = await handle.read(
        bytes,
        size,
        bytes.length - size,
        size,
      );
      if (!bytesRead) break;
      size += bytesRead;
    }
    const after = await handle.stat();
    if (
      size !== file.size ||
      !sameFile(file, after) ||
      !sameFile(file, await lstat(path)) ||
      (await realpath(path)) !== physical
    )
      return null;
    const key = bytes
      .subarray(0, size)
      .toString("utf8")
      .replace(/\r?\n$/, "");
    return /^[A-Za-z0-9_-]{16,256}$/.test(key) ? key : null;
  } finally {
    bytes.fill(0);
    await handle.close();
  }
}

export function createCredentialSession(
  pick: Picker,
  accepts: (key: string) => boolean = () => true,
) {
  let key: string | null = null;
  let epoch = 0;
  let selecting = false;
  let lifetime = new AbortController();
  const status = () => ({ configured: key !== null });
  function replace(next: string | null) {
    epoch++;
    lifetime.abort();
    lifetime = new AbortController();
    key = next;
  }
  return {
    status,
    clear() {
      replace(null);
      return status();
    },
    current() {
      return key === null ? null : { key, signal: lifetime.signal };
    },
    async select() {
      if (selecting) return status();
      selecting = true;
      const started = epoch;
      try {
        const path = await pick();
        if (!path || epoch !== started) return status();
        const candidate = await readCredential(path);
        if (candidate && accepts(candidate) && epoch === started)
          replace(candidate);
      } catch {
        // Keep the current session on invalid input, and never return filesystem errors.
      } finally {
        selecting = false;
      }
      return status();
    },
  };
}
