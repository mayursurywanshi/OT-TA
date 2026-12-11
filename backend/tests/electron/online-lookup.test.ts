import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  createCredentialSession,
  createSealedGatewayTokenStore,
  createWindowsGatewayTokenStore,
  prepareWindowsCredentialProfile,
  loadPortableGatewayToken,
  personalGatewayOrigin,
} from "../../src/electron/ipc/train/online-lookup.credential.js";
import { createOnlineLookupIpc } from "../../src/electron/ipc/train/online-lookup.ipc.js";

let root: string;
const firstKey = "synthetic_first_key";
const secondKey = "synthetic_second_key";
const request = {
  requestId: "mock-1",
  trainNumber: "00123",
  originServiceDate: "2026-12-06",
};
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "otta-mock-key-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});
async function keyFile(name: string, contents: string) {
  const path = join(root, name);
  await writeFile(path, contents, { mode: 0o600 });
  return path;
}

it("loads a synthetic key and returns status only", async () => {
  const path = await keyFile("example.key", firstKey + "\r\n");
  const session = createCredentialSession(async () => path);
  const ipc = createOnlineLookupIpc(session, async () => ({
    kind: "unavailable",
    reason: "no-run",
  }));
  expect(await ipc(true, 1, "select-credential", [])).toEqual({
    configured: true,
  });
  expect(await ipc(true, 1, "credential-status", [])).toEqual({
    configured: true,
  });
  expect(await ipc(true, 1, "lookup", [request])).toEqual({
    kind: "unavailable",
    reason: "no-run",
  });
  expect(session.current()?.key).toBe(firstKey);
});

it.each([
  ["empty.key", ""],
  ["malformed.key", "invalid key content"],
  ["overlarge.key", "x".repeat(4097)],
  ["unsupported.pdf", firstKey],
])("rejects %s", async (name, contents) => {
  const path = await keyFile(name, contents);
  const session = createCredentialSession(async () => path);
  expect(await session.select()).toEqual({ configured: false });
});

it("rejects a directory and a symbolic link", async () => {
  const target = await keyFile("target.key", firstKey);
  const link = join(root, "symlink.key");
  await symlink(target, link);
  for (const path of [root, link]) {
    expect(await createCredentialSession(async () => path).select()).toEqual({
      configured: false,
    });
  }
});

it("preserves an existing session on file-picker cancellation", async () => {
  const first = await keyFile("first.key", firstKey);
  const pick = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(null);
  const session = createCredentialSession(pick);
  await session.select();
  const before = session.current();
  expect(await session.select()).toEqual({ configured: true });
  expect(session.current()).toEqual(before);
  expect(before?.signal.aborted).toBe(false);
});

it("clear invalidates a file picker still open", async () => {
  const path = await keyFile("late.key", firstKey);
  let resolve!: (value: string) => void;
  const pending = new Promise<string>((done) => {
    resolve = done;
  });
  const session = createCredentialSession(() => pending);
  const selected = session.select();
  session.clear();
  resolve(path);
  expect(await selected).toEqual({ configured: false });
});

it("replacement and clearing cancel outstanding results and revoke the session", async () => {
  const first = await keyFile("first.key", firstKey),
    second = await keyFile("second.key", secondKey);
  const session = createCredentialSession(
    vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second),
  );
  const run = vi.fn().mockImplementation(() => new Promise(() => {}));
  const ipc = createOnlineLookupIpc(session, run);
  await ipc(true, 1, "select-credential", []);
  const a = ipc(true, 1, "lookup", [request]);
  await ipc(true, 1, "select-credential", []);
  expect(await a).toMatchObject({ code: "cancelled" });
  const b = ipc(true, 1, "lookup", [request]);
  expect(await ipc(true, 1, "clear-credential", [])).toEqual({
    configured: false,
  });
  expect(await b).toMatchObject({ code: "cancelled" });
  expect(run.mock.calls.map((args) => args[1].aborted)).toEqual([true, true]);
});

it("rejects untrusted senders and renderer-provided paths and validates requests", async () => {
  const pick = vi.fn();
  const run = vi.fn();
  const ipc = createOnlineLookupIpc(createCredentialSession(pick), run);
  expect(await ipc(false, 1, "select-credential", [])).toMatchObject({
    code: "invalid-request",
  });
  expect(
    await ipc(true, 1, "select-credential", ["/synthetic.key"]),
  ).toMatchObject({ code: "invalid-request" });
  expect(
    await ipc(true, 1, "lookup", [
      { ...request, originServiceDate: "2026-02-30" },
    ]),
  ).toMatchObject({ code: "invalid-request" });
  expect(pick).not.toHaveBeenCalled();
  expect(run).not.toHaveBeenCalled();
});

it("only cancels the requesting renderer's lookup", async () => {
  const path = await keyFile("first.key", firstKey);
  const session = createCredentialSession(async () => path);
  await session.select();
  const ipc = createOnlineLookupIpc(session, () => new Promise(() => {}));
  const pending = ipc(true, 1, "lookup", [request]);
  expect(await ipc(true, 2, "cancel", [request.requestId])).toEqual({
    cancelled: false,
  });
  expect(await ipc(true, 1, "cancel", [request.requestId])).toEqual({
    cancelled: true,
  });
  expect(await pending).toMatchObject({ code: "cancelled" });
});

it("contains internal errors and rejects extra fields from outgoing results", async () => {
  const path = await keyFile("first.key", firstKey);
  const session = createCredentialSession(async () => path);
  await session.select();
  const run = vi
    .fn()
    .mockRejectedValueOnce(new Error(firstKey + path))
    .mockResolvedValueOnce({
      kind: "unavailable",
      reason: "no-run",
      extra: firstKey,
    });
  const ipc = createOnlineLookupIpc(session, run);
  expect(await ipc(true, 1, "lookup", [request])).toEqual({
    kind: "error",
    code: "provider-unavailable",
  });
  expect(await ipc(true, 1, "lookup", [request])).toEqual({
    kind: "error",
    code: "invalid-response",
  });
});

it("production refuses credential selection and lookup even with a configured session", async () => {
  const path = await keyFile("test.key", firstKey);
  const pick = vi.fn().mockResolvedValue(path);
  const session = createCredentialSession(pick);
  await session.select();
  pick.mockClear();
  const ipc = createOnlineLookupIpc(session);
  expect(await ipc(true, 1, "capability", [])).toEqual({
    available: false,
    configured: false,
  });
  expect(await ipc(true, 1, "select-credential", [])).toEqual({
    configured: false,
  });
  expect(await ipc(true, 1, "lookup", [request])).toEqual({
    kind: "error",
    code: "disabled",
  });
  expect(pick).not.toHaveBeenCalled();
});

it("composes the Electron IPC runner with reported RailCore timings and session-only authentication", async () => {
  const { createRailCoreLookupRunner } =
    await import("../../src/electron/ipc/train/railcore-lookup-runner.js");
  const source = await keyFile("runner.key", firstKey);
  const upstream = vi.fn<typeof fetch>().mockImplementation(async () =>
    Response.json({
      success: true,
      data: {
        train_number: request.trainNumber,
        train_name: "Synthetic Train",
        journey_date: request.originServiceDate,
        source_station_code: "NED",
        destination_station_code: "ASR",
        status: "COMPLETED",
        stations: [
          {
            stop_type: "ORIGIN",
            station_code: "NED",
            station_name: "Synthetic origin",
            has_departed: true,
            timing_basis: "reported",
            scheduled_departure: "2026-12-06T08:00:00+05:30",
            actual_departure: "2026-12-06T08:00:00+05:30",
          },
          {
            stop_type: "DESTINATION",
            station_code: "ASR",
            station_name: "Synthetic destination",
            has_arrived: true,
            timing_basis: "reported",
            scheduled_arrival: "2026-12-06T12:00:00+05:30",
            actual_arrival: "2026-12-06T12:16:00+05:30",
          },
        ],
      },
    }),
  );
  const ipc = createOnlineLookupIpc(
    createCredentialSession(async () => source),
    createRailCoreLookupRunner(upstream),
  );
  expect(await ipc(true, 1, "lookup", [request])).toMatchObject({
    code: "credential-unavailable",
  });
  await ipc(true, 1, "select-credential", []);
  const result = await ipc(true, 1, "lookup", [request]);
  expect(result).toMatchObject({
    kind: "found",
    trainNumber: "00123",
    origin: { code: "NED" },
    destination: { code: "ASR" },
    actualArrival: { at: "2026-12-06T12:16", basis: "reported" },
    arrivalDelay: { normalizedMinutes: 16 },
  });
  expect(upstream).toHaveBeenCalledOnce();
  expect(upstream.mock.calls[0]?.[1]?.headers).toMatchObject({
    "X-RailCore-Key": firstKey,
  });
  expect(JSON.stringify(result)).not.toContain(firstKey);
  await ipc(true, 1, "clear-credential", []);
  expect(await ipc(true, 1, "lookup", [request])).toMatchObject({
    code: "credential-unavailable",
  });
});

it("restores an encrypted gateway token on relaunch and removes it through trusted IPC", async () => {
  const folder = await realpath(root);
  const file = await keyFile("gateway.key", firstKey);
  const opaque = Buffer.from([12, 93, 7, 61]);
  const seal = vi.fn(async () => opaque);
  const store = createSealedGatewayTokenStore(folder, {
    isAsyncEncryptionAvailable: async () => true,
    encryptStringAsync: seal,
    decryptStringAsync: async (bytes) => {
      expect(bytes).toEqual(opaque);
      return { result: firstKey };
    },
  });
  const first = createCredentialSession(
    async () => file,
    (value) => value === firstKey,
    () => store,
  );
  expect(await first.select()).toEqual({ configured: true });
  expect(seal).toHaveBeenCalledWith(firstKey);
  expect(await readFile(join(folder, "gateway-session.sealed"))).toEqual(
    opaque,
  );
  first.clear();

  const next = createCredentialSession(
    async () => null,
    (value) => value === firstKey,
    () => store,
  );
  await next.restore();
  const ipc = createOnlineLookupIpc(next, async () => ({
    kind: "unavailable",
    reason: "no-run",
  }));
  expect(await ipc(true, 1, "credential-status", [])).toEqual({
    configured: true,
  });
  expect(await ipc(false, 1, "clear-credential", [])).toMatchObject({
    code: "invalid-request",
  });
  expect(await ipc(true, 1, "clear-credential", [])).toEqual({
    configured: false,
  });
  await next.restore();
  expect(next.status()).toEqual({ configured: false });
  await expect(
    readFile(join(folder, "gateway-session.sealed")),
  ).rejects.toMatchObject({ code: "ENOENT" });
});

it("fails closed on unavailable encryption and does not store plaintext", async () => {
  const folder = await realpath(root);
  const file = await keyFile("gateway.key", firstKey);
  const seal = vi.fn(async () => Buffer.from("unreachable"));
  const store = createSealedGatewayTokenStore(folder, {
    isAsyncEncryptionAvailable: async () => false,
    encryptStringAsync: seal,
    decryptStringAsync: async () => {
      throw new Error("unreachable");
    },
  });
  const session = createCredentialSession(
    async () => file,
    undefined,
    () => store,
  );
  expect(await session.select()).toEqual({ configured: false });
  expect(seal).not.toHaveBeenCalled();
  await expect(
    readFile(join(folder, "gateway-session.sealed")),
  ).rejects.toMatchObject({ code: "ENOENT" });
});

it("leaves an unreadable protected token unavailable and rejects linked replacement paths", async () => {
  const folder = await realpath(root);
  const opaque = Buffer.from([5, 42, 90]);
  const store = createSealedGatewayTokenStore(folder, {
    isAsyncEncryptionAvailable: async () => true,
    encryptStringAsync: async () => opaque,
    decryptStringAsync: async () => {
      throw new Error("other Windows user");
    },
  });
  store.save(opaque);
  const session = createCredentialSession(
    async () => null,
    undefined,
    () => store,
  );
  await session.restore();
  expect(session.status()).toEqual({ configured: false });
  store.forget();
  const target = await keyFile("unrelated.key", secondKey);
  await symlink(target, join(folder, "gateway-session.sealed"));
  expect(() => store.save(opaque)).toThrow("Unsafe credential file.");
  expect(await readFile(target, "utf8")).toBe(secondKey);
});

it("migrates the v1.0.2 token and restores it with a different portable profile", async () => {
  const folder = await realpath(root);
  const legacy = join(folder, "previous-usb");
  const updated = join(folder, "reconnected-usb");
  await mkdir(legacy);
  await mkdir(updated);
  const token = "otta-gateway-" + "A".repeat(43);
  const envelope = Buffer.from([1, 4, 8, 12]);
  const sealer = {
    isAsyncEncryptionAvailable: async () => true,
    encryptStringAsync: async (value: string) => {
      expect(value).toBe(token);
      return Buffer.from(envelope);
    },
    decryptStringAsync: async (bytes: Buffer) => {
      expect(bytes).toEqual(envelope);
      return { result: token };
    },
  };
  createSealedGatewayTokenStore(legacy, sealer).save(envelope);
  expect(
    await createWindowsGatewayTokenStore(folder, legacy, sealer).load(),
  ).toBe(token);
  expect(
    await readFile(join(folder, "OT-TA-Credentials", "gateway-session.sealed")),
  ).toEqual(envelope);
  const store = createWindowsGatewayTokenStore(folder, updated, sealer);
  expect(await store.load()).toBe(token);
});

it("carries the old Chromium encryption state into the stable profile only once", async () => {
  const legacy = join(root, "old-profile");
  await mkdir(legacy);
  const state = join(legacy, "Local State");
  await writeFile(state, "synthetic wrapped key");
  const profile = prepareWindowsCredentialProfile(root, legacy);
  expect(await readFile(join(profile, "Local State"), "utf8")).toBe(
    "synthetic wrapped key",
  );
  await writeFile(state, "different key");
  prepareWindowsCredentialProfile(root, legacy);
  expect(await readFile(join(profile, "Local State"), "utf8")).toBe(
    "synthetic wrapped key",
  );
});

it("loads only the private application-relative gateway configuration after relocation", async () => {
  const token = "otta-gateway-" + "A".repeat(43);
  const original = join(root, "original");
  const moved = join(root, "another-drive");
  await mkdir(original);
  await mkdir(moved);
  const content = `OTTA_HOSTED_LOOKUP_GATEWAY_ORIGIN=${personalGatewayOrigin}\r\nOTTA_GATEWAY_ACCESS_TOKEN=${token}\r\n`;
  await writeFile(join(original, ".env"), content);
  expect(await loadPortableGatewayToken(original)).toBe(token);
  expect(await loadPortableGatewayToken(moved)).toBeUndefined();
  await writeFile(join(moved, ".env"), content);
  expect(await loadPortableGatewayToken(moved)).toBe(token);
  await writeFile(
    join(moved, ".env"),
    content.replace(personalGatewayOrigin, "https://example.com"),
  );
  expect(await loadPortableGatewayToken(moved)).toBeUndefined();
});
