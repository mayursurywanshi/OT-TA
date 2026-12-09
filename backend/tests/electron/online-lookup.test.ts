import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createCredentialSession } from "../../src/electron/ipc/train/online-lookup.credential.js";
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
