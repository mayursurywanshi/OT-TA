import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, win32 } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { handleHealth } from "../../src/electron/ipc.js";
import { assetPath } from "../../src/electron/protocol.js";
import {
  descendant,
  prepareLocalElectronProfile,
  prepareStorage,
  resolveStorage,
} from "../../src/electron/storage.js";
import { getHealth } from "../../src/services/health.js";

describe("desktop health", () => {
  it("uses the same health logic as HTTP", () => {
    expect(handleHealth(true, [])).toEqual(getHealth());
    expect(getHealth("Synthetic", "1.2.3")).toEqual({
      status: "ok",
      application: "Synthetic",
      version: "1.2.3",
    });
  });

  it("rejects unauthorized senders", () => {
    expect(() => handleHealth(false, [])).toThrow("Desktop request rejected.");
  });

  it("rejects arguments", () => {
    expect(() => handleHealth(true, ["synthetic"])).toThrow(
      "Desktop request rejected.",
    );
  });

  it("sanitizes unexpected errors and invalid responses", () => {
    expect(() =>
      handleHealth(true, [], () => {
        throw new Error("Synthetic internal details");
      }),
    ).toThrow(/^Desktop health check failed\.$/);
    expect(() => handleHealth(true, [], () => ({}))).toThrow(
      /^Desktop health check failed\.$/,
    );
  });
});

describe("portable storage and desktop protocol", () => {
  let temporary: string;
  beforeEach(() => {
    temporary = mkdtempSync(join(tmpdir(), "otta-storage-"));
  });
  afterEach(() => {
    rmSync(temporary, { recursive: true, force: true });
  });

  it.each(["D:", "Z:"])(
    "resolves launcher and unpacked paths with spaces on %s",
    (drive) => {
      const root = drive + "\\Railway Work\\OT-TA";
      const unpacked = {
        platform: "win32",
        packaged: true,
        applicationPath: "",
        executablePath: root + "\\OT-TA.exe",
      } as const;
      expect(resolveStorage(unpacked).root).toBe(root);
      expect(
        resolveStorage({
          ...unpacked,
          executablePath: "C:\\Windows\\Temp\\OT-TA.exe",
          portableDirectory: root,
        }).data,
      ).toBe(root + "\\data");
    },
  );

  it("creates only development runtime infrastructure", () => {
    const storage = resolveStorage({
      platform: process.platform,
      packaged: false,
      applicationPath: temporary,
      executablePath: "",
    });
    prepareStorage(storage, false);
    expect(storage.root).toBe(join(temporary, ".runtime", "desktop"));
    expect(existsSync(storage.profile)).toBe(true);
    expect(existsSync(storage.data)).toBe(false);
  });

  it("rejects missing and nonabsolute portable roots", () => {
    const input = {
      platform: process.platform,
      packaged: true,
      applicationPath: temporary,
      executablePath: "",
    };
    const missing = resolveStorage({
      ...input,
      portableDirectory: join(temporary, "missing"),
    });
    expect(() => prepareStorage(missing, true)).toThrow();
    expect(() =>
      resolveStorage({ ...input, portableDirectory: "relative" }),
    ).toThrow();
  });

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "rejects unwritable storage",
    () => {
      const storage = resolveStorage({
        platform: process.platform,
        packaged: true,
        applicationPath: "",
        executablePath: "",
        portableDirectory: temporary,
      });
      chmodSync(temporary, 0o500);
      try {
        expect(() => prepareStorage(storage, true)).toThrow();
      } finally {
        chmodSync(temporary, 0o700);
      }
    },
  );

  it("rejects path traversal, redirected runtime directories, and non-app URLs", () => {
    expect(() => descendant("D:\\OT-TA", "..\\private", win32)).toThrow();
    expect(assetPath("otta://app/assets/%2e%2e/private.js")).toBeUndefined();
    expect(assetPath("https://app/index.html")).toBeUndefined();
    expect(assetPath("otta://app/assets/index-AbC.js")).toBe(
      "assets/index-AbC.js",
    );
    const storage = resolveStorage({
      platform: process.platform,
      packaged: true,
      applicationPath: "",
      executablePath: "",
      portableDirectory: temporary,
    });
    const target = join(temporary, "redirect");
    mkdirSync(target);
    symlinkSync(
      target,
      join(temporary, ".runtime"),
      process.platform === "win32" ? "junction" : "dir",
    );
    expect(() => prepareStorage(storage, true)).toThrow(
      "Unsafe storage directory.",
    );
  });
});

it("reuses a host-local Electron profile and refuses redirected profile directories", () => {
  const host = mkdtempSync(join(tmpdir(), "otta-host-profile-"));
  try {
    const profile = prepareLocalElectronProfile(host);
    expect(prepareLocalElectronProfile(host)).toBe(profile);
    rmSync(profile, { recursive: true });
    const redirected = join(host, "redirected");
    mkdirSync(redirected);
    symlinkSync(redirected, profile, "junction");
    expect(() => prepareLocalElectronProfile(host)).toThrow(
      "Unsafe local Electron profile.",
    );
  } finally {
    rmSync(host, { recursive: true, force: true });
  }
});
