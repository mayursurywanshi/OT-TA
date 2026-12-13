import { describe, expect, it } from "vitest";
import { allocateDailyDuty } from "./daily-allocation.js";
import { calculateJourneyTimings } from "./journey-timings.js";
import {
  allocateLateMemo,
  type LateMemoAllocationInput,
  type LateMemoRowInput,
} from "./late-memo.js";
import { calculateProgressiveHours } from "./progressive.js";
import { preserveRestFields } from "./rest-fields.js";
import { calculateJourneySigning } from "./signing.js";

const day = "2026-12-02";
const stamp = (clock: string | null) =>
  clock === null ? null : `${day}T${clock}`;
const period = { id: 3, from: "2026-12-01", to: "2026-12-14" };
const row = (
  id: number,
  dutyDate = day,
  dutyEntryId = 8,
): LateMemoRowInput => ({
  id,
  registerId: 3,
  dutyEntryId,
  dutyDate,
  runningMinutes: id === 1 ? 0 : 100,
  lateMemo: true,
});
const base: LateMemoAllocationInput = {
  manualLateMemo: true,
  journeyId: 8,
  registerPeriod: period,
  rows: [row(1)],
  timings: {
    scheduledDepartureAt: null,
    actualDepartureAt: null,
    scheduledArrivalAt: stamp("12:00"),
    actualArrivalAt: stamp("12:16"),
  },
};

function success(input: LateMemoAllocationInput) {
  const result = allocateLateMemo(input);
  if (!result.ok) throw new Error(result.code);
  return result;
}

describe("Late Memo row allocation", () => {
  it.each([
    ["12:00", "11:50", "not-required"],
    ["12:00", "12:00", "not-required"],
    ["12:00", "12:15", "not-required"],
    ["12:00", "12:16", "required"],
    ["12:00", null, "unknown"],
    [null, "12:30", "unknown"],
  ])(
    "uses only the manual choice for scheduled %s and actual %s",
    (scheduled, actual, state) => {
      const result = success({
        ...base,
        manualLateMemo: state === "unknown" ? undefined : state === "required",
        timings: {
          ...base.timings,
          scheduledArrivalAt: stamp(scheduled),
          actualArrivalAt: stamp(actual),
        },
      });
      expect(result.lateMemo.state).toBe(state);
      expect(result.rows[0]).toMatchObject({
        lateMemoState: state,
        column8Marker: state === "required" ? "Late Memo" : null,
        runningMinutes: 0,
      });
    },
  );

  it.each([
    ["2026-12-01", "2026-12-02", "00:00"],
    ["2026-04-30", "2026-05-01", "00:00"],
    ["2026-12-31", "2027-01-01", "00:11"],
    ["2028-02-28", "2028-02-29", "00:11"],
    ["2026-12-01", "2026-12-04", "06:30"],
  ])(
    "allocates only on the actual date across %s and %s",
    (from, to, clock) => {
      const result = success({
        ...base,
        registerPeriod: { ...period, from, to },
        timings: {
          ...base.timings,
          scheduledArrivalAt: from + "T23:40",
          actualArrivalAt: to + "T" + clock,
        },
        rows: [row(1, from), row(2, to), row(3, to, 9)],
      });
      expect(result.lateMemo).toEqual({ state: "required", date: to });
      expect(
        result.rows.map(({ id, lateMemoState, runningMinutes }) => [
          id,
          lateMemoState,
          runningMinutes,
        ]),
      ).toEqual([
        [1, "not-required", 0],
        [2, "required", 100],
      ]);
    },
  );

  it("flags missing, out-of-period or ambiguous arrivals and never attaches to another journey", () => {
    expect(success({ ...base, rows: [row(2, day, 9)] })).toMatchObject({
      rows: [],
      issues: [{ code: "MISSING_ARRIVAL_ROW", date: day }],
    });
    expect(
      success({
        ...base,
        registerPeriod: { ...period, to: "2026-12-01" },
        rows: [],
      }),
    ).toMatchObject({
      rows: [],
      issues: [{ code: "OUT_OF_PERIOD_ARRIVAL", date: day }],
    });
    for (const candidates of [
      [row(1), row(2)],
      [row(1), row(1, day, 9)],
      [{ ...row(1), registerId: 4 }],
    ]) {
      const result = success({ ...base, rows: candidates });
      expect(result.rows).toEqual([]);
      expect(result.issues).toContainEqual({
        code: "AMBIGUOUS_MEMO_ROW",
        rowId: 1,
      });
    }
  });

  it("removes and relocates obsolete markers without changing frozen rows or running minutes", () => {
    const rows = Object.freeze([
      Object.freeze(row(1)),
      Object.freeze({ ...row(2, "2026-12-03"), lateMemo: false }),
      Object.freeze(row(3, day, 9)),
    ]);
    const cleared = success({
      ...base,
      manualLateMemo: null,
      rows,
      timings: { ...base.timings, actualArrivalAt: stamp("12:15") },
    });
    expect(cleared.rows.map((r) => r.column8Marker)).toEqual([null, null]);
    const moved = success({
      ...base,
      rows,
      timings: { ...base.timings, actualArrivalAt: "2026-12-03T00:00" },
    });
    expect(
      moved.rows.map((r) => [r.id, r.column8Marker, r.runningMinutes]),
    ).toEqual([
      [1, null, 0],
      [2, "Late Memo", 100],
    ]);
    expect(rows.map((r) => r.lateMemo)).toEqual([true, false, true]);
  });

  it("propagates timing validation failures", () => {
    expect(
      allocateLateMemo({
        ...base,
        timings: { ...base.timings, actualArrivalAt: "invalid" },
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_SOURCE_TIMESTAMP",
      field: "actualArrivalAt",
    });
  });

  it("composes timing, signing, daily duty, Late Memo and progression independently of manual rest", () => {
    const timings = {
      scheduledDepartureAt: "2026-12-01T22:00",
      actualDepartureAt: "2026-12-01T22:00",
      scheduledArrivalAt: stamp("06:00"),
      actualArrivalAt: stamp("06:30"),
    };
    const journey = calculateJourneyTimings(timings);
    if (!journey.ok) throw new Error(journey.code);
    const signing = calculateJourneySigning({
      scheduledDepartureAt: timings.scheduledDepartureAt,
      ...journey,
      manualSignOnAt: null,
      manualSignOffAt: null,
    });
    if (!signing.ok) throw new Error(signing.code);
    expect(signing).toMatchObject({
      effectiveSignOnAt: "2026-12-01T21:00",
      effectiveSignOffAt: stamp("07:30"),
    });
    const allocation = allocateDailyDuty({
      ...journey,
      ...signing,
      actualArrivalAt: timings.actualArrivalAt,
      journeyId: 8,
      registerPeriod: period,
      trainNumber: "00042",
      fromStation: { code: "TEST-A", name: null },
      toStation: { code: "TEST-B", name: null },
    });
    if (!allocation.ok) throw new Error(allocation.code);
    const physicalRows = allocation.inPeriod.map((part, index) => ({
      ...row(index + 1, part.date),
      type: "TRAIN_DUTY" as const,
      order: index,
      calculatedDutyMinutes: part.duty.minutes,
      contribution: "resolved" as const,
      overrides: { dutyMinutes: null, progressiveMinutes: null },
    }));
    const calculate = (restMinutes: number | null) => {
      const snapshot = preserveRestFields({
        registerId: 3,
        recalculatedRows: physicalRows,
        existingRows: physicalRows.map((entry) => ({
          ...entry,
          rest: {
            outStationMinutes: restMinutes,
            homeStationMinutes: 0,
            periodicMinutes: 1500,
            nightInBed: false,
            periodicNote: "TEST rest",
          },
        })),
      });
      if (!snapshot.ok) throw new Error(snapshot.code);
      expect(snapshot.issues).toEqual([]);
      expect(
        snapshot.rows.every(
          (entry) => entry.rest?.outStationMinutes === restMinutes,
        ),
      ).toBe(true);
      const withRest = physicalRows.map((entry, i) => ({
        ...entry,
        rest: snapshot.rows[i]?.rest,
      }));
      const memo = success({ ...base, timings, rows: withRest });
      const progressive = calculateProgressiveHours({
        registerId: 3,
        rows: withRest,
      });
      if (!progressive.ok) throw new Error(progressive.code);
      return progressive.rows.map((entry, i) => [
        entry.row.dutyDate,
        memo.rows[i]?.lateMemoState,
        memo.rows[i]?.column8Marker,
        entry.effectiveDutyMinutes,
        entry.effectiveProgressiveMinutes,
      ]);
    };
    const expected = [
      ["2026-12-01", "not-required", null, 180, 180],
      [day, "required", "Late Memo", 450, 630],
    ];
    expect(calculate(null)).toEqual(expected);
    expect(calculate(0)).toEqual(expected);
    expect(calculate(90)).toEqual(expected);
  });
});
