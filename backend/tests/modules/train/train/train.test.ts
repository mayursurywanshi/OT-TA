import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, afterEach, describe, expect, it } from "vitest";
import { createApp } from "../../../../src/app.js";
import { parseEnvironment } from "../../../../src/config/environment.js";
import {
  initializeDatabase,
  openDatabase,
} from "../../../../src/database/connection.js";
import { createTrainBody } from "../../../../../shared/validations/train/train.js";

const config = parseEnvironment({ NODE_ENV: "test" });
const base = "/api/trains";

describe("train validation", () => {
  it("preserves trim, case, and leading zeros for special numbers", () => {
    expect(createTrainBody.parse({ trainNumber: " 000A-2 " }).trainNumber).toBe(
      "000A-2",
    );
  });
});

describe("offline train API", () => {
  let db: ReturnType<typeof initializeDatabase>;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    db = initializeDatabase(":memory:");
    app = createApp(config, { connection: db });
  });
  afterEach(async () => {
    await app.close();
    db.close();
  });

  const post = (payload: object) =>
    app.inject({ method: "POST", url: base, payload });
  const patch = (id: string, payload: object) =>
    app.inject({ method: "PATCH", url: base + "/" + id, payload });
  const remove = (id: string) =>
    app.inject({ method: "DELETE", url: base + "/" + id });
  const station = (stationCode: string, stationName: string) =>
    app.inject({
      method: "POST",
      url: "/api/stations",
      payload: { stationCode, stationName },
    });

  it("creates a manual train and retrieves its exact text identity", async () => {
    const result = await post({
      trainNumber: " 00042 ",
      trainName: " Synthetic Express ",
    });
    expect(result.statusCode).toBe(201);
    expect(result.headers.location).toBe(base + "/00042");
    expect(result.json()).toMatchObject({
      trainNumber: "00042",
      trainName: "Synthetic Express",
      fromStationCode: null,
      toStationCode: null,
      source: null,
      retrievedAt: null,
    });
    expect((await app.inject(base + "/00042")).json()).toEqual(result.json());
    expect((await app.inject(base + "/42")).statusCode).toBe(404);
    expect(
      (await post({ trainNumber: "X-00042" })).json().trainName,
    ).toBeNull();
  });

  it.each([
    {},
    { trainNumber: 42 },
    { trainNumber: "A B" },
    { trainNumber: "a".repeat(65) },
    { trainNumber: "T1", trainName: 42 },
    { trainNumber: "T1", schedule: {} },
    { trainNumber: "T1", retrievedAt: "yesterday" },
    { trainNumber: "T1", trainName: "x".repeat(121) },
  ])("rejects invalid create body %j", async (body) => {
    const result = await post(body);
    expect(result.statusCode).toBe(400);
    expect(result.json().error.code).toBe("REQUEST_ERROR");
  });

  it("reports duplicates without overwriting records", async () => {
    await post({ trainNumber: "00042", trainName: "Synthetic original" });
    const duplicate = await post({
      trainNumber: " 00042 ",
      trainName: "Synthetic replacement",
    });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json().error.code).toBe("TRAIN_ALREADY_EXISTS");
    expect((await app.inject(base + "/00042")).json().trainName).toBe(
      "Synthetic original",
    );
    await post({ trainNumber: "T2" });
    expect((await patch("00042", { trainNumber: "T2" })).statusCode).toBe(400);
  });

  it("searches full and partial numbers, names, and literal wildcard text with ordered pagination", async () => {
    for (const payload of [
      { trainNumber: "T3", trainName: "Synthetic %_ Local" },
      { trainNumber: "100042", trainName: "Synthetic Freight" },
      { trainNumber: "00042", trainName: "Synthetic EXPRESS" },
    ])
      expect((await post(payload)).statusCode).toBe(201);
    for (const [query, expected] of [
      ["search=00042", ["00042", "100042"]],
      ["search=0042", ["00042", "100042"]],
      ["search=exPRE", ["00042"]],
      ["search=%25_", ["T3"]],
      ["search=unknown", []],
      ["search=" + encodeURIComponent("' OR 1=1 --"), []],
      ["page=2&limit=2", ["T3"]],
    ] as const) {
      const result = await app.inject(base + "?" + query);
      expect(result.statusCode).toBe(200);
      expect(
        result
          .json()
          .items.map((row: { trainNumber: string }) => row.trainNumber),
      ).toEqual(expected);
    }
    expect((await app.inject(base)).json().pagination).toEqual({
      page: 1,
      limit: 20,
      total: 3,
      totalPages: 1,
    });
    expect(
      (await app.inject(base + "?page=2&limit=2")).json().pagination,
    ).toEqual({ page: 2, limit: 2, total: 3, totalPages: 2 });
  });

  it.each([
    "page=0",
    "limit=101",
    "limit=1&limit=2",
    "unknown=1",
    "search=" + "a".repeat(121),
  ])("rejects invalid query %s", async (query) => {
    expect((await app.inject(base + "?" + query)).statusCode).toBe(400);
  });

  it("updates metadata and station links, preserves omitted values and validates references", async () => {
    await station("ORIG", "Synthetic origin");
    const original = (
      await post({
        trainNumber: "Y1",
        trainName: "Synthetic",
        fromStationCode: "orig",
        source: "manual",
      })
    ).json();
    expect(original.fromStationCode).toBe("ORIG");
    const changed = await patch("Y1", {
      trainName: " Synthetic new ",
      retrievedAt: "2026-11-30T10:00:00Z",
    });
    expect(changed.statusCode).toBe(200);
    expect(changed.json()).toMatchObject({
      trainName: "Synthetic new",
      source: "manual",
      fromStationCode: "ORIG",
      createdAt: original.createdAt,
      retrievedAt: "2026-11-30T10:00:00Z",
    });
    expect(changed.json().updatedAt > original.updatedAt).toBe(true);
    expect((await patch("Y1", {})).statusCode).toBe(400);
    const conflict = await patch("Y1", { toStationCode: "MISSING" });
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json().error.code).toBe("TRAIN_STATION_NOT_FOUND");
    expect(
      (await patch("Y1", { fromStationCode: null })).json().fromStationCode,
    ).toBeNull();
  });

  it("deletes only the selected train, handles missing IDs and retains stations", async () => {
    await station("ORIG", "Synthetic station");
    await post({ trainNumber: "A1", fromStationCode: "ORIG" });
    await post({ trainNumber: "A2" });
    expect((await app.inject(base + "/A0")).json().error.code).toBe(
      "TRAIN_NOT_FOUND",
    );
    expect((await patch("A0", { trainName: "Synthetic" })).statusCode).toBe(
      404,
    );
    const result = await remove("A1");
    expect(result.statusCode).toBe(204);
    expect(result.body).toBe("");
    expect((await remove("A1")).statusCode).toBe(404);
    expect((await app.inject(base + "/A1")).statusCode).toBe(404);
    expect((await app.inject(base + "/A2")).statusCode).toBe(200);
    expect((await app.inject("/api/stations/ORIG")).statusCode).toBe(200);
    expect((await app.inject(base + "/%27%20OR%201%3D1")).statusCode).toBe(400);
  });

  it("keeps historical duty snapshots after cache renames and deletes and supports manual duties without lookups", async () => {
    await station("ORIG", "Synthetic origin");
    await station("DEST", "Synthetic destination");
    await post({
      trainNumber: "00042",
      trainName: "Synthetic Express",
      fromStationCode: "ORIG",
      toStationCode: "DEST",
    });
    const register = (
      await app.inject({
        method: "POST",
        url: "/api/ot/registers",
        payload: { periodFrom: "2026-12-01" },
      })
    ).json().id;
    const createDuty = () =>
      app.inject({
        method: "POST",
        url: "/api/ot/registers/" + register + "/entries",
        payload: {
          dutyType: "TRAIN_DUTY",
          dutyDate: "2026-12-02",
          trainNumber: "00042",
          trainName: "Synthetic Express",
          fromStationCode: "ORIG",
          fromStationName: "Synthetic origin",
          toStationCode: "DEST",
          toStationName: "Synthetic destination",
        },
      });
    const created = await createDuty();
    expect(created.statusCode).toBe(201);
    const path = created.headers.location as string;
    expect(
      (await patch("00042", { trainName: "Synthetic renamed" })).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: "PATCH",
          url: "/api/stations/ORIG",
          payload: { stationName: "Synthetic renamed station" },
        })
      ).statusCode,
    ).toBe(200);
    expect((await app.inject(path)).json()).toEqual(created.json());
    expect((await remove("00042")).statusCode).toBe(204);
    for (const id of ["ORIG", "DEST"])
      expect(
        (await app.inject({ method: "DELETE", url: "/api/stations/" + id }))
          .statusCode,
      ).toBe(204);
    expect((await app.inject(path)).json()).toEqual(created.json());
    expect((await createDuty()).statusCode).toBe(201);
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  });

  it("returns sanitized constraint and internal errors", async () => {
    db.exec(`CREATE TRIGGER synthetic_restrict AFTER INSERT ON trains
      BEGIN SELECT RAISE(ABORT, 'Synthetic diagnostics'); END;`);
    const failed = await post({ trainNumber: "T1" });
    expect(failed.statusCode).toBe(409);
    expect(failed.json().error.code).toBe("LOOKUP_CONSTRAINT");
    expect(failed.body).not.toContain("Synthetic diagnostics");
    db.exec("DROP TABLE trains");
    const unavailable = await app.inject(base);
    expect(unavailable.statusCode).toBe(500);
    expect(unavailable.json().error.code).toBe("INTERNAL_ERROR");
    expect((await app.inject("/api/health")).statusCode).toBe(200);
  });
});

it("returns a safe busy error and persists lookup data after reopening a temporary file", async () => {
  const directory = mkdtempSync(join(tmpdir(), "otta-lookup-test-"));
  const file = join(directory, "test.db");
  const lock = initializeDatabase(file);
  const db = openDatabase(file);
  const app = createApp(config, { connection: db, owned: true });
  try {
    db.exec("PRAGMA busy_timeout = 0");
    const train = {
      trainNumber: "00042",
      trainName: "Synthetic external-free test",
    };
    expect(
      (await app.inject({ method: "POST", url: base, payload: train }))
        .statusCode,
    ).toBe(201);
    lock.exec("BEGIN IMMEDIATE");
    try {
      const failure = await app.inject({
        method: "POST",
        url: base,
        payload: { trainNumber: "N2" },
      });
      expect(failure.statusCode).toBe(503);
      expect(failure.json().error.code).toBe("DATABASE_BUSY");
    } finally {
      lock.exec("ROLLBACK");
    }
    await app.close();
    expect(() => db.prepare("SELECT 1")).toThrow();
    const reopened = initializeDatabase(file);
    const later = createApp(config, { connection: reopened, owned: true });
    try {
      expect((await later.inject(base + "/00042")).json()).toMatchObject(train);
    } finally {
      await later.close();
    }
  } finally {
    await app.close();
    lock.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
