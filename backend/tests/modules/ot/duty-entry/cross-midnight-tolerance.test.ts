import { expect, it } from "vitest";
import { initializeDatabase } from "../../../../src/database/connection.js";
import { createDutyService } from "../../../../src/modules/ot/duty-entry/duty.service.js";
import { createRegisterService } from "../../../../src/modules/ot/register/register.service.js";

const day = "2026-12-06";
const next = "2026-12-07";
const train = {
  dutyType: "TRAIN_DUTY",
  dutyDate: day,
  trainNumber: "00123",
  fromStationCode: "NED",
  toStationCode: "ASR",
  scheduledDepartureAt: day + "T22:00",
  actualDepartureAt: day + "T22:00",
  scheduledArrivalAt: day + "T23:55",
  actualArrivalAt: next + "T00:10",
} as const;

function isolated(
  work: (db: ReturnType<typeof initializeDatabase>, register: number) => void,
) {
  const db = initializeDatabase(":memory:");
  try {
    const register = createRegisterService(db).create({
      periodFrom: "2026-12-01",
    });
    work(db, register.id);
  } finally {
    db.close();
  }
}

it.each([
  [
    "A",
    day + "T23:55",
    next + "T00:10",
    day + "T23:55",
    next + "T00:55",
    55,
    false,
  ],
  [
    "B",
    day + "T23:55",
    next + "T00:11",
    next + "T00:11",
    next + "T01:11",
    71,
    true,
  ],
  [
    "C",
    next + "T00:05",
    day + "T23:59",
    next + "T00:05",
    next + "T01:05",
    65,
    false,
  ],
] as const)(
  "persists cross-midnight tolerance scenario %s",
  (_id, scheduled, actual, recorded, off, minutes, memo) => {
    isolated((db, register) => {
      const service = createDutyService(db);
      const entry = service.create(register, {
        ...train,
        manualLateMemo: memo,
        scheduledArrivalAt: scheduled,
        actualArrivalAt: actual,
      });
      expect(entry.timings).toMatchObject({
        actualArrivalAt: actual,
        recordedArrivalAt: recorded,
      });
      expect(entry.calculation).toMatchObject({
        effectiveSignOnAt: day + "T21:00",
        effectiveSignOffAt: off,
        closingProgressiveMinutes: 180 + minutes,
      });
      expect(entry.rows.map((row) => row.dutyDate)).toEqual([day, next]);
      expect(entry.rows.map((row) => row.calculatedDutyMinutes)).toEqual([
        180,
        minutes,
      ]);
      const event = entry.rows.find(
        (row) => row.dutyDate === actual.slice(0, 10),
      )!;
      expect(event.calculation?.journeyProjection).toMatchObject({
        toStation: { value: { code: "ASR" } },
        arrival: { state: "value", value: recorded },
      });
      expect(
        entry.rows
          .filter((row) => row.lateMemoState === "required")
          .map((row) => row.dutyDate),
      ).toEqual(memo ? [next] : []);
      expect(db.prepare("pragma integrity_check").get()?.integrity_check).toBe(
        "ok",
      );
      expect(db.prepare("pragma foreign_key_check").all()).toEqual([]);
    });
  },
);

it.each([
  ["2026-12-06", "2026-12-07", "2026-12-01"],
  ["2026-04-30", "2026-05-01", "2026-04-27"],
  ["2026-12-31", "2027-01-01", "2026-12-27"],
  ["2028-02-29", "2028-03-01", "2028-02-27"],
  ["2028-02-28", "2028-02-29", "2028-02-27"],
])(
  "preserves midnight event and signing dates from %s to %s",
  (first, second, periodFrom) => {
    isolated((db) => {
      const register = createRegisterService(db).create({ periodFrom });
      const entry = createDutyService(db).create(register.id, {
        ...train,
        dutyDate: first,
        scheduledDepartureAt: first + "T22:00",
        actualDepartureAt: first + "T22:00",
        scheduledArrivalAt: first + "T23:59",
        actualArrivalAt: second + "T00:00",
      });
      expect(
        entry.rows.map((row) => [row.dutyDate, row.calculatedDutyMinutes]),
      ).toEqual([
        [first, 180],
        [second, 59],
      ]);
      expect(entry.rows[1]?.calculation?.journeyProjection?.arrival).toEqual({
        state: "value",
        value: first + "T23:59",
      });
      expect(entry.calculation.effectiveSignOffAt).toBe(second + "T00:59");
    });
  },
);

it("places exact midnight Sign Off on an event row without adding minutes", () => {
  isolated((db, register) => {
    const saved = createDutyService(db).create(register, {
      ...train,
      scheduledArrivalAt: day + "T23:00",
      actualArrivalAt: day + "T23:00",
      manualSignOffAt: next + "T00:00",
    });
    expect(saved.rows.map((row) => row.calculatedDutyMinutes)).toEqual([
      180,
      null,
    ]);
    expect(saved.rows[1]?.calculation?.journeyProjection?.signOff).toEqual({
      state: "value",
      value: next + "T00:00",
    });
    expect(saved.calculation.closingProgressiveMinutes).toBe(180);
  });
});

it.each([
  ["2026-12-08", [180, 1440, 376]],
  ["2026-12-09", [180, 1440, 1440, 376]],
] as const)("conserves multi-day minutes through %s", (last, minutes) => {
  isolated((db, register) => {
    const saved = createDutyService(db).create(register, {
      ...train,
      manualLateMemo: true,
      scheduledArrivalAt: last + "T05:00",
      actualArrivalAt: last + "T05:16",
    });
    expect(saved.rows.map((row) => row.calculatedDutyMinutes)).toEqual(minutes);
    expect(
      saved.rows
        .slice(1, -1)
        .every(
          (row) =>
            row.calculation?.journeyProjection?.representation === "in-route",
        ),
    ).toBe(true);
    expect(
      saved.rows.find((row) => row.lateMemoState === "required")?.dutyDate,
    ).toBe(last);
    expect(saved.calculation.closingProgressiveMinutes).toBe(
      minutes.reduce((a, b) => a + b, 0),
    );
  });
});

it("keeps event-only dates in register validation when signing ends before midnight", () => {
  isolated((db) => {
    const register = createRegisterService(db).create({
      periodFrom: "2026-11-23",
    });
    expect(() =>
      createDutyService(db).create(register.id, {
        ...train,
        manualSignOffAt: day + "T23:56",
      }),
    ).toThrow(
      expect.objectContaining({
        issues: expect.arrayContaining([
          expect.objectContaining({ detail: { code: "OUT_OF_PERIOD_DUTY" } }),
        ]),
      }),
    );
    expect(db.prepare("select count(*) n from ot_duty_entries").get()?.n).toBe(
      0,
    );
  });
});

it("rolls back an interrupted tolerance edit and preserves row IDs, explicit zero and checkpoint", () => {
  isolated((db, register) => {
    const service = createDutyService(db);
    const saved = service.create(register, {
      ...train,
      actualArrivalAt: next + "T00:11",
    });
    const rowId = saved.rows[1]!.id;
    const before = service.update(saved.id, {
      rows: {
        update: [
          { id: rowId, manualDutyMinutes: 0, progressiveOverrideMinutes: 300 },
        ],
      },
    });
    db.exec(
      "CREATE TRIGGER synthetic_train06_failure BEFORE UPDATE ON ot_duty_rows BEGIN SELECT RAISE(ABORT,'synthetic'); END;",
    );
    expect(() =>
      service.update(saved.id, { actualArrivalAt: train.actualArrivalAt }),
    ).toThrow();
    expect(service.get(saved.id)).toEqual(before);
    db.exec("DROP TRIGGER synthetic_train06_failure;");
    const corrected = service.update(saved.id, {
      actualArrivalAt: train.actualArrivalAt,
    });
    expect(corrected.rows.map((row) => row.id)).toEqual(
      before.rows.map((row) => row.id),
    );
    expect(corrected.rows[1]).toMatchObject({
      calculatedDutyMinutes: 55,
      overrides: { dutyMinutes: 0, progressiveMinutes: 300 },
    });
    expect(corrected.calculation.closingProgressiveMinutes).toBe(300);
    const reverted = service.update(saved.id, {
      actualArrivalAt: next + "T00:11",
      rows: {
        update: [
          {
            id: rowId,
            manualDutyMinutes: null,
            progressiveOverrideMinutes: null,
          },
        ],
      },
    });
    expect(reverted.rows.map((row) => row.id)).toEqual(
      before.rows.map((row) => row.id),
    );
    expect(reverted.calculation.closingProgressiveMinutes).toBe(251);
    service.delete(saved.id);
    expect(db.prepare("select count(*) n from ot_duty_rows").get()?.n).toBe(0);
    expect(db.prepare("pragma foreign_key_check").all()).toEqual([]);
  });
});

it("rejects a retained scheduled arrival outside the register even with an in-period manual Sign Off", () => {
  isolated((db) => {
    const register = createRegisterService(db).create({
      periodFrom: "2026-11-23",
    });
    const service = createDutyService(db);
    expect(() =>
      service.create(register.id, {
        ...train,
        scheduledArrivalAt: next + "T00:05",
        actualArrivalAt: day + "T23:55",
        manualSignOffAt: day + "T23:59",
      }),
    ).toThrow(
      expect.objectContaining({
        issues: expect.arrayContaining([
          expect.objectContaining({ detail: { code: "OUT_OF_PERIOD_DUTY" } }),
        ]),
      }),
    );
    expect(service.list(register.id, {}).items).toEqual([]);
  });
});
