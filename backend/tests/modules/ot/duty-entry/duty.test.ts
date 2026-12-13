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
import { createDutyBody } from "../../../../../shared/validations/ot/duty-entry.js";

const config = parseEnvironment({ NODE_ENV: "test" });
const base = "/api/ot/registers";
const member = "/api/ot/entries/";
const train = {
  dutyType: "TRAIN_DUTY",
  dutyDate: "2026-12-03",
  trainNumber: "00042",
  fromStationCode: "AAA",
  toStationCode: "BBB",
  scheduledDepartureAt: "2026-12-03T23:30",
  scheduledArrivalAt: "2026-12-05T00:00",
  actualDepartureAt: "2026-12-03T23:35",
  rows: [
    { dutyDate: "2026-12-03" },
    { dutyDate: "2026-12-04", manualDutyMinutes: 1500 },
    { dutyDate: "2026-12-05" },
  ],
};

describe("civil timing schema", () => {
  it.each(["2028-02-29T00:00", "2026-12-31T23:59", "2027-01-01T00:00"])(
    "keeps civil time %s without timezone conversion",
    (manualSignOnAt) => {
      const parsed = createDutyBody.parse({
        dutyType: "OTHER",
        dutyDate: "2026-12-03",
        manualSignOnAt,
      });
      expect(parsed.manualSignOnAt).toBe(manualSignOnAt);
    },
  );
  it.each([
    "2026-12-03T24:00",
    "2026-12-03T22:60",
    "2026-12-03T25:00",
    "2026-02-29T12:00",
    "2026-12-03T12:00Z",
  ])("rejects invalid civil time %s", (manualSignOnAt) => {
    expect(
      createDutyBody.safeParse({
        dutyType: "OTHER",
        dutyDate: "2026-12-03",
        manualSignOnAt,
      }).success,
    ).toBe(false);
  });
});

describe("duty API", () => {
  let db: ReturnType<typeof initializeDatabase>;
  let app: ReturnType<typeof createApp>;
  let register: number;
  const collection = () => `${base}/${register}/entries`;
  const post = (payload: object) =>
    app.inject({ method: "POST", url: collection(), payload });
  const patch = (id: number, payload: object) =>
    app.inject({ method: "PATCH", url: member + id, payload });
  const del = (id: number) =>
    app.inject({ method: "DELETE", url: member + id });
  async function create(payload: object = train) {
    const response = await post(payload);
    expect(response.statusCode).toBe(201);
    return response.json();
  }

  beforeEach(async () => {
    db = initializeDatabase(":memory:");
    app = createApp(config, { connection: db });
    register = (
      await app.inject({
        method: "POST",
        url: base,
        payload: { periodFrom: "2026-12-01" },
      })
    ).json().id;
  });
  afterEach(async () => {
    await app.close();
    db.close();
  });

  it.each([
    {
      dutyType: "MAINTENANCE",
      manualSignOnAt: "2026-12-03T23:00",
      manualSignOffAt: "2026-12-04T07:00",
    },
    {
      dutyType: "TR",
      rows: [{ dutyDate: "2026-12-03", manualDutyMinutes: 0 }],
    },
    { dutyType: "LAP", rows: [{ dutyDate: "2026-12-03" }] },
    { dutyType: "IN_ROUTE", trainNumber: "00042", journeyDate: "2026-11-30" },
    { dutyType: "OTHER", description: " Synthetic special duty " },
    { dutyType: "TRAIN_DUTY" },
  ])("creates a $dutyType duty, including incomplete drafts", async (input) => {
    const result = await create({ dutyDate: "2026-12-03", ...input });
    expect(result.type).toBe(input.dutyType);
    if (input.dutyType === "TR" || input.dutyType === "LAP")
      expect(result.rows[0].calculatedDutyMinutes).toBe(0);
    if (input.dutyType === "MAINTENANCE")
      expect(result.timings.calculatedSignOffAt).toBe("2026-12-04T07:00");
    if (input.dutyType === "IN_ROUTE")
      expect(result.train.number).toBe("00042");
    if (input.dutyType === "OTHER")
      expect(result.description).toBe("Synthetic special duty");
  });

  it("stores independent train times, manual durations and multiple calendar-day rows", async () => {
    const response = await post(train);
    expect(response.statusCode).toBe(201);
    const result = response.json();
    expect(response.headers.location).toBe(member + result.id);
    expect(result.train.number).toBe("00042");
    expect(result.timings).toMatchObject({
      scheduledDepartureAt: "2026-12-03T23:30",
      actualDepartureAt: "2026-12-03T23:35",
      actualArrivalAt: null,
      recordedArrivalAt: null,
      arrivalDelayMinutes: null,
    });
    expect(
      result.rows.map((row: { dutyDate: string }) => row.dutyDate),
    ).toEqual(["2026-12-03", "2026-12-04", "2026-12-05"]);
    expect(result.rows[1]).toMatchObject({
      calculatedDutyMinutes: null,
      lateMemo: false,
      overrides: { dutyMinutes: 1500 },
    });
    expect((await app.inject(member + result.id)).json()).toEqual(result);
  });

  it("allows period boundaries and rejects new journeys crossing outside the register", async () => {
    const first = await create({
      dutyType: "IN_ROUTE",
      dutyDate: "2026-12-01",
      journeyDate: "2026-11-30",
    });
    expect(first.journeyDate).toBe("2026-11-30");
    const last = await post({
      dutyType: "TRAIN_DUTY",
      dutyDate: "2026-12-14",
      actualDepartureAt: "2026-12-14T22:00",
      actualArrivalAt: "2026-12-16T08:00",
    });
    expect(last.statusCode).toBe(409);
    expect(last.json().error.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ detail: { code: "OUT_OF_PERIOD_DUTY" } }),
      ]),
    );
    expect(
      (await app.inject(collection()))
        .json()
        .items.map((entry: { id: number }) => entry.id),
    ).toEqual([first.id]);
  });

  it("preserves an overnight journey across the year boundary", async () => {
    register = (
      await app.inject({
        method: "POST",
        url: base,
        payload: { periodFrom: "2026-12-25" },
      })
    ).json().id;
    const entry = await create({
      dutyType: "TRAIN_DUTY",
      dutyDate: "2026-12-31",
      actualDepartureAt: "2026-12-31T23:50",
      actualArrivalAt: "2027-01-01T00:00",
      rows: [{ dutyDate: "2026-12-31" }, { dutyDate: "2027-01-01" }],
    });
    expect(entry.rows[1].dutyDate).toBe("2027-01-01");
  });

  it.each([
    [{ dutyDate: "2026-11-30" }, 400, "DUTY_DATE_OUTSIDE_PERIOD"],
    [{ dutyDate: "2026-12-15" }, 400, "DUTY_DATE_OUTSIDE_PERIOD"],
    [{ rows: [{ dutyDate: "2026-12-15" }] }, 400, "DUTY_DATE_OUTSIDE_PERIOD"],
    [{ dutyDate: "2026-02-29" }, 400, "REQUEST_ERROR"],
    [{ dutyType: "INVALID" }, 400, "REQUEST_ERROR"],
    [{ trainNumber: 42 }, 400, "REQUEST_ERROR"],
    [{ recordedArrivalAt: "2026-12-05T00:00" }, 400, "REQUEST_ERROR"],
    [
      { rows: [{ dutyDate: "2026-12-03", lateMemo: true }] },
      400,
      "REQUEST_ERROR",
    ],
    [
      { rows: [{ dutyDate: "2026-12-03", manualDutyMinutes: -1 }] },
      400,
      "REQUEST_ERROR",
    ],
    [
      { rows: [{ dutyDate: "2026-12-03" }, { dutyDate: "2026-12-03" }] },
      409,
      "DUTY_ROW_DATE_CONFLICT",
    ],
    [{ actualArrivalAt: "2026-12-03T00:00" }, 400, "DUTY_TIME_SEQUENCE"],
    [
      {
        manualSignOnAt: "2026-12-05T00:00",
        manualSignOffAt: "2026-12-04T00:00",
      },
      400,
      "DUTY_TIME_SEQUENCE",
    ],
    [{ dutyType: "TR" }, 400, "DUTY_TYPE_FIELDS"],
    [{ dutyType: "LAP" }, 400, "DUTY_TYPE_FIELDS"],
  ] as const)("rejects invalid body %j", async (fields, status, code) => {
    const response = await post({ ...train, ...fields });
    expect(response.statusCode).toBe(status);
    expect(response.json().error.code).toBe(code);
    expect((await app.inject(collection())).json().items).toEqual([]);
  });

  it("lists entries in date/order order with same-day rows, filters, and full matched entries", async () => {
    expect((await app.inject(collection())).json()).toEqual({ items: [] });
    const late = await create({
      dutyType: "LAP",
      dutyDate: "2026-12-04",
      rows: [{ dutyDate: "2026-12-04" }],
    });
    const first = await create();
    const second = await create({
      dutyType: "TR",
      dutyDate: "2026-12-03",
      rows: [{ dutyDate: "2026-12-03" }],
    });
    const list = (query = "") => app.inject(collection() + query);
    expect(
      (await list()).json().items.map((item: { id: number }) => item.id),
    ).toEqual([first.id, second.id, late.id]);
    expect(first.rows[0].order).toBeLessThan(second.rows[0].order);
    expect((await list("?date=2026-12-05")).json().items).toEqual([first]);
    expect((await list("?dutyType=TR")).json().items).toEqual([second]);
    for (const query of ["?date=2026-02-30", "?limit=2", "?dutyType=malformed"])
      expect((await list(query)).statusCode).toBe(400);
  });

  it("reports missing records and invalid IDs", async () => {
    expect((await app.inject(base + "/0/entries")).statusCode).toBe(400);
    expect((await app.inject(base + "/999/entries")).json().error.code).toBe(
      "REGISTER_NOT_FOUND",
    );
    expect(
      (
        await app.inject({
          method: "POST",
          url: base + "/999/entries",
          payload: train,
        })
      ).statusCode,
    ).toBe(404);
    expect((await app.inject(member + "0")).statusCode).toBe(400);
    expect((await app.inject(member + "999")).json().error.code).toBe(
      "DUTY_ENTRY_NOT_FOUND",
    );
    expect((await patch(999, { description: "Synthetic" })).statusCode).toBe(
      404,
    );
    expect((await del(999)).statusCode).toBe(404);
  });

  it("patches explicit rows and preserves IDs, originals, and unrelated overrides", async () => {
    const original = await create();
    const result = await patch(original.id, {
      trainName: "Synthetic ' OR 1=1 --",
      manualSignOnAt: "2026-12-03T22:30",
      rows: {
        update: [
          {
            id: original.rows[0].id,
            progressiveOverrideMinutes: 0,
            nightInBed: false,
          },
        ],
        add: [{ dutyDate: "2026-12-06", homeStationRestMinutes: 0 }],
        remove: [original.rows[2].id],
      },
    });
    expect(result.statusCode).toBe(200);
    const updated = result.json();
    expect(updated.train.name).toBe("Synthetic ' OR 1=1 --");
    expect(updated.createdAt).toBe(original.createdAt);
    expect(updated.updatedAt > original.updatedAt).toBe(true);
    expect(
      updated.rows.map((row: { dutyDate: string }) => row.dutyDate),
    ).toEqual(["2026-12-03", "2026-12-04", "2026-12-06"]);
    expect(updated.rows[0]).toMatchObject({
      id: original.rows[0].id,
      overrides: { progressiveMinutes: 0 },
      rest: { nightInBed: false },
    });
    expect(updated.rows[1]).toMatchObject({
      id: original.rows[1].id,
      overrides: original.rows[1].overrides,
    });
    expect(updated.rows[2].rest.homeStationMinutes).toBe(0);
    expect(updated.rows[2].id).not.toBe(original.rows[2].id);
    expect(updated.timings).toEqual(original.timings);
    expect(updated.overrides.signOnAt).toBe("2026-12-03T22:30");
    const cleared = (
      await patch(original.id, { manualSignOnAt: null, manualSignOffAt: null })
    ).json();
    expect(cleared.overrides).toEqual({ signOnAt: null, signOffAt: null });
    expect(cleared.rows.map((row: { id: number }) => row.id)).toEqual(
      updated.rows.map((row: { id: number }) => row.id),
    );
  });

  it("replaces stale calculations on source edits and keeps manual overrides", async () => {
    const entry = await create();
    db.prepare(
      "UPDATE ot_duty_entries SET recorded_arrival_at='2026-12-05T00:00', arrival_delay_minutes=-1 WHERE id=?",
    ).run(entry.id);
    db.prepare(
      "UPDATE ot_duty_rows SET running_minutes=15, calculated_duty_minutes=30, late_memo=1 WHERE duty_entry_id=?",
    ).run(entry.id);
    const unchanged = (
      await patch(entry.id, { description: "Synthetic" })
    ).json();
    expect(unchanged.timings.arrivalDelayMinutes).toBe(-1);
    expect(unchanged.rows[0].lateMemo).toBe(false);
    const updated = (
      await patch(entry.id, { actualArrivalAt: "2026-12-05T00:30" })
    ).json();
    expect(updated.timings.recordedArrivalAt).toBe("2026-12-05T00:30");
    expect(updated.timings.arrivalDelayMinutes).toBe(30);
    expect(updated.rows[0]).toMatchObject({
      runningMinutes: null,
      calculatedDutyMinutes: 90,
      lateMemo: false,
    });
    expect(updated.rows[1].overrides.dutyMinutes).toBe(1500);
  });

  it("validates the complete type change and refuses foreign or repeated row IDs", async () => {
    const entry = await create();
    const other = await create();
    const before = (await app.inject(member + entry.id)).json();
    for (const [body, code] of [
      [{}, "REQUEST_ERROR"],
      [{ registerId: 5 }, "REQUEST_ERROR"],
      [{ dutyDate: "2026-12-15" }, "DUTY_DATE_OUTSIDE_PERIOD"],
      [{ dutyType: "TR" }, "DUTY_TYPE_FIELDS"],
      [{ rows: { remove: [other.rows[0].id] } }, "DUTY_ROW_ASSOCIATION"],
      [
        {
          rows: {
            remove: [entry.rows[0].id],
            update: [{ id: entry.rows[0].id, nightInBed: true }],
          },
        },
        "DUTY_ROW_ASSOCIATION",
      ],
    ] as const)
      expect((await patch(entry.id, body)).json().error.code).toBe(code);
    expect((await app.inject(member + entry.id)).json()).toEqual(before);
  });

  it("moves a row without changing its ID", async () => {
    const entry = await create();
    const response = await patch(entry.id, {
      rows: { update: [{ id: entry.rows[1].id, dutyDate: "2026-12-06" }] },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().rows[2]).toMatchObject({
      id: entry.rows[1].id,
      dutyDate: "2026-12-06",
      overrides: { dutyMinutes: 1500 },
    });
  });

  it("deletes only the selected entry and cascades rows", async () => {
    const entry = await create();
    const other = await create();
    db.exec(
      "INSERT INTO trains(number) VALUES ('00042'); INSERT INTO stations(code,name) VALUES ('AAA','Synthetic')",
    );
    const response = await del(entry.id);
    expect(response.statusCode).toBe(204);
    expect(response.body).toBe("");
    expect((await app.inject(member + entry.id)).statusCode).toBe(404);
    expect((await app.inject(member + other.id)).statusCode).toBe(200);
    expect((await app.inject(base + "/" + register)).statusCode).toBe(200);
    expect(
      db
        .prepare("SELECT count(*) AS n FROM ot_duty_rows WHERE duty_entry_id=?")
        .get(entry.id)?.n,
    ).toBe(0);
    expect(db.prepare("SELECT number FROM trains").get()?.number).toBe("00042");
    expect(db.prepare("SELECT code FROM stations").get()?.code).toBe("AAA");
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  });

  it("rolls back failing dependent writes and sanitizes SQLite errors", async () => {
    const entry = await create();
    db.exec(`CREATE TRIGGER synthetic_fail AFTER INSERT ON ot_duty_rows
      BEGIN SELECT RAISE(ABORT, 'Synthetic private detail'); END`);
    const failed = await patch(entry.id, {
      description: "Synthetic changed",
      rows: { add: [{ dutyDate: "2026-12-06" }] },
    });
    expect(failed.statusCode).toBe(409);
    expect(failed.json().error.code).toBe("DUTY_CONSTRAINT");
    expect(failed.body).not.toContain("Synthetic private");
    expect((await app.inject(member + entry.id)).json()).toEqual(entry);
    expect((await post(train)).statusCode).toBe(409);
    expect((await app.inject(collection())).json().items).toEqual([entry]);
    db.exec("DROP TABLE ot_duty_rows");
    expect((await app.inject(member + entry.id)).json().error.code).toBe(
      "INTERNAL_ERROR",
    );
    expect((await app.inject("/api/health")).statusCode).toBe(200);
  });

  it("rolls back failed entry deletion including cascaded rows", async () => {
    const entry = await create();
    db.exec(`CREATE TRIGGER synthetic_delete_failure AFTER DELETE ON ot_duty_entries
      BEGIN SELECT RAISE(ABORT, 'Synthetic failure'); END`);
    expect((await del(entry.id)).json().error.code).toBe("DUTY_CONSTRAINT");
    expect((await app.inject(member + entry.id)).json()).toEqual(entry);
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  });

  it("exercises HTTP register period and deletion protections with actual duty API records", async () => {
    const entry = await create();
    const target = base + "/" + register;
    const other = await app.inject({
      method: "POST",
      url: base,
      payload: { periodFrom: "2026-12-01" },
    });
    expect(
      (
        await app.inject({
          method: "PATCH",
          url: target,
          payload: { periodFrom: "2026-12-06" },
        })
      ).json().error.code,
    ).toBe("REGISTER_PERIOD_CONFLICT");
    expect(
      (await app.inject({ method: "DELETE", url: target })).json().error.code,
    ).toBe("REGISTER_DELETE_CONFIRMATION_REQUIRED");
    expect(
      (await app.inject({ method: "DELETE", url: target + "?confirm=true" }))
        .statusCode,
    ).toBe(204);
    expect((await app.inject(member + entry.id)).statusCode).toBe(404);
    expect((await app.inject(base + "/" + other.json().id)).statusCode).toBe(
      200,
    );
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  });
});

it("reports busy writes and persists a duty after closing and reopening", async () => {
  const root = mkdtempSync(join(tmpdir(), "otta-duty-api-"));
  const file = join(root, "test.db");
  const lock = initializeDatabase(file);
  const db = openDatabase(file);
  const app = createApp(config, { connection: db, owned: true });
  try {
    db.exec("PRAGMA busy_timeout = 0");
    const register = (
      await app.inject({
        method: "POST",
        url: base,
        payload: { periodFrom: "2026-12-01" },
      })
    ).json().id;
    const post = () =>
      app.inject({
        method: "POST",
        url: `${base}/${register}/entries`,
        payload: train,
      });
    const created = (await post()).json();
    lock.exec("BEGIN IMMEDIATE");
    try {
      const response = await post();
      expect(response.statusCode).toBe(503);
      expect(response.json().error.code).toBe("DATABASE_BUSY");
    } finally {
      lock.exec("ROLLBACK");
    }
    await app.close();
    expect(() => db.prepare("SELECT 1")).toThrow();
    const reopened = initializeDatabase(file);
    try {
      const later = createApp(config, { connection: reopened });
      try {
        expect((await later.inject(member + created.id)).json()).toEqual(
          created,
        );
      } finally {
        await later.close();
      }
    } finally {
      reopened.close();
    }
  } finally {
    await app.close();
    lock.close();
    rmSync(root, { recursive: true, force: true });
  }
});
