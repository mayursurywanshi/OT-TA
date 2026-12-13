import { chmodSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { initializeDatabase } from "../../src/database/connection.js";
import { databaseHealth } from "../../src/database/migrations.js";
import { openDesktopDatabase } from "../../src/electron/database.js";
import {
  createBusinessHandlers,
  dispatchBusiness,
} from "../../src/electron/ipc/business.js";
import {
  isTrustedSender,
  requestHandler,
} from "../../src/electron/ipc/common/handler.js";
import { appUrl } from "../../src/electron/ipc.js";
import { resolveStorage } from "../../src/electron/storage.js";
import { z } from "zod";

describe("business IPC sender and payload checks", () => {
  it("requires the active window, exact origin and main frame identity", () => {
    const frame = { url: appUrl };
    const window = { isDestroyed: () => false, mainFrame: frame };
    expect(isTrustedSender(window, window, frame, appUrl)).toBe(true);
    expect(isTrustedSender(window, { ...window }, frame, appUrl)).toBe(false);
    expect(isTrustedSender(window, window, { ...frame }, appUrl)).toBe(false);
    expect(isTrustedSender(window, window, null, appUrl)).toBe(false);
    frame.url = "otta://other/index.html";
    expect(isTrustedSender(window, window, frame, appUrl)).toBe(false);
    expect(isTrustedSender(undefined, window, frame, appUrl)).toBe(false);
  });

  it("fails closed before database readiness and strips internal diagnostics", () => {
    expect(dispatchBusiness(false, undefined, "train:list", [])).toMatchObject({
      error: { code: "REQUEST_ERROR" },
    });
    expect(dispatchBusiness(true, undefined, "train:list", [])).toMatchObject({
      error: { code: "INTERNAL_ERROR" },
    });
    const handler = requestHandler(z.tuple([]), z.null(), () => {
      throw new Error("Synthetic SQL and path");
    });
    expect(handler([])).toEqual({
      ok: false,
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected error occurred.",
      },
    });
    const output = requestHandler(
      z.tuple([]),
      z.object({ value: z.string() }),
      () => ({ value: "visible", path: "/synthetic" }),
    );
    expect(output([])).toEqual({ ok: true, data: { value: "visible" } });
  });
});

describe("business handlers with isolated SQLite", () => {
  let db: ReturnType<typeof initializeDatabase>;
  let handlers: ReturnType<typeof createBusinessHandlers>;
  const run = (channel: keyof typeof handlers, ...args: unknown[]) =>
    dispatchBusiness(true, handlers, channel, args);
  function data<T>(channel: keyof typeof handlers, ...args: unknown[]) {
    const result = run(channel, ...args);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error.code);
    return result.data as T;
  }
  const createRegister = () =>
    data<{ id: number }>("ot:register:create", { periodFrom: "2026-12-01" }).id;

  beforeEach(() => {
    db = initializeDatabase(":memory:");
    handlers = createBusinessHandlers(db);
  });
  afterEach(() => db.close());

  it("registers exactly the 20 reserved business channels", () => {
    expect(Object.keys(handlers).sort()).toEqual(
      ["ot:register", "ot:duty", "train", "station"]
        .flatMap((prefix) =>
          ["create", "delete", "get", "list", "update"].map(
            (action) => prefix + ":" + action,
          ),
        )
        .sort(),
    );
    expect(
      run("ot:register:create", { periodFrom: "2026-12-01", id: 7 }),
    ).toMatchObject({ error: { code: "REQUEST_ERROR" } });
    expect(run("ot:register:get", "1")).toMatchObject({
      error: { code: "REQUEST_ERROR" },
    });
    expect(run("station:list", {}, "extra")).toMatchObject({
      error: { code: "REQUEST_ERROR" },
    });
  });

  it("runs register CRUD and enforces dependent period and confirmation rules", () => {
    const id = createRegister();
    expect(data("ot:register:get", id)).toMatchObject({
      period: { to: "2026-12-14" },
    });
    expect(data("ot:register:list", undefined)).toMatchObject({
      pagination: { total: 1, page: 1, limit: 20 },
    });
    expect(
      data("ot:register:update", id, { pfNumber: "000001" }),
    ).toMatchObject({ employee: { pfNumber: "000001" } });
    data("ot:duty:create", id, {
      dutyType: "OTHER",
      dutyDate: "2026-12-01",
      rows: [{ dutyDate: "2026-12-01" }],
    });
    expect(
      run("ot:register:update", id, { periodFrom: "2026-12-03" }),
    ).toMatchObject({ error: { code: "REGISTER_PERIOD_CONFLICT" } });
    expect(run("ot:register:delete", id)).toMatchObject({
      error: { code: "REGISTER_DELETE_CONFIRMATION_REQUIRED" },
    });
    expect(run("ot:register:delete", id, { confirm: "true" })).toMatchObject({
      error: { code: "REQUEST_ERROR" },
    });
    expect(data("ot:register:delete", id, { confirm: true })).toBeNull();
    expect(db.prepare("SELECT count(*) AS n FROM ot_duty_rows").get()?.n).toBe(
      0,
    );
  });

  it.each(["TRAIN_DUTY", "MAINTENANCE", "IN_ROUTE", "TR", "LAP", "OTHER"])(
    "handles %s",
    (dutyType) => {
      const register = createRegister();
      const { id } = data<{ id: number }>("ot:duty:create", register, {
        dutyType,
        dutyDate: "2026-12-01",
      });
      expect(data("ot:duty:get", id)).toMatchObject({ type: dutyType });
    },
  );

  it("creates overnight duties, preserves null and zero, and rolls back row failures", () => {
    const register = createRegister();
    const id = data<{ id: number }>("ot:duty:create", register, {
      dutyType: "TRAIN_DUTY",
      dutyDate: "2026-12-03",
      actualDepartureAt: "2026-12-03T23:00",
      actualArrivalAt: "2026-12-05T01:00",
      rows: [
        { dutyDate: "2026-12-03" },
        { dutyDate: "2026-12-04", manualDutyMinutes: 0 },
      ],
    }).id;
    expect(
      data("ot:duty:list", register, { date: "2026-12-04" }),
    ).toMatchObject({ items: [{ id }] });
    const original = data<{ rows: { id: number }[] }>("ot:duty:get", id);
    expect(original.rows[0]).toMatchObject({
      overrides: { dutyMinutes: null },
    });
    expect(original.rows[1]).toMatchObject({ overrides: { dutyMinutes: 0 } });
    expect(
      run("ot:duty:update", id, { rows: { remove: [999] } }),
    ).toMatchObject({ error: { code: "DUTY_ROW_ASSOCIATION" } });
    db.exec(
      "CREATE TRIGGER synthetic_fail BEFORE INSERT ON ot_duty_rows BEGIN SELECT RAISE(ABORT,'Synthetic'); END;",
    );
    expect(
      run("ot:duty:update", id, {
        description: "Synthetic edit",
        rows: { add: [{ dutyDate: "2026-12-07" }] },
      }),
    ).toMatchObject({ error: { code: "DUTY_CONSTRAINT" } });
    expect(data("ot:duty:get", id)).toEqual(original);
    expect(
      data("ot:duty:update", id, { manualSignOffAt: "2026-12-05T02:00" }),
    ).toMatchObject({ overrides: { signOffAt: "2026-12-05T02:00" } });
    expect(data("ot:duty:delete", id)).toBeNull();
    expect(run("ot:duty:get", id)).toMatchObject({
      error: { code: "DUTY_ENTRY_NOT_FOUND" },
    });
  });

  it("runs lookup CRUD with normalization, search, duplicates and snapshot independence", () => {
    const id = createRegister();
    expect(
      data("station:create", {
        stationCode: "syn",
        stationName: "Synthetic Élan",
      }),
    ).toMatchObject({ stationCode: "SYN" });
    expect(data("station:get", "syn")).toMatchObject({
      stationName: "Synthetic Élan",
    });
    expect(data("station:list", { search: "ÉLAN", limit: "1" })).toMatchObject({
      pagination: { total: 1, limit: 1 },
    });
    expect(
      run("station:create", { stationCode: "SYN", stationName: "Duplicate" }),
    ).toMatchObject({ error: { code: "STATION_ALREADY_EXISTS" } });
    expect(
      data("train:create", { trainNumber: "00042", fromStationCode: "syn" }),
    ).toMatchObject({ fromStationCode: "SYN" });
    expect(data("train:get", "00042")).toMatchObject({ trainNumber: "00042" });
    expect(data("train:list", { search: "0042" })).toMatchObject({
      pagination: { total: 1 },
    });
    expect(run("train:create", { trainNumber: "00042" })).toMatchObject({
      error: { code: "TRAIN_ALREADY_EXISTS" },
    });
    expect(
      run("train:update", "00042", { toStationCode: "MISSING" }),
    ).toMatchObject({ error: { code: "TRAIN_STATION_NOT_FOUND" } });
    const duty = data<{ id: number }>("ot:duty:create", id, {
      dutyType: "TRAIN_DUTY",
      dutyDate: "2026-12-02",
      trainNumber: "00042",
      fromStationName: "Synthetic Élan",
    });
    data("station:update", "SYN", { stationName: "Synthetic other" });
    data("train:update", "00042", { trainName: "Synthetic rename" });
    expect(data("station:delete", "SYN")).toBeNull();
    expect(data("train:get", "00042")).toMatchObject({ fromStationCode: null });
    expect(data("train:delete", "00042")).toBeNull();
    expect(data("ot:duty:get", duty.id)).toEqual(duty);
  });
});

describe("isolated desktop database lifecycle", () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "otta-ipc-db-"));
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));
  const resolve = (location: string) =>
    resolveStorage({
      platform: process.platform,
      packaged: true,
      applicationPath: "",
      executablePath: join(location, "OT-TA.exe"),
    });

  it("migrates in portable data, closes, and persists across reopen", () => {
    const storage = resolve(root);
    const first = openDesktopDatabase(storage, true);
    try {
      expect(databaseHealth(first)).toEqual({ version: 5, latestVersion: 5 });
      expect(
        createBusinessHandlers(first)["ot:register:create"]([
          { periodFrom: "2026-12-01" },
        ]),
      ).toMatchObject({ ok: true });
    } finally {
      first.close();
    }
    expect(existsSync(join(root, "data", "ot-ta.db"))).toBe(true);
    expect(() => first.prepare("SELECT 1")).toThrow();
    const reopened = openDesktopDatabase(storage, true);
    try {
      expect(
        createBusinessHandlers(reopened)["ot:register:list"]([undefined]),
      ).toMatchObject({ data: { pagination: { total: 1 } } });
    } finally {
      reopened.close();
    }
  });

  it("rejects missing portable storage without creating fallback data", () => {
    const missing = join(root, "missing");
    expect(() => openDesktopDatabase(resolve(missing), true)).toThrow(
      "application storage",
    );
    expect(existsSync(missing)).toBe(false);
  });

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "rejects readonly portable storage",
    () => {
      chmodSync(root, 0o500);
      try {
        expect(() => openDesktopDatabase(resolve(root), true)).toThrow(
          "application storage",
        );
        expect(existsSync(join(root, "data"))).toBe(false);
      } finally {
        chmodSync(root, 0o700);
      }
    },
  );
});

it("runs the offline smoke fixture against real isolated SQLite business handlers", async () => {
  const { runBusinessSmoke } =
    await import("../../src/electron/ipc/business-smoke.js");
  const directory = mkdtempSync(join(tmpdir(), "otta-release-fixture-"));
  const filename = join(directory, "test.db");
  let db = initializeDatabase(filename);
  let handlers = createBusinessHandlers(db);
  let printedRegister: number | undefined;
  let reopens = 0;
  const contents = {
    async executeJavaScript(expression: string) {
      const match = /^window\.otTa\.([\w.]+)\(\.\.\.(.*)\)$/.exec(expression);
      if (!match) throw new Error("Unexpected smoke expression");
      const method = match[1]!;
      if (method === "documents.list")
        return {
          ok: true,
          data: {
            items: [
              {
                id: 1,
                registerId: printedRegister,
                pages: 2,
                integrity: "verified",
              },
            ],
          },
        };
      if (method === "documents.verify")
        return { ok: true, data: { integrity: "verified" } };
      const channel = method.replace("dutyEntry", "duty").replaceAll(".", ":");
      return dispatchBusiness(
        true,
        handlers,
        channel as keyof typeof handlers,
        JSON.parse(match[2]!),
      );
    },
  } as Parameters<typeof runBusinessSmoke>[0];
  try {
    const result = await runBusinessSmoke(
      contents,
      () => {
        db.close();
        db = initializeDatabase(filename);
        handlers = createBusinessHandlers(db);
        expect(databaseHealth(db).version).toBe(5);
        expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
        reopens++;
      },
      async (register) => {
        printedRegister = register;
        const rows = dispatchBusiness(true, handlers, "ot:duty:list", [
          register,
          {},
        ]);
        expect(rows).toMatchObject({ ok: true });
        if (!rows.ok) throw new Error("Expected synthetic rows");
        const items = rows.data as {
          items: Array<{
            rows: Array<{
              calculation: { effectiveProgressiveMinutes: number };
            }>;
          }>;
        };
        const physical = items.items.flatMap((item) => item.rows);
        expect(physical).toHaveLength(14);
        expect(physical[12]?.calculation.effectiveProgressiveMinutes).toBe(
          5748,
        );
      },
    );
    expect(result.release).toMatchObject({
      boundaryMinutes: [235, 251, 245, 2295],
      nineRows: [3812, 3828],
    });
    expect(reopens).toBe(3);
  } finally {
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
