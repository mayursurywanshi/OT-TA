import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import type { CalendarDutyRow } from "../../../../../shared/types/ot/duty-entry.js";
import {
  calculateRegister,
  type RegisterCalculationInput,
  type RegisterDutySnapshot,
} from "./calculate-register.js";

const register = { id: 4, from: "2026-12-01", to: "2026-12-14" };
const date = (day: number) => `2026-12-${String(day).padStart(2, "0")}`;
const at = (day: number, clock: string) => `${date(day)}T${clock}`;
const noTimings = {
  scheduledDepartureAt: null,
  actualDepartureAt: null,
  scheduledArrivalAt: null,
  actualArrivalAt: null,
};
const noOverrides = { dutyMinutes: null, progressiveMinutes: null };
const blankRest = {
  outStationMinutes: null,
  homeStationMinutes: null,
  periodicMinutes: null,
  nightInBed: null,
  periodicNote: null,
};

function duty(
  id: number,
  type: RegisterDutySnapshot["type"],
  day = id,
  fields: Partial<RegisterDutySnapshot> = {},
): RegisterDutySnapshot {
  return {
    id,
    type,
    registerId: 4,
    dutyDate: date(day),
    order: id,
    description: null,
    train: {
      number: null,
      from: { code: null, name: null },
      to: { code: null, name: null },
    },
    timings: noTimings,
    overrides: { signOnAt: null, signOffAt: null },
    ...fields,
  };
}

function train(
  id: number,
  day: number,
  departure: string,
  arrival: string,
  actualArrival = arrival,
  arrivalDay = day,
) {
  return duty(id, "TRAIN_DUTY", day, {
    train: {
      number: "00042",
      from: { code: "TEST-A", name: null },
      to: { code: "TEST-B", name: null },
    },
    timings: {
      scheduledDepartureAt: at(day, departure),
      actualDepartureAt: at(day, departure),
      scheduledArrivalAt: at(arrivalDay, arrival),
      actualArrivalAt: at(arrivalDay, actualArrival),
    },
  });
}

function physical(
  id: number,
  dutyEntryId: number,
  day: number,
  fields: Partial<CalendarDutyRow> = {},
): CalendarDutyRow {
  return {
    id,
    dutyEntryId,
    dutyDate: date(day),
    registerId: 4,
    order: 0,
    createdAt: "",
    updatedAt: "",
    runningMinutes: null,
    calculatedDutyMinutes: null,
    lateMemo: false,
    overrides: noOverrides,
    rest: blankRest,
    ...fields,
  };
}

const scenario: RegisterCalculationInput = {
  register,
  openingBalanceMinutes: 0,
  entries: [
    duty(1, "MAINTENANCE", 1, {
      overrides: { signOnAt: at(1, "09:00"), signOffAt: null },
    }),
    train(2, 2, "08:00", "10:00"),
    train(3, 3, "08:00", "18:47"),
    duty(4, "TR"),
    duty(5, "LAP"),
    train(6, 6, "22:00", "06:00", "06:30", 7),
    duty(7, "IN_ROUTE", 8, {
      inRouteClassification: "full-transit-day",
      train: { ...duty(7, "IN_ROUTE").train, number: "00042" },
    }),
    duty(8, "OTHER", 9, {
      description: "TEST other",
      overrides: { signOnAt: at(9, "09:00"), signOffAt: at(9, "13:15") },
    }),
  ],
  rows: [
    physical(101, 1, 1),
    physical(102, 2, 2),
    physical(103, 3, 3),
    physical(104, 4, 4),
    physical(105, 5, 5),
    physical(106, 6, 6, { lateMemo: true, runningMinutes: 0 }),
    physical(107, 6, 7, { runningMinutes: 240 }),
    physical(108, 7, 8),
    physical(109, 8, 9),
  ],
};

describe("unified register calculation", () => {
  it("produces the complete nine-row owner example across all six duty types", () => {
    const result = calculateRegister(scenario);
    expect(result).toMatchObject({
      status: "ready",
      issues: [],
      totalDutyMinutes: 3812,
      closingProgressiveMinutes: 3812,
    });
    expect(result.rows.map((r) => r.effectiveDutyMinutes)).toEqual([
      480, 240, 767, 0, 0, 180, 450, 1440, 255,
    ]);
    expect(result.rows.map((r) => r.effectiveProgressiveMinutes)).toEqual([
      480, 720, 1487, 1487, 1487, 1667, 2117, 3557, 3812,
    ]);
    expect(result.rows.map((r) => r.rowId)).toEqual(
      scenario.rows.map((r) => r.id),
    );
    expect(result.rows.filter((r) => r.column8Marker)).toMatchObject([
      {
        rowId: 107,
        date: date(7),
        column8Marker: "Late Memo",
        runningMinutes: 240,
      },
    ]);
    expect(result.rows[5]).toMatchObject({
      runningMinutes: 0,
      column8Marker: null,
      journeyProjection: {
        fromStation: { state: "value" },
        toStation: { state: "not-applicable" },
        signOff: { state: "not-applicable" },
      },
    });
    expect(result.rows[6]).toMatchObject({
      journeyProjection: {
        fromStation: { state: "not-applicable" },
        toStation: { state: "value" },
        signOn: { state: "not-applicable" },
      },
    });
    expect(result.persistencePlan?.rows).toEqual(result.rows);
  });

  it("preserves manual signing, duty, progressive checkpoints and rest separately", () => {
    const entry = {
      ...train(1, 1, "08:00", "12:00"),
      overrides: { signOnAt: at(1, "06:30"), signOffAt: null },
    };
    const manual = physical(11, 1, 1, {
      overrides: { dutyMinutes: 0, progressiveMinutes: 0 },
      rest: {
        ...blankRest,
        outStationMinutes: 90,
        homeStationMinutes: 0,
        nightInBed: false,
        periodicNote: "TEST rest",
      },
    });
    const input = {
      register,
      entries: [entry, duty(2, "TR", 2)],
      rows: [manual, physical(12, 2, 2)],
      openingBalanceMinutes: 100,
    };
    const result = calculateRegister(input);
    expect(result.entries[0]?.signing).toMatchObject({
      calculatedSignOnAt: at(1, "07:00"),
      manualSignOnAt: at(1, "06:30"),
      effectiveSignOnAt: at(1, "06:30"),
      effectiveSignOffAt: at(1, "13:00"),
    });
    expect(result.rows[0]).toMatchObject({
      calculatedDutyMinutes: 390,
      effectiveDutyMinutes: 0,
      calculatedProgressiveMinutes: 100,
      effectiveProgressiveMinutes: 0,
      rest: manual.rest,
    });
    expect(result.rows[1]?.effectiveProgressiveMinutes).toBe(0);
    const cleared = calculateRegister({
      ...input,
      entries: [
        { ...entry, overrides: { signOnAt: null, signOffAt: null } },
        input.entries[1]!,
      ],
      rows: [
        {
          ...manual,
          overrides: noOverrides,
          rest: { ...manual.rest, outStationMinutes: 200 },
        },
        input.rows[1]!,
      ],
    });
    expect(cleared.rows[0]).toMatchObject({
      calculatedDutyMinutes: 360,
      effectiveDutyMinutes: 360,
      effectiveProgressiveMinutes: 460,
    });
    const restOnly = calculateRegister({
      ...input,
      rows: [{ ...manual, rest: blankRest }, input.rows[1]!],
    });
    expect(restOnly.rows.map((r) => r.effectiveProgressiveMinutes)).toEqual(
      result.rows.map((r) => r.effectiveProgressiveMinutes),
    );
  });

  it("orders distinct same-date duties and projects new rows with deterministic order", () => {
    const first = train(1, 1, "08:00", "10:00");
    const second = train(2, 1, "14:00", "16:00");
    const third = duty(3, "TR", 1);
    const input = {
      register,
      entries: [third, second, first],
      rows: [physical(12, 2, 1, { order: 8 })],
    };
    const result = calculateRegister(input);
    expect(result.status).toBe("ready");
    expect(result.rows.map((r) => [r.dutyEntryId, r.rowId, r.order])).toEqual([
      [2, 12, 8],
      [1, null, 9],
      [3, null, 10],
    ]);
    expect(result.totalDutyMinutes).toBe(480);
    const edited = calculateRegister({
      ...input,
      entries: [third, train(2, 1, "14:00", "17:00")],
    });
    expect(edited.rows.map((r) => r.effectiveProgressiveMinutes)).toEqual([
      300, 300,
    ]);
    const added = calculateRegister({
      ...input,
      entries: [...input.entries, duty(4, "LAP", 2)],
      rows: [],
    });
    expect(added.rows.map((r) => r.dutyEntryId)).toEqual([1, 2, 3, 4]);
  });

  it("keeps an event-only midnight row from contributing duty or breaking a known balance", () => {
    const entry = duty(1, "OTHER", 1, {
      overrides: { signOnAt: at(1, "20:00"), signOffAt: at(2, "00:00") },
    });
    const result = calculateRegister({ register, entries: [entry], rows: [] });
    expect(result).toMatchObject({
      status: "ready",
      totalDutyMinutes: 240,
      closingProgressiveMinutes: 240,
    });
    expect(result.rows[1]).toMatchObject({
      date: date(2),
      dutyState: "not-applicable",
      effectiveDutyMinutes: null,
      effectiveProgressiveMinutes: 240,
    });
  });

  it("propagates unknown from a dated draft and resumes only at a valid checkpoint", () => {
    const result = calculateRegister({
      register,
      entries: [duty(1, "OTHER"), duty(2, "TR"), train(3, 3, "08:00", "10:00")],
      rows: [
        physical(12, 2, 2, {
          overrides: { dutyMinutes: null, progressiveMinutes: 0 },
        }),
      ],
    });
    expect(result).toMatchObject({
      status: "requires-review",
      persistencePlan: null,
      totalDutyMinutes: null,
    });
    expect(result.rows.map((r) => r.effectiveProgressiveMinutes)).toEqual([
      null,
      0,
      240,
    ]);
  });

  it("reports overlapping duties and duplicate transit credit without presenting complete totals", () => {
    const start = train(1, 1, "22:00", "06:00", "06:00", 3);
    const duplicate = duty(2, "IN_ROUTE", 2, {
      inRouteClassification: "full-transit-day",
    });
    const result = calculateRegister({
      register,
      entries: [start, duplicate],
      rows: [],
    });
    expect(result).toMatchObject({
      status: "requires-review",
      persistencePlan: null,
      totalDutyMinutes: null,
      closingProgressiveMinutes: null,
    });
    expect(result.issues).toContainEqual(
      expect.objectContaining({
        entryId: 2,
        stage: "allocation",
        detail: expect.objectContaining({
          code: "OVERLAPPING_DUTY_INTERVAL",
          minutes: 1440,
        }),
      }),
    );
  });

  it("preserves cross-register fragments and reports a Late Memo outside the period", () => {
    const result = calculateRegister({
      register,
      entries: [train(1, 14, "22:00", "06:00", "06:30", 15)],
      rows: [],
    });
    expect(result.totalDutyMinutes).toBeNull();
    expect(result.outOfPeriod).toMatchObject([
      { entryId: 1, fragment: { date: date(15), duty: { minutes: 450 } } },
    ]);
    expect(result.issues.map((issue) => issue.detail.code)).toEqual([
      "OUT_OF_PERIOD_DUTY",
      "OUT_OF_PERIOD_ARRIVAL",
    ]);
    expect(result.persistencePlan).toBeNull();
  });

  it("keeps ambiguous manual rows available for review after timing changes", () => {
    const saved = physical(11, 1, 2, {
      rest: { ...blankRest, periodicMinutes: 0 },
    });
    const result = calculateRegister({
      register,
      entries: [train(1, 1, "08:00", "10:00")],
      rows: [saved],
    });
    expect(result.unmatchedRows).toEqual([saved]);
    expect(result.issues.map((issue) => issue.detail.code)).toContain(
      "UNMATCHED_REST_ROW",
    );
    expect(result.persistencePlan).toBeNull();
  });

  it("rejects invalid IDs, date associations, duplicate snapshots and invalid overrides", () => {
    const duplicate = calculateRegister({
      register,
      entries: [duty(1, "TR"), duty(1, "TR")],
      rows: [],
    });
    expect(duplicate.issues[0]?.detail.code).toBe("INVALID_OR_DUPLICATE_ENTRY");
    const invalidRow = calculateRegister({
      register,
      entries: [duty(1, "TR")],
      rows: [physical(11, 1, 1, { registerId: 9 })],
    });
    expect(invalidRow.issues[0]?.detail.code).toBe("INVALID_OR_DUPLICATE_ROW");
    const invalidMinutes = calculateRegister({
      register,
      entries: [train(1, 1, "08:00", "10:00")],
      rows: [
        physical(11, 1, 1, {
          overrides: { dutyMinutes: -1, progressiveMinutes: null },
        }),
      ],
    });
    expect(invalidMinutes.issues[0]?.detail.code).toBe("INVALID_ROW_MINUTES");
  });

  it("reports arrival-date conflict, Maintenance discrepancy and ambiguous In Route", () => {
    const timing = train(1, 1, "22:00", "23:55", "00:05", 2);
    const ambiguous = {
      ...timing,
      timings: { ...timing.timings, scheduledArrivalAt: at(1, "23:55") },
    };
    expect(
      calculateRegister({
        register,
        entries: [ambiguous],
        rows: [],
      }).issues.map((i) => i.detail.code),
    ).toContain("ARRIVAL_DATE_MISMATCH");
    expect(
      calculateRegister({
        register,
        entries: [
          duty(1, "MAINTENANCE", 1, {
            overrides: { signOnAt: at(1, "08:00"), signOffAt: at(1, "15:00") },
          }),
        ],
        rows: [],
      }).issues.map((i) => i.detail.code),
    ).toContain("MAINTENANCE_SIGNING_DISCREPANCY");
    expect(
      calculateRegister({
        register,
        entries: [duty(1, "IN_ROUTE")],
        rows: [],
      }).issues.map((i) => i.detail.code),
    ).toContain("AMBIGUOUS_IN_ROUTE_CLASSIFICATION");
  });

  it("detects unsafe register arithmetic and returns no persistence plan", () => {
    const result = calculateRegister({
      register,
      openingBalanceMinutes: Number.MAX_SAFE_INTEGER,
      entries: [train(1, 1, "08:00", "10:00")],
      rows: [],
    });
    expect(result.issues.map((issue) => issue.detail.code)).toContain(
      "PROGRESSIVE_OVERFLOW",
    );
    expect(result.persistencePlan).toBeNull();
  });

  it("is deterministic across repeated frozen snapshots and distinct process timezones", () => {
    const input = Object.freeze({
      ...scenario,
      entries: Object.freeze([...scenario.entries]),
      rows: Object.freeze([...scenario.rows]),
    });
    const before = JSON.stringify(input);
    const result = calculateRegister(input);
    expect(calculateRegister(input)).toEqual(result);
    expect(JSON.stringify(input)).toEqual(before);
    const url = new URL("./calculate-register.ts", import.meta.url).href;
    const code = `import {calculateRegister} from ${JSON.stringify(url)};
      console.log(JSON.stringify(calculateRegister(${before})));`;
    for (const TZ of ["UTC", "Asia/Kolkata", "America/New_York"]) {
      const output = execFileSync(
        process.execPath,
        ["--import", "tsx", "--input-type=module", "-e", code],
        {
          encoding: "utf8",
          env: { ...process.env, TZ },
        },
      );
      expect(JSON.parse(output)).toEqual(result);
    }
  });
});
