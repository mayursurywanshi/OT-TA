import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import {
  initializeDatabase,
  openDatabase,
} from "../../../../src/database/connection.js";
import { migrate } from "../../../../src/database/migrations.js";
import { initialMigration } from "../../../../src/database/migrations/001-initial.js";
import { createDutyService } from "../../../../src/modules/ot/duty-entry/duty.service.js";
import { createRegisterService } from "../../../../src/modules/ot/register/register.service.js";
import { createApp } from "../../../../src/app.js";
import { parseEnvironment } from "../../../../src/config/environment.js";
import {
  createBusinessHandlers,
  dispatchBusiness,
} from "../../../../src/electron/ipc/business.js";
import type { CreateDuty } from "../../../../../shared/validations/ot/duty-entry.js";

import { at, day, nineRowEntries, train } from "./nine-row-fixture.js";

function isolated(
  work: (
    db: ReturnType<typeof initializeDatabase>,
    duties: ReturnType<typeof createDutyService>,
    register: number,
  ) => void,
) {
  const db = initializeDatabase(":memory:");
  try {
    const register = createRegisterService(db).create({
      periodFrom: day(1),
    }).id;
    work(db, createDutyService(db), register);
  } finally {
    db.close();
  }
}

it("persists the nine owner rows across all six types and closes at 63:32", () => {
  isolated((db, duties, register) => {
    const ids = nineRowEntries.map(
      (input, index) =>
        duties.create(
          register,
          index === 5 ? { ...input, manualLateMemo: true } : input,
        ).id,
    );
    const result = duties.list(register, {}).items;
    const rows = result.flatMap((entry) => entry.rows);
    expect(rows.map((row) => row.calculatedDutyMinutes)).toEqual([
      480, 240, 767, 0, 0, 180, 450, 1440, 255,
    ]);
    expect(
      rows.map((row) => row.calculation?.effectiveProgressiveMinutes),
    ).toEqual([480, 720, 1487, 1487, 1487, 1667, 2117, 3557, 3812]);
    expect(result.at(-1)?.calculation).toMatchObject({
      status: "completed",
      closingProgressiveMinutes: 3812,
    });
    expect(rows[5]?.calculation?.journeyProjection).toMatchObject({
      departure: { state: "value" },
      arrival: { state: "not-applicable" },
    });
    expect(rows[6]).toMatchObject({
      lateMemoState: "required",
      calculation: { column8Marker: "Late Memo" },
    });
    expect(rows[1]?.lateMemoState).toBe("unknown");
    expect(
      db
        .prepare("SELECT count(*) AS count FROM ot_duty_rows WHERE generated=1")
        .get()?.count,
    ).toBe(9);
    duties.update(ids[5]!, {
      rows: {
        update: [
          {
            id: rows[6]!.id,
            nightInBed: false,
            periodicRestNote: "Synthetic note",
          },
        ],
      },
    });
    duties.update(ids[5]!, { actualArrivalAt: at(7, "06:31") });
    expect(
      duties
        .list(register, {})
        .items.flatMap((entry) => entry.rows.map(({ id }) => id)),
    ).toEqual(rows.map(({ id }) => id));
    expect(duties.get(ids[5]!).rows[1]?.rest).toMatchObject({
      nightInBed: false,
      periodicNote: "Synthetic note",
    });
  });
});

it("recalculates checkpoints, manual overrides and deletion without stale totals", () => {
  isolated((_db, duties, register) => {
    const first = duties.create(register, train(1, "08:00", "10:00"));
    const second = duties.create(register, train(2, "08:00", "10:00"));
    const id = first.rows[0]!.id;
    const changed = duties.update(first.id, {
      manualSignOnAt: at(1, "06:30"),
      rows: {
        update: [{ id, manualDutyMinutes: 0, progressiveOverrideMinutes: 30 }],
      },
    });
    expect(changed.timings.calculatedSignOnAt).toBe(at(1, "07:00"));
    expect(changed.calculation.effectiveSignOnAt).toBe(at(1, "06:30"));
    expect(changed.rows[0]).toMatchObject({
      calculatedDutyMinutes: 270,
      calculation: {
        effectiveDutyMinutes: 0,
        calculatedProgressiveMinutes: 0,
        effectiveProgressiveMinutes: 30,
      },
    });
    expect(duties.get(second.id).calculation.closingProgressiveMinutes).toBe(
      270,
    );
    duties.update(first.id, {
      manualSignOnAt: null,
      rows: {
        update: [
          { id, manualDutyMinutes: null, progressiveOverrideMinutes: null },
        ],
      },
    });
    expect(duties.get(second.id).calculation.closingProgressiveMinutes).toBe(
      480,
    );
    duties.delete(first.id);
    expect(duties.get(second.id).calculation.closingProgressiveMinutes).toBe(
      240,
    );
  });
});

it("persists safe incomplete source without presenting unknown Late Memo as known", () => {
  isolated((db, duties, register) => {
    const entry = duties.create(register, {
      dutyType: "TRAIN_DUTY",
      dutyDate: day(1),
      actualDepartureAt: at(1, "08:00"),
      rows: [{ dutyDate: day(1) }],
    });
    expect(entry.calculation).toMatchObject({
      status: "incomplete",
      closingProgressiveMinutes: null,
    });
    expect(entry.rows[0]).toMatchObject({
      calculatedDutyMinutes: null,
      lateMemoState: "unknown",
    });
    expect(
      db.prepare("SELECT recorded_departure_at FROM ot_duty_entries").get()
        ?.recorded_departure_at,
    ).toBeNull();
    const arrived = duties.update(entry.id, {
      actualArrivalAt: at(1, "10:00"),
    });
    expect(arrived.calculation).toMatchObject({
      status: "incomplete",
      effectiveSignOnAt: null,
    });
    const completed = duties.update(entry.id, {
      manualSignOnAt: at(1, "07:00"),
      actualArrivalAt: at(1, "10:00"),
    });
    expect(completed.calculation.status).toBe("completed");
    expect(completed.rows[0]).toMatchObject({
      id: entry.rows[0]?.id,
      lateMemoState: "unknown",
      calculatedDutyMinutes: 240,
    });
  });
});

it("rolls back conflicting or failed writes, including generated IDs and source data", () => {
  isolated((db, duties, register) => {
    const original = duties.create(register, train(1, "08:00", "10:00"));
    expect(() => duties.create(register, train(1, "08:00", "10:00"))).toThrow(
      expect.objectContaining({
        issues: expect.arrayContaining([
          expect.objectContaining({
            detail: expect.objectContaining({
              code: "DUPLICATE_JOURNEY_CONTRIBUTION",
            }),
          }),
          expect.objectContaining({
            detail: expect.objectContaining({
              code: "OVERLAPPING_DUTY_INTERVAL",
            }),
          }),
        ]),
      }),
    );
    db.exec(`CREATE TRIGGER synthetic_persistence_failure BEFORE UPDATE OF late_memo_state ON ot_duty_rows
      WHEN NEW.duty_date = '2026-12-03' BEGIN SELECT RAISE(ABORT, 'synthetic'); END`);
    const sequence = db
      .prepare("SELECT last_id FROM ot_duty_row_sequence")
      .get()?.last_id;
    expect(() =>
      duties.create(register, train(2, "22:00", "06:00", 3)),
    ).toThrow(expect.objectContaining({ code: "DUTY_CONSTRAINT" }));
    expect(duties.list(register, {}).items).toEqual([original]);
    expect(
      db.prepare("SELECT last_id FROM ot_duty_row_sequence").get()?.last_id,
    ).toBe(sequence);
  });
});

it("requires resolution before removing a generated row with manual rest, and never reuses that ID", () => {
  isolated((_db, duties, register) => {
    const original = duties.create(register, train(1, "22:00", "06:00", 3));
    expect(
      original.rows.map(({ calculatedDutyMinutes }) => calculatedDutyMinutes),
    ).toEqual([180, 1440, 420]);
    const kept = original.rows[1]!.id;
    duties.update(original.id, {
      rows: { update: [{ id: kept, nightInBed: false }] },
    });
    const shorten = {
      scheduledArrivalAt: at(1, "22:30"),
      actualArrivalAt: at(1, "22:30"),
    };
    expect(() => duties.update(original.id, shorten)).toThrow(
      expect.objectContaining({ code: "DUTY_CALCULATION_CONFLICT" }),
    );
    expect(duties.get(original.id).rows.map(({ id }) => id)).toEqual(
      original.rows.map(({ id }) => id),
    );
    duties.update(original.id, {
      rows: { update: [{ id: kept, nightInBed: null }] },
    });
    expect(
      duties.update(original.id, shorten).rows.map(({ id }) => id),
    ).toEqual([original.rows[0]?.id]);
    const expanded = duties.update(original.id, {
      scheduledArrivalAt: at(3, "06:00"),
      actualArrivalAt: at(3, "06:00"),
    });
    expect(expanded.rows[1]!.id).toBeGreaterThan(original.rows[2]!.id);
  });
});

it("migrates an isolated legacy copy without changing IDs, manual values or historical meaning", () => {
  const dir = mkdtempSync(join(tmpdir(), "otta-calculation-"));
  try {
    const original = join(dir, "legacy.db");
    const legacy = openDatabase(original);
    try {
      migrate(legacy, [initialMigration]);
      legacy.exec(`
        INSERT INTO ot_registers(id, period_from) VALUES (9, '2026-12-01');
        INSERT INTO ot_duty_entries(id, register_id, entry_order, duty_type, duty_date, manual_sign_on_at)
          VALUES (37, 9, 0, 'IN_ROUTE', '2026-12-01', '2026-12-01T07:00');
        INSERT INTO ot_duty_rows(id, register_id, duty_entry_id, duty_date, row_order, late_memo, manual_duty_minutes, night_in_bed)
          VALUES (81, 9, 37, '2026-12-01', 0, 1, 0, 0);
      `);
    } finally {
      legacy.close();
    }
    const copied = join(dir, "copy.db");
    copyFileSync(original, copied);
    initializeDatabase(copied).close();
    const readOnly = openDatabase(copied, true);
    try {
      const duty = createDutyService(readOnly).get(37);
      expect(duty).toMatchObject({
        inRouteClassification: "unknown",
        calculation: { status: "legacy" },
        overrides: { signOnAt: at(1, "07:00") },
        rows: [
          {
            id: 81,
            dutyEntryId: 37,
            lateMemo: true,
            lateMemoState: "unknown",
            overrides: { dutyMinutes: 0 },
            rest: { nightInBed: false },
          },
        ],
      });
      expect(createDutyService(readOnly).list(9, {}).items).toEqual([duty]);
    } finally {
      readOnly.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("returns identical calculation projections and structured conflicts through REST and IPC", async () => {
  const db = initializeDatabase(":memory:");
  const app = createApp(parseEnvironment({ NODE_ENV: "test" }), {
    connection: db,
  });
  try {
    const register = createRegisterService(db).create({
      periodFrom: day(1),
    }).id;
    const handlers = createBusinessHandlers(db);
    const payload = train(1, "22:00", "06:00", 2, "06:16");
    const created = await app.inject({
      method: "POST",
      url: `/api/ot/registers/${register}/entries`,
      payload,
    });
    expect(created.statusCode).toBe(201);
    const result = created.json();
    expect(
      dispatchBusiness(true, handlers, "ot:duty:get", [result.id]),
    ).toEqual({ ok: true, data: result });
    const conflict = train(14, "22:00", "06:00", 15);
    const rejected = await app.inject({
      method: "POST",
      url: `/api/ot/registers/${register}/entries`,
      payload: conflict,
    });
    expect(rejected.statusCode).toBe(409);
    expect(
      dispatchBusiness(true, handlers, "ot:duty:create", [register, conflict]),
    ).toEqual({ ok: false, error: rejected.json().error });
  } finally {
    await app.close();
    db.close();
  }
});

it("reorders occupied same-day positions without changing row identity or checkpoint association", () => {
  isolated((_db, duties, register) => {
    const first = duties.create(register, train(1, "08:00", "10:00"));
    const second = duties.create(register, train(1, "16:00", "18:00"));
    const row = first.rows[0]!;
    const other = second.rows[0]!;
    duties.update(first.id, {
      rows: { update: [{ id: row.id, progressiveOverrideMinutes: 0 }] },
    });
    expect(duties.get(second.id).calculation.closingProgressiveMinutes).toBe(
      240,
    );
    const reordered = duties.update(first.id, {
      rows: { update: [{ id: row.id, order: other.order }] },
    });
    expect(reordered.calculation.closingProgressiveMinutes).toBe(0);
    expect(reordered.rows[0]).toMatchObject({
      id: row.id,
      order: other.order,
      overrides: { progressiveMinutes: 0 },
    });
    expect(duties.get(second.id).rows[0]).toMatchObject({
      id: other.id,
      order: row.order,
    });
    expect(() =>
      duties.update(second.id, { rows: { remove: [other.id] } }),
    ).toThrow(
      expect.objectContaining({
        issues: expect.arrayContaining([
          expect.objectContaining({
            detail: { code: "GENERATED_ROW_STILL_REQUIRED", rowId: other.id },
          }),
        ]),
      }),
    );
  });
});

it("accepts recorded Maintenance signing while keeping unresolved In Route and out-of-period checks", () => {
  isolated((_db, duties, register) => {
    const conflict = (input: CreateDuty, code: string) =>
      expect(() => duties.create(register, input)).toThrow(
        expect.objectContaining({
          code: "DUTY_CALCULATION_CONFLICT",
          issues: expect.arrayContaining([
            expect.objectContaining({
              detail: expect.objectContaining({ code }),
            }),
          ]),
        }),
      );
    const draft = duties.create(register, {
      dutyDate: day(1),
      dutyType: "IN_ROUTE",
    });
    expect(draft.calculation).toMatchObject({ status: "incomplete" });
    const partial = {
      dutyDate: day(1),
      dutyType: "IN_ROUTE" as const,
      manualSignOnAt: at(1, "07:00"),
      manualSignOffAt: at(1, "11:00"),
    };
    conflict(partial, "AMBIGUOUS_IN_ROUTE_CLASSIFICATION");
    expect(
      duties.update(draft.id, {
        ...partial,
        inRouteClassification: "partial-day",
      }).rows[0]?.calculatedDutyMinutes,
    ).toBe(240);
    expect(
      duties.create(register, {
        dutyDate: day(2),
        dutyType: "MAINTENANCE",
        manualSignOnAt: at(2, "09:00"),
        manualSignOffAt: at(2, "16:00"),
      }).rows[0]?.calculation,
    ).toMatchObject({
      effectiveDutyMinutes: 420,
      effectiveProgressiveMinutes: 660,
    });
    conflict(
      { ...train(14, "16:00", "23:55"), actualArrivalAt: at(15, "00:10") },
      "OUT_OF_PERIOD_DUTY",
    );
    expect(duties.list(register, {}).items).toHaveLength(2);
  });
});

it("reopens completed allocations through a managed read-only connection", () => {
  const dir = mkdtempSync(join(tmpdir(), "otta-calculation-reopen-"));
  try {
    const file = join(dir, "reopen.db");
    const first = initializeDatabase(file);
    let saved: ReturnType<ReturnType<typeof createDutyService>["get"]>;
    try {
      const register = createRegisterService(first).create({
        periodFrom: day(1),
      });
      saved = createDutyService(first).create(
        register.id,
        train(1, "22:00", "06:00", 2),
      );
      expect(saved.calculation.closingProgressiveMinutes).toBe(600);
    } finally {
      first.close();
    }
    const reopened = openDatabase(file, true);
    try {
      expect(createDutyService(reopened).get(saved.id)).toEqual(saved);
    } finally {
      reopened.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("recalculates in-period register shifts and rejects shifts excluding generated rows", () => {
  isolated((db, duties, register) => {
    const entry = duties.create(register, train(3, "22:00", "06:00", 4));
    const registers = createRegisterService(db);
    expect(registers.update(register, { periodFrom: day(3) }).period.from).toBe(
      day(3),
    );
    expect(duties.get(entry.id)).toEqual(entry);
    expect(() => registers.update(register, { periodFrom: day(4) })).toThrow(
      expect.objectContaining({ code: "REGISTER_PERIOD_CONFLICT" }),
    );
    expect(registers.get(register).period.from).toBe(day(3));
    expect(duties.get(entry.id)).toEqual(entry);
  });
});

it.each(["REST", "IPC"] as const)(
  "produces the owner’s 63:32 register through %s",
  async (transport) => {
    const db = initializeDatabase(":memory:");
    const app = createApp(parseEnvironment({ NODE_ENV: "test" }), {
      connection: db,
    });
    try {
      const register = createRegisterService(db).create({
        periodFrom: day(1),
      }).id;
      const handlers = createBusinessHandlers(db);
      const url = `/api/ot/registers/${register}/entries`;
      for (const payload of nineRowEntries) {
        if (transport === "REST") {
          expect(
            (await app.inject({ method: "POST", url, payload })).statusCode,
          ).toBe(201);
        } else {
          expect(
            dispatchBusiness(true, handlers, "ot:duty:create", [
              register,
              payload,
            ]).ok,
          ).toBe(true);
        }
      }
      const expectedClose = {
        items: expect.arrayContaining([
          expect.objectContaining({
            calculation: expect.objectContaining({
              status: "completed",
              closingProgressiveMinutes: 3812,
            }),
          }),
        ]),
      };
      if (transport === "REST") {
        expect((await app.inject(url)).json()).toMatchObject(expectedClose);
      } else {
        expect(
          dispatchBusiness(true, handlers, "ot:duty:list", [register]),
        ).toMatchObject({ ok: true, data: expectedClose });
      }
      expect(
        db.prepare("SELECT count(*) AS count FROM ot_duty_rows").get()?.count,
      ).toBe(9);
    } finally {
      await app.close();
      db.close();
    }
  },
);

it.each([
  [15, 360, "not-required"],
  [16, 376, "required"],
] as const)(
  "keeps REST and IPC in agreement at an arrival delay of %i minutes",
  async (delay, minutes, memo) => {
    const db = initializeDatabase(":memory:");
    const app = createApp(parseEnvironment({ NODE_ENV: "test" }), {
      connection: db,
    });
    try {
      const register = createRegisterService(db).create({
        periodFrom: day(1),
      }).id;
      const result = await app.inject({
        method: "POST",
        url: `/api/ot/registers/${register}/entries`,
        payload: {
          ...train(1, "08:00", "12:00", 1, `12:${delay}`),
          manualLateMemo: memo === "required",
        },
      });
      expect(result.statusCode).toBe(201);
      const data = result.json();
      expect(data).toMatchObject({
        calculation: {
          effectiveSignOnAt: at(1, "07:00"),
          closingProgressiveMinutes: minutes,
        },
        rows: [{ calculatedDutyMinutes: minutes, lateMemoState: memo }],
      });
      expect(
        dispatchBusiness(true, createBusinessHandlers(db), "ot:duty:get", [
          data.id,
        ]),
      ).toEqual({ ok: true, data });
    } finally {
      await app.close();
      db.close();
    }
  },
);

it("corrects an earlier automatic Sign On on read and preserves explicit signing", () => {
  isolated((db, duties, register) => {
    const entry = duties.create(register, {
      ...train(1, "16:10", "20:00"),
      scheduledDepartureAt: at(1, "16:00"),
    });
    db.prepare(
      "UPDATE ot_duty_entries SET calculated_sign_on_at = ? WHERE id = ?",
    ).run(at(1, "15:10"), entry.id);
    db.prepare(
      "UPDATE ot_duty_rows SET calculated_duty_minutes = 350 WHERE duty_entry_id = ?",
    ).run(entry.id);
    const reopened = createDutyService(db).get(entry.id);
    expect(reopened.timings.calculatedSignOnAt).toBe(at(1, "15:00"));
    expect(reopened.calculation.effectiveSignOnAt).toBe(at(1, "15:00"));
    expect(reopened.rows[0]?.calculation).toMatchObject({
      effectiveDutyMinutes: 360,
      effectiveProgressiveMinutes: 360,
    });
    expect(
      duties.update(entry.id, { manualSignOnAt: at(1, "15:10") }).calculation
        .effectiveSignOnAt,
    ).toBe(at(1, "15:10"));
  });
});

it("places automatic Sign On on the previous day for a scheduled midnight departure", () => {
  isolated((_db, duties, register) => {
    const entry = duties.create(register, {
      ...train(2, "00:40", "04:00"),
      scheduledDepartureAt: at(2, "00:30"),
    });
    expect(entry.calculation.effectiveSignOnAt).toBe(at(1, "23:30"));
    expect(
      entry.rows.map((row) => [
        row.dutyDate,
        row.calculation?.effectiveDutyMinutes,
      ]),
    ).toEqual([
      [day(1), 30],
      [day(2), 300],
    ]);
  });
});
