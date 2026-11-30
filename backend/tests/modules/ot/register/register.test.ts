import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../../../src/app.js";
import { parseEnvironment } from "../../../../src/config/environment.js";
import {
  initializeDatabase,
  openDatabase,
} from "../../../../src/database/connection.js";
import { transaction } from "../../../../src/database/migrations.js";
import { deriveRegisterPeriod } from "../../../../src/modules/ot/register/register.service.js";

const base = "/api/ot/registers";
const config = parseEnvironment({ NODE_ENV: "test" });

describe("calendar period", () => {
  it("rejects invalid service-layer input independently of Fastify", () => {
    expect(() => deriveRegisterPeriod("2026-02-29")).toThrow(
      "The register start date is invalid.",
    );
  });

  it.each([
    ["2026-12-25", "2027-01-07"],
    ["2026-06-25", "2026-07-08"],
    ["2028-02-20", "2028-03-04"],
  ])("calculates 14 inclusive days from %s", (from, to) => {
    expect(deriveRegisterPeriod(from).to).toBe(to);
  });
});

describe("register REST API", () => {
  let db: ReturnType<typeof initializeDatabase>;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    db = initializeDatabase(":memory:");
    app = createApp(config, { connection: db });
  });

  afterEach(async () => {
    await app.close();
    expect(db.prepare("SELECT 1 AS n").get()?.n).toBe(1);
    db.close();
  });

  async function create(periodFrom = "2026-12-25", extra = {}) {
    const response = await app.inject({
      method: "POST",
      url: base,
      payload: { periodFrom, ...extra },
    });
    expect(response.statusCode).toBe(201);
    return response;
  }

  function addDuty(id: number) {
    const entry = db
      .prepare(
        `
      INSERT INTO ot_duty_entries(register_id, entry_order, duty_type, duty_date)
      VALUES (?, 0, 'OTHER', '2027-01-01') RETURNING id
    `,
      )
      .get(id)?.id;
    db.prepare(
      `
      INSERT INTO ot_duty_rows(register_id, duty_entry_id, duty_date, row_order)
      VALUES (?, ?, '2027-01-07', 0)
    `,
    ).run(id, Number(entry));
  }

  it("creates and retrieves a trimmed header with leading zeros and nullable draft fields", async () => {
    const response = await create("2026-12-25", {
      employeeName: " Synthetic User ",
      pfNumber: " 00012 ",
      accountOrTicketNumber: "000098",
      designation: null,
      headquarters: "  ",
    });
    const id = response.json().id;
    expect(response.headers.location).toBe(base + "/" + id);
    expect(response.json()).toMatchObject({
      period: { from: "2026-12-25", to: "2027-01-07", month: 12, year: 2026 },
      employee: {
        name: "Synthetic User",
        pfNumber: "00012",
        accountOrTicketNumber: "000098",
        designation: null,
        headquarters: null,
        shedOrYard: null,
      },
    });
    const retrieved = await app.inject(response.headers.location as string);
    expect(retrieved.statusCode).toBe(200);
    expect(retrieved.json()).toEqual(response.json());
  });

  it.each([
    {},
    { periodFrom: "2026-02-29" },
    { periodFrom: "2026-04-31" },
    { periodFrom: "9999-12-19" },
    { periodFrom: 1 },
    { periodFrom: "2026-12-25", pfNumber: 123 },
    { periodFrom: "2026-12-25", periodTo: "2027-01-07" },
    { periodFrom: "2026-12-25", designation: "x".repeat(121) },
  ])("rejects invalid create data %j", async (payload) => {
    const response = await app.inject({ method: "POST", url: base, payload });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe("REQUEST_ERROR");
  });

  it("returns empty results, paginates overlapping periods, and sorts ties by ID", async () => {
    expect((await app.inject(base)).json()).toEqual({
      items: [],
      pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
    });
    const first = (await create("2026-12-25", { pfNumber: "00002" })).json().id;
    const second = (await create("2026-12-25")).json().id;
    const newest = (await create("2027-01-02")).json().id;
    const all = (await app.inject(base)).json();
    expect(all.items.map((item: { id: number }) => item.id)).toEqual([
      newest,
      second,
      first,
    ]);
    expect(all.items[2]).not.toHaveProperty("employee");
    expect(all.items[2]).not.toHaveProperty("pfNumber");
    const page = (await app.inject(base + "?page=2&limit=2")).json();
    expect(page.items.map((item: { id: number }) => item.id)).toEqual([first]);
    expect(page.pagination).toEqual({
      page: 2,
      limit: 2,
      total: 3,
      totalPages: 2,
    });
    expect((await app.inject(base + "?page=3&limit=2")).json().items).toEqual(
      [],
    );
  });

  it("filters periods crossing months and years with inclusive overlap", async () => {
    const crossing = (await create()).json().id;
    const jan = (await create("2026-01-01")).json().id;
    const endOfJan = (await create("2027-01-30")).json().id;
    for (const [query, expected] of [
      ["year=2027", [endOfJan, crossing]],
      ["month=1", [endOfJan, crossing, jan]],
      ["year=2026&month=1", [jan]],
      ["year=2027&month=2", [endOfJan]],
      ["fromDate=2027-01-07&toDate=2027-01-07", [crossing]],
      ["toDate=2026-01-01", [jan]],
    ] as const) {
      const response = await app.inject(base + "?" + query);
      expect(response.statusCode).toBe(200);
      expect(
        response.json().items.map((item: { id: number }) => item.id),
      ).toEqual(expected);
    }
  });

  it.each([
    "page=0",
    "limit=101",
    "page=1.2",
    "month=13",
    "year=0",
    "page=1&page=2",
    "fromDate=2027-01-01&toDate=2026-12-31",
    "toDate=2026-02-29",
    "order=asc",
  ])("rejects invalid query %s", async (query) => {
    expect((await app.inject(base + "?" + query)).statusCode).toBe(400);
  });

  it.each([
    ["GET", undefined],
    ["PATCH", { designation: "Synthetic" }],
    ["DELETE", undefined],
  ] as const)(
    "returns not found or invalid ID for %s",
    async (method, payload) => {
      const missing = await app.inject({ method, url: base + "/123", payload });
      expect(missing.statusCode).toBe(404);
      expect(missing.json()).toEqual({
        error: {
          code: "REGISTER_NOT_FOUND",
          message: "OT register not found.",
        },
      });
      for (const id of ["0", "abc", "9007199254740992"]) {
        expect(
          (await app.inject({ method, url: base + "/" + id, payload }))
            .statusCode,
        ).toBe(400);
      }
    },
  );

  it("partially updates fields and timestamps, derives a new period, and can clear details", async () => {
    const original = (
      await create(undefined, {
        employeeName: "Synthetic",
        pfNumber: "00001",
        headquarters: "TEST",
      })
    ).json();
    const patch = await app.inject({
      method: "PATCH",
      url: base + "/" + original.id,
      payload: {
        periodFrom: "2028-02-20",
        employeeName: null,
        headquarters: " Updated ",
      },
    });
    expect(patch.statusCode).toBe(200);
    expect(patch.json()).toMatchObject({
      createdAt: original.createdAt,
      period: { from: "2028-02-20", to: "2028-03-04", month: 2, year: 2028 },
      employee: { name: null, headquarters: "Updated", pfNumber: "00001" },
    });
    expect(Date.parse(patch.json().updatedAt)).toBeGreaterThan(
      Date.parse(original.updatedAt),
    );
  });

  it.each([
    {},
    { id: 2 },
    { createdAt: "now" },
    { updatedAt: "now" },
    { periodFrom: null },
    { employeeName: false },
  ])("rejects invalid patch %j", async (payload) => {
    const { id } = (await create()).json();
    expect(
      (await app.inject({ method: "PATCH", url: base + "/" + id, payload }))
        .statusCode,
    ).toBe(400);
  });

  it("protects rows even when the duty entry itself is within the new period", async () => {
    const { id } = (await create()).json();
    addDuty(id);
    const response = await app.inject({
      method: "PATCH",
      url: base + "/" + id,
      payload: { periodFrom: "2026-12-20" },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe("REGISTER_PERIOD_CONFLICT");
    expect((await app.inject(base + "/" + id)).json().period.from).toBe(
      "2026-12-25",
    );
    expect(db.prepare("SELECT count(*) AS n FROM ot_duty_rows").get()?.n).toBe(
      1,
    );
  });

  it("deletes empty registers and requires explicit confirmation before cascading duties", async () => {
    const empty = (await create()).json().id;
    const populated = (await create()).json().id;
    const unrelated = (await create()).json().id;
    addDuty(populated);
    db.exec(
      "INSERT INTO stations(code, name) VALUES ('SYN','Synthetic'); INSERT INTO trains(number) VALUES ('00001')",
    );
    const remove = (id: number, suffix = "") =>
      app.inject({ method: "DELETE", url: base + "/" + id + suffix });
    const deleted = await remove(empty);
    expect(deleted.statusCode).toBe(204);
    expect(deleted.body).toBe("");
    expect((await app.inject(base + "/" + empty)).statusCode).toBe(404);
    const unconfirmed = await remove(populated, "?confirm=false");
    expect(unconfirmed.statusCode).toBe(409);
    expect(unconfirmed.json().error.code).toBe(
      "REGISTER_DELETE_CONFIRMATION_REQUIRED",
    );
    expect((await remove(populated, "?confirm=yes")).statusCode).toBe(400);
    expect((await remove(populated, "?confirm=true")).statusCode).toBe(204);
    expect(db.prepare("SELECT * FROM ot_duty_entries").all()).toEqual([]);
    expect(db.prepare("SELECT * FROM ot_duty_rows").all()).toEqual([]);
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    expect((await app.inject(base + "/" + unrelated)).statusCode).toBe(200);
    expect(db.prepare("SELECT number FROM trains").get()?.number).toBe("00001");
    expect(db.prepare("SELECT code FROM stations").get()?.code).toBe("SYN");
  });

  it("rolls back a constrained delete and redacts SQLite diagnostics", async () => {
    const { id } = (await create()).json();
    addDuty(id);
    db.exec(`CREATE TRIGGER synthetic_restrict AFTER DELETE ON ot_registers
      BEGIN SELECT RAISE(ABORT, 'Synthetic private diagnostic'); END`);
    const result = await app.inject({
      method: "DELETE",
      url: base + "/" + id + "?confirm=true",
    });
    expect(result.statusCode).toBe(409);
    expect(result.json().error.code).toBe("REGISTER_CONSTRAINT");
    expect(result.body).not.toContain("Synthetic private");
    expect((await app.inject(base + "/" + id)).statusCode).toBe(200);
    expect(db.prepare("SELECT count(*) AS n FROM ot_duty_rows").get()?.n).toBe(
      1,
    );
  });

  it("binds SQL-looking employee text and rejects SQL-looking route inputs", async () => {
    const synthetic = "Synthetic ' OR 1=1 --";
    expect(
      (await create(undefined, { employeeName: synthetic })).json().employee
        .name,
    ).toBe(synthetic);
    expect((await app.inject(base + "/1%20OR%201%3D1")).statusCode).toBe(400);
    expect((await app.inject(base)).json().pagination.total).toBe(1);
  });

  it("sanitizes unexpected SQLite errors and preserves the health endpoint", async () => {
    db.exec("DROP TABLE ot_registers");
    const response = await app.inject(base);
    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected error occurred.",
      },
    });
    expect((await app.inject("/api/health")).statusCode).toBe(200);
  });
});

it("closes owned connections, reports busy writers, and persists data after reopening", async () => {
  const root = mkdtempSync(join(tmpdir(), "otta-register-api-"));
  const file = join(root, "test.db");
  const owner = initializeDatabase(file);
  const competitor = openDatabase(file);
  const app = createApp(config, { connection: competitor, owned: true });
  try {
    competitor.exec("PRAGMA busy_timeout = 0");
    expect(
      (
        await app.inject({
          method: "POST",
          url: base,
          payload: { periodFrom: "2026-12-25" },
        })
      ).statusCode,
    ).toBe(201);
    owner.exec("BEGIN IMMEDIATE");
    try {
      const busy = await app.inject({
        method: "POST",
        url: base,
        payload: { periodFrom: "2026-12-25" },
      });
      expect(busy.statusCode).toBe(503);
      expect(busy.json().error.code).toBe("DATABASE_BUSY");
    } finally {
      owner.exec("ROLLBACK");
    }
    await app.close();
    expect(() => competitor.prepare("SELECT 1")).toThrow();
    const reopened = initializeDatabase(file);
    try {
      expect(
        transaction(
          reopened,
          () =>
            reopened.prepare("SELECT count(*) AS n FROM ot_registers").get()?.n,
        ),
      ).toBe(1);
    } finally {
      reopened.close();
    }
  } finally {
    await app.close();
    owner.close();
    rmSync(root, { recursive: true, force: true });
  }
});
