import { gatewayTokenPattern } from "../../../../../shared/validations/train/online-lookup.js";
import { randomUUID } from "node:crypto";
import {
  constants,
  copyFileSync,
  lstatSync,
  mkdirSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
  type Stats,
} from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { extname, isAbsolute, join, resolve } from "node:path";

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

async function readPrivateFile(path: string, consume: (bytes: Buffer) => void) {
  if (!isAbsolute(path)) return;
  const physical = await realpath(path);
  if (
    process.platform === "win32" &&
    resolve(path).toLowerCase() !== resolve(physical).toLowerCase()
  ) {
    return;
  }
  const before = await lstat(path);
  if (
    !before.isFile() ||
    before.nlink !== 1 ||
    before.size < 1 ||
    before.size > limit
  )
    return;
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
    if (!sameFile(before, file) || !sameFile(before, current)) return;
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
      return;
    consume(bytes.subarray(0, size));
  } finally {
    bytes.fill(0);
    await handle.close();
  }
}

type Sealer = {
  isAsyncEncryptionAvailable(): Promise<boolean>;
  encryptStringAsync(value: string): Promise<Buffer>;
  decryptStringAsync(bytes: Buffer): Promise<{ result: string }>;
};

export function createSealedGatewayTokenStore(profile: string, sealer: Sealer) {
  const path = join(profile, "gateway-session.sealed");
  function directory() {
    const info = lstatSync(profile);
    const physical = realpathSync(profile);
    const samePath =
      process.platform === "win32"
        ? physical.toLowerCase() === profile.toLowerCase()
        : physical === profile;
    if (!info.isDirectory() || info.isSymbolicLink() || !samePath)
      throw new Error("Unsafe credential directory.");
    return info;
  }
  function sameDirectory(expected: Stats) {
    const current = directory();
    if (expected.dev !== current.dev || expected.ino !== current.ino)
      throw new Error("Credential directory changed.");
  }
  function validateDestination() {
    const info = lstatSync(path, { throwIfNoEntry: false });
    if (info && (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1))
      throw new Error("Unsafe credential file.");
    return info;
  }
  return {
    async load() {
      if (!(await sealer.isAsyncEncryptionAvailable())) return null;
      const expected = directory();
      if (!validateDestination()) return null;
      let sealed: Buffer | undefined;
      await readPrivateFile(path, (bytes) => {
        sealed = Buffer.from(bytes);
      });
      if (!sealed) return null;
      sameDirectory(expected);
      return (await sealer.decryptStringAsync(sealed)).result;
    },
    async seal(token: string) {
      if (!(await sealer.isAsyncEncryptionAvailable()))
        throw new Error("Windows credential encryption is unavailable.");
      return sealer.encryptStringAsync(token);
    },
    save(sealed: Buffer) {
      if (!sealed.length || sealed.length > limit)
        throw new Error("Invalid credential envelope.");
      const expected = directory();
      validateDestination();
      const incoming = join(profile, ".gateway-session-" + randomUUID());
      writeFileSync(incoming, sealed, { flag: "wx", mode: 0o600 });
      try {
        sameDirectory(expected);
        validateDestination();
        const info = lstatSync(incoming);
        if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1)
          throw new Error("Unsafe credential staging file.");
        renameSync(incoming, path);
      } catch (error) {
        // A replaced parent must not redirect cleanup.
        sameDirectory(expected);
        unlinkSync(incoming);
        throw error;
      }
    },
    forget() {
      directory();
      if (validateDestination()) unlinkSync(path);
    },
  };
}

// Electron wraps its Windows encryption key with DPAPI in Chromium Local State.
export function prepareWindowsCredentialProfile(
  appData: string,
  legacyProfile: string,
) {
  const profile = join(realpathSync(appData), "OT-TA-Credentials");
  try {
    mkdirSync(profile, { mode: 0o700 });
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "EEXIST"))
      throw error;
  }
  const info = lstatSync(profile);
  if (
    !info.isDirectory() ||
    info.isSymbolicLink() ||
    realpathSync(profile).toLowerCase() !== profile.toLowerCase()
  )
    throw new Error("Unsafe credential directory.");

  const oldState = join(legacyProfile, "Local State");
  const newState = join(profile, "Local State");
  const legacy = lstatSync(oldState, { throwIfNoEntry: false });
  if (legacy?.isFile() && legacy.nlink === 1 && legacy.size <= 1024 * 1024) {
    // Preserve the old key if this Windows profile has not initialized one yet.
    try {
      copyFileSync(oldState, newState, constants.COPYFILE_EXCL);
    } catch (error) {
      if (!(
        error instanceof Error &&
        "code" in error &&
        error.code === "EEXIST"
      ))
        throw error;
    }
  }
  const state = lstatSync(newState, { throwIfNoEntry: false });
  if (state && (!state.isFile() || state.isSymbolicLink() || state.nlink !== 1))
    throw new Error("Unsafe encryption state.");
  return profile;
}

function validateLegacyPresence(profile: string) {
  return !!lstatSync(join(profile, "gateway-session.sealed"), {
    throwIfNoEntry: false,
  });
}

export function createWindowsGatewayTokenStore(
  appData: string,
  legacyProfile: string,
  sealer: Sealer,
  report: (message: string) => void = () => {},
) {
  const profile = prepareWindowsCredentialProfile(appData, legacyProfile);
  const current = createSealedGatewayTokenStore(profile, sealer);
  const legacy = createSealedGatewayTokenStore(legacyProfile, sealer);
  return {
    ...current,
    async load() {
      if (!(await sealer.isAsyncEncryptionAvailable())) {
        report("Windows encryption unavailable.");
        return null;
      }
      const stored = await current.load().catch(() => {
        report("Windows account credential could not be read or decrypted.");
        return null;
      });
      if (stored && gatewayTokenPattern.test(stored)) {
        report("Windows account credential restored.");
        return stored;
      }
      const previous = await legacy.load().catch(() => {
        report("USB credential could not be read or decrypted.");
        return null;
      });
      if (!previous || !gatewayTokenPattern.test(previous)) {
        if (!validateLegacyPresence(legacyProfile) && !stored)
          report("No usable saved credential. Legacy USB envelope absent.");
        return null;
      }
      const sealed = await current.seal(previous);
      try {
        current.save(sealed);
      } finally {
        sealed.fill(0);
      }
      report("Legacy USB credential migrated.");
      return previous;
    },
    forget() {
      legacy.forget();
      current.forget();
    },
  };
}

export const personalGatewayOrigin = "https://otta-railcore.ot-ta.workers.dev";

export async function loadPortableGatewayToken(applicationDirectory: string) {
  let token: string | undefined;
  try {
    await readPrivateFile(join(applicationDirectory, ".env"), (bytes) => {
      const lines = bytes.toString("utf8").trimEnd().split(/\r?\n/);
      const value = lines[1]?.match(/^OTTA_GATEWAY_ACCESS_TOKEN=(.+)$/)?.[1];
      if (
        lines.length === 2 &&
        lines[0] ===
          `OTTA_HOSTED_LOOKUP_GATEWAY_ORIGIN=${personalGatewayOrigin}` &&
        value &&
        gatewayTokenPattern.test(value)
      )
        token = value;
    });
  } catch {
    // An absent or inaccessible private file leaves the offline app usable.
  }
  return token;
}

async function readCredential(path: string) {
  if (![".key", ".txt"].includes(extname(path).toLowerCase())) return null;
  let key: string | null = null;
  await readPrivateFile(path, (bytes) => {
    const value = bytes.toString("utf8").replace(/\r?\n$/, "");
    if (/^[A-Za-z0-9_-]{16,256}$/.test(value)) key = value;
  });
  return key;
}

export function createCredentialSession(
  pick: Picker,
  accepts: (key: string) => boolean = () => true,
  persistence?: () =>
    ReturnType<typeof createSealedGatewayTokenStore> | undefined,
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
    configure(token: string) {
      if (accepts(token)) replace(token);
    },
    clear() {
      replace(null);
      return status();
    },
    forget() {
      try {
        persistence?.()?.forget();
        replace(null);
      } catch {
        // Leave the current state in place when persistent deletion fails.
      }
      return status();
    },
    async restore() {
      const started = epoch;
      try {
        const candidate = await persistence?.()?.load();
        if (candidate && accepts(candidate) && epoch === started)
          replace(candidate);
      } catch {
        // Encryption or a token from a different Windows account must fail closed.
      }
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
        if (!candidate || !accepts(candidate) || epoch !== started)
          return status();
        const store = persistence?.();
        if (store) {
          const sealed = await store.seal(candidate);
          if (epoch !== started) return status();
          store.save(sealed);
        }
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
