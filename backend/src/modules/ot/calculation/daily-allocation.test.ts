import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import {
  allocateDailyDuty,
  type DailyAllocationInput,
} from "./daily-allocation.js";
import { calculateJourneyTimings } from "./journey-timings.js";
import { calculateJourneySigning } from "./signing.js";

const base: DailyAllocationInput = {
  journeyId: 12,
  trainNumber: "00042",
  fromStation: { code: "TEST-A", name: null },
  toStation: { code: "TEST-B", name: null },
  registerPeriod: { id: 1, from: "2026-12-01", to: "2026-12-14" },
  effectiveSignOnAt: "2026-12-01T21:00",
  effectiveSignOffAt: "2026-12-02T07:00",
  recordedDepartureAt: "2026-12-01T22:00",
  recordedArrivalAt: "2026-12-02T06:00",
  actualArrivalAt: "2026-12-02T06:00",
};

function success(input: DailyAllocationInput) {
  const result = allocateDailyDuty(input);
  if (!result.ok) throw new Error(result.code);
  return result;
}

const stamp = (day: number, clock: string) => `2026-12-0${day}T${clock}`;
const dash = { state: "not-applicable", value: null };

describe("daily duty allocation", () => {
  it.each([
    [1, "07:00", "13:00", [360]],
    [2, "21:00", "07:00", [180, 420]],
    [3, "21:00", "07:00", [180, 1440, 420]],
    [4, "21:00", "07:00", [180, 1440, 1440, 420]],
    [2, "08:00", "00:00", [960]],
    [2, "00:00", "00:00", [1440]],
    [1, "07:00", "07:00", [0]],
  ])(
    "conserves the duty minutes for Day %i and clocks %s–%s",
    (endDay, start, end, minutes) => {
      const on = stamp(1, start);
      const off = stamp(endDay, end);
      const result = success({
        ...base,
        effectiveSignOnAt: on,
        effectiveSignOffAt: off,
        recordedDepartureAt: on,
        recordedArrivalAt: off,
        actualArrivalAt: off,
      });
      const allocated = result.inPeriod.filter(
        (row) => row.duty.state === "allocated",
      );
      expect(allocated.map((row) => row.duty.minutes)).toEqual(minutes);
      expect(allocated.map((row) => row.date)).toEqual(
        minutes.map((_, i) => stamp(i + 1, "00:00").slice(0, 10)),
      );
      expect(result.totalDutyMinutes).toBe(
        minutes.reduce((total, value) => total + value, 0),
      );
      expect(
        result.inPeriod.every((row) => row.journeyId === base.journeyId),
      ).toBe(true);
    },
  );

  it("preserves unknown duty for either missing endpoint and does not invent a date", () => {
    for (const input of [
      { ...base, effectiveSignOnAt: null },
      { ...base, effectiveSignOffAt: null },
    ]) {
      const result = success(input);
      expect(result.totalDutyMinutes).toBeNull();
      expect(result.inPeriod).toHaveLength(2);
      expect(result.inPeriod.every((row) => row.duty.state === "unknown")).toBe(
        true,
      );
    }
    const empty = success({
      ...base,
      effectiveSignOnAt: null,
      effectiveSignOffAt: null,
      recordedDepartureAt: null,
      recordedArrivalAt: null,
      actualArrivalAt: null,
    });
    expect(empty.inPeriod).toEqual([]);
    expect(empty.totalDutyMinutes).toBeNull();
  });

  it("projects overnight and same-day cells by event date with structural dash markers", () => {
    const result = success(base);
    expect(result.inPeriod).toMatchObject([
      {
        date: "2026-12-01",
        trainNumber: { value: "00042" },
        fromStation: { value: { code: "TEST-A" } },
        departure: { value: stamp(1, "22:00") },
        signOn: { value: stamp(1, "21:00") },
        toStation: dash,
        arrival: dash,
        signOff: dash,
        duty: { state: "allocated", minutes: 180 },
      },
      {
        date: "2026-12-02",
        trainNumber: { value: "00042" },
        toStation: { value: { code: "TEST-B" } },
        arrival: { value: stamp(2, "06:00") },
        signOff: { value: stamp(2, "07:00") },
        fromStation: dash,
        departure: dash,
        signOn: dash,
        duty: { state: "allocated", minutes: 420 },
      },
    ]);
    const sameDay = success({
      ...base,
      recordedArrivalAt: stamp(1, "22:30"),
      actualArrivalAt: stamp(1, "22:30"),
      effectiveSignOffAt: stamp(1, "23:30"),
    });
    expect(sameDay.inPeriod).toHaveLength(1);
    expect(sameDay.inPeriod[0]).toMatchObject({
      fromStation: { state: "value" },
      toStation: { state: "value" },
      departure: { state: "value" },
      arrival: { state: "value" },
      signOn: { state: "value" },
      signOff: { state: "value" },
    });
  });

  it("represents full intervening transit days without adding another contribution", () => {
    const result = success({
      ...base,
      recordedArrivalAt: stamp(4, "06:00"),
      actualArrivalAt: stamp(4, "06:00"),
      effectiveSignOffAt: stamp(4, "07:00"),
      otherContributions: [
        { kind: "in-route-row", journeyId: 13, date: "2026-12-02" },
        {
          kind: "interval",
          journeyId: 14,
          from: stamp(3, "23:00"),
          to: stamp(4, "02:00"),
        },
        {
          kind: "interval",
          journeyId: 15,
          from: stamp(4, "07:00"),
          to: stamp(4, "08:00"),
        },
      ],
    });
    expect(result.inPeriod.map((row) => row.representation)).toEqual([
      "train-duty",
      "in-route",
      "in-route",
      "train-duty",
    ]);
    expect(result.inPeriod.map((row) => row.duty.minutes)).toEqual([
      180, 1440, 1440, 420,
    ]);
    expect(result.inPeriod[1]).toMatchObject({
      trainNumber: { value: "00042" },
      fromStation: dash,
      toStation: dash,
    });
    expect(result.issues).toEqual([
      {
        code: "POSSIBLE_IN_ROUTE_DUPLICATION",
        journeyId: 13,
        date: "2026-12-02",
      },
      { code: "OVERLAPPING_DUTY_INTERVAL", journeyId: 14, minutes: 180 },
    ]);
  });

  it("composes manual signing dates independently of the departure and arrival dates", () => {
    const timings = calculateJourneyTimings({
      scheduledDepartureAt: stamp(2, "00:30"),
      actualDepartureAt: stamp(2, "00:30"),
      scheduledArrivalAt: stamp(2, "23:30"),
      actualArrivalAt: stamp(2, "23:30"),
    });
    if (!timings.ok) throw new Error(timings.code);
    const signing = calculateJourneySigning({
      scheduledDepartureAt: stamp(2, "00:30"),
      ...timings,
      manualSignOnAt: stamp(1, "23:00"),
      manualSignOffAt: stamp(3, "01:00"),
    });
    if (!signing.ok) throw new Error(signing.code);
    const result = success({
      ...base,
      ...timings,
      ...signing,
      actualArrivalAt: stamp(2, "23:30"),
    });
    expect(result.inPeriod).toMatchObject([
      {
        departure: dash,
        arrival: dash,
        signOn: { value: stamp(1, "23:00") },
        duty: { minutes: 60 },
      },
      {
        departure: { value: stamp(2, "00:30") },
        arrival: { value: stamp(2, "23:30") },
        signOn: dash,
        signOff: dash,
        duty: { minutes: 1440 },
        representation: "train-duty",
      },
      {
        departure: dash,
        arrival: dash,
        signOff: { value: stamp(3, "01:00") },
        duty: { minutes: 60 },
      },
    ]);
  });

  it("keeps arrival at midnight visible without assigning an extra duty minute", () => {
    const midnight = stamp(2, "00:00");
    const result = success({
      ...base,
      effectiveSignOffAt: midnight,
      recordedArrivalAt: midnight,
      actualArrivalAt: midnight,
    });
    expect(result.inPeriod).toMatchObject([
      {
        date: "2026-12-01",
        duty: { state: "allocated", minutes: 180 },
        arrival: dash,
      },
      {
        date: "2026-12-02",
        duty: { state: "not-applicable", minutes: null },
        arrival: { value: midnight },
        signOff: { value: midnight },
      },
    ]);
  });

  it("flags actual and recorded arrival date disagreement without assigning arrival or destination", () => {
    const result = success({
      ...base,
      recordedArrivalAt: stamp(1, "23:55"),
      actualArrivalAt: stamp(2, "00:05"),
    });
    expect(result.issues).toContainEqual({
      code: "ARRIVAL_DATE_MISMATCH",
      recordedDate: "2026-12-01",
      actualDate: "2026-12-02",
    });
    expect(result.inPeriod.map((r) => r.arrival.state)).toEqual([
      "unresolved",
      "unresolved",
    ]);
    expect(result.inPeriod.map((r) => r.toStation.state)).toEqual([
      "unresolved",
      "unresolved",
    ]);
    expect(result.totalDutyMinutes).toBe(600);
  });

  it("distinguishes unknown applicable values from non-applicable values", () => {
    const result = success({
      ...base,
      fromStation: { code: null, name: null },
      trainNumber: null,
    });
    expect(result.inPeriod[0]?.fromStation).toEqual({
      state: "unknown",
      value: null,
    });
    expect(result.inPeriod[1]?.fromStation).toEqual(dash);
    expect(result.inPeriod[0]?.trainNumber).toEqual({
      state: "unknown",
      value: null,
    });
  });

  it.each([
    ["2026-04-30", "2026-05-01"],
    ["2026-12-31", "2027-01-01"],
    ["2028-02-28", "2028-02-29"],
  ])(
    "conserves duty across %s and %s, returning out-of-period fragments",
    (from, to) => {
      const result = success({
        ...base,
        registerPeriod: { id: 1, from, to: from },
        effectiveSignOnAt: from + "T21:00",
        effectiveSignOffAt: to + "T07:00",
        recordedDepartureAt: from + "T22:00",
        recordedArrivalAt: to + "T06:00",
        actualArrivalAt: to + "T06:00",
      });
      expect(result.inPeriod).toMatchObject([
        { date: from, duty: { minutes: 180 } },
      ]);
      expect(result.outOfPeriod).toMatchObject([
        { date: to, duty: { minutes: 420 } },
      ]);
      expect(result.totalDutyMinutes).toBe(600);
    },
  );

  it("preserves manual row values and reports ambiguous and unmatched rows without remapping", () => {
    const row = Object.freeze({
      id: 50,
      registerId: 1,
      dutyEntryId: 12,
      dutyDate: "2026-12-01",
      order: 2,
      createdAt: "",
      updatedAt: "",
      runningMinutes: 20,
      calculatedDutyMinutes: 10,
      lateMemo: true,
      overrides: Object.freeze({ dutyMinutes: 0, progressiveMinutes: 0 }),
      rest: Object.freeze({
        outStationMinutes: null,
        homeStationMinutes: 20,
        periodicMinutes: null,
        nightInBed: false,
        periodicNote: null,
      }),
    });
    const ambiguous = { ...row, id: 51, dutyDate: "2026-12-02" };
    const unmatched = { ...row, id: 53, dutyDate: "2026-12-03" };
    const result = success({
      ...base,
      existingRows: [row, ambiguous, { ...ambiguous, id: 52 }, unmatched],
    });
    expect(result.inPeriod[0]?.existingRow).toEqual(row);
    expect(result.inPeriod[0]?.existingRow).not.toBe(row);
    expect(result.inPeriod[0]?.duty.minutes).toBe(180);
    expect(result.inPeriod[1]?.existingRow).toBeNull();
    expect(result.unmatchedExistingRows.map(({ id }) => id)).toEqual([
      51, 52, 53,
    ]);
    expect(result.issues).toEqual([
      { code: "AMBIGUOUS_EXISTING_ROW", date: "2026-12-02", rowIds: [51, 52] },
      { code: "UNMATCHED_EXISTING_ROW", date: "2026-12-03", rowId: 53 },
    ]);
  });

  it("propagates invalid intervals and rejects invalid projection metadata", () => {
    expect(
      allocateDailyDuty({ ...base, effectiveSignOffAt: stamp(1, "20:00") }),
    ).toEqual({ ok: false, code: "BACKWARDS_DUTY_INTERVAL" });
    expect(
      allocateDailyDuty({ ...base, recordedArrivalAt: "invalid" }),
    ).toEqual({
      ok: false,
      code: "INVALID_JOURNEY_TIMESTAMP",
      field: "recordedArrivalAt",
    });
    expect(
      allocateDailyDuty({
        ...base,
        registerPeriod: { id: 1, from: "2026-12-14", to: "2026-12-01" },
      }),
    ).toEqual({ ok: false, code: "INVALID_REGISTER_PERIOD" });
  });

  it("produces identical row allocation across process timezones", () => {
    const input = {
      ...base,
      registerPeriod: { id: 1, from: "2026-03-07", to: "2026-03-20" },
      effectiveSignOnAt: "2026-03-07T23:00",
      effectiveSignOffAt: "2026-03-09T01:00",
      recordedDepartureAt: "2026-03-07T23:30",
      recordedArrivalAt: "2026-03-09T00:30",
      actualArrivalAt: "2026-03-09T00:30",
    };
    const url = new URL("./daily-allocation.ts", import.meta.url).href;
    const code = `import {allocateDailyDuty} from ${JSON.stringify(url)};
    console.log(JSON.stringify(allocateDailyDuty(${JSON.stringify(input)})));`;
    const expected = success(input);
    expect(expected.inPeriod.map((row) => row.duty.minutes)).toEqual([
      60, 1440, 60,
    ]);
    for (const TZ of ["UTC", "Asia/Kolkata", "America/New_York"]) {
      const output = execFileSync(
        process.execPath,
        ["--import", "tsx", "--input-type=module", "-e", code],
        {
          encoding: "utf8",
          env: { ...process.env, TZ },
        },
      );
      expect(JSON.parse(output)).toEqual(expected);
    }
  });
});
