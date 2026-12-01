import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { calculateSpecialDuty, type SpecialDutyInput } from "./special-duty.js";

const base = {
  journeyId: 12,
  dutyDate: "2026-12-01",
  trainNumber: null,
  manualDutyMinutes: null,
  registerPeriod: { id: 1, from: "2026-12-01", to: "2026-12-14" },
};
const manual = { ...base, manualSignOnAt: null, manualSignOffAt: null };
const stamp = (time: string) => `2026-12-01T${time}`;
const inRoute = {
  ...base,
  type: "IN_ROUTE",
  trainNumber: "00042",
  effectiveSignOnAt: null,
  effectiveSignOffAt: null,
} as const;

function success(input: SpecialDutyInput) {
  const result = calculateSpecialDuty(input);
  if (!result.ok) throw new Error(result.code);
  return result;
}

describe("special duty calculations", () => {
  it.each([
    ["09:00", stamp("17:00"), [480]],
    ["22:30", "2026-12-02T06:30", [90, 390]],
  ])("uses an eight-hour Maintenance base from %s", (on, off, expected) => {
    const result = success({
      ...manual,
      type: "MAINTENANCE",
      manualSignOnAt: stamp(on),
    });
    expect(result).toMatchObject({
      calculatedDutyMinutes: 480,
      effectiveDutyMinutes: 480,
      signing: {
        manualSignOnAt: stamp(on),
        calculatedSignOffAt: off,
        effectiveSignOffAt: off,
      },
      issues: [],
    });
    expect(result.inPeriod.map((row) => row.duty.minutes)).toEqual(expected);
  });

  it("preserves Maintenance corrections without reassigning the duration difference", () => {
    const input = Object.freeze({
      ...manual,
      type: "MAINTENANCE" as const,
      manualSignOnAt: stamp("22:30"),
      manualSignOffAt: "2026-12-02T07:00",
      manualDutyMinutes: 500,
    });
    const before = { ...input };
    const result = success(input);
    expect(result).toMatchObject({
      calculatedDutyMinutes: 480,
      manualDutyMinutes: 500,
      effectiveDutyMinutes: 500,
      signing: {
        calculatedSignOffAt: "2026-12-02T06:30",
        manualSignOffAt: "2026-12-02T07:00",
        effectiveSignOffAt: "2026-12-02T07:00",
      },
      issues: [
        {
          code: "MAINTENANCE_SIGNING_DISCREPANCY",
          effectiveSigningMinutes: 510,
        },
        { code: "MANUAL_DURATION_UNALLOCATED" },
      ],
    });
    expect(result.inPeriod.map((row) => row.duty.minutes)).toEqual([90, 390]);
    expect(input).toEqual(before);
    expect(
      success({ ...input, manualDutyMinutes: 0 }).effectiveDutyMinutes,
    ).toBe(0);
    expect(
      success({ ...input, manualDutyMinutes: null, manualSignOffAt: null }),
    ).toMatchObject({
      effectiveDutyMinutes: 480,
      signing: { effectiveSignOffAt: "2026-12-02T06:30" },
      issues: [],
    });
  });

  it("reports an undated Maintenance base when manual sign-on is missing", () => {
    expect(
      success({
        ...manual,
        type: "MAINTENANCE",
        manualSignOffAt: stamp("17:00"),
      }),
    ).toMatchObject({
      calculatedDutyMinutes: 480,
      effectiveDutyMinutes: 480,
      inPeriod: [],
      signing: {
        calculatedSignOffAt: null,
        effectiveSignOffAt: stamp("17:00"),
      },
      issues: [{ code: "MAINTENANCE_BASE_INTERVAL_UNAVAILABLE" }],
    });
  });

  it.each(["TR", "LAP"] as const)(
    "treats %s as zero and rejects incompatible fields",
    (type) => {
      expect(success({ ...manual, type })).toMatchObject({
        calculatedDutyMinutes: 0,
        effectiveDutyMinutes: 0,
        inPeriod: [
          { date: "2026-12-01", duty: { state: "allocated", minutes: 0 } },
        ],
      });
      expect(
        success({ ...manual, type, manualDutyMinutes: 0 }).effectiveDutyMinutes,
      ).toBe(0);
      for (const correction of [
        { manualDutyMinutes: 1 },
        { trainNumber: "00042" },
        { manualSignOnAt: stamp("08:00") },
        { manualSignOffAt: stamp("12:00") },
      ])
        expect(
          calculateSpecialDuty({ ...manual, type, ...correction }),
        ).toEqual({ ok: false, code: "INCOMPATIBLE_ZERO_DUTY_FIELDS" });
    },
  );

  it("keeps a confirmed full transit day and train number", () => {
    const result = success({ ...inRoute, classification: "full-transit-day" });
    expect(result).toMatchObject({
      trainNumber: "00042",
      calculatedDutyMinutes: 1440,
      effectiveDutyMinutes: 1440,
      signing: { effectiveSignOnAt: null, effectiveSignOffAt: null },
    });
    expect(result.inPeriod.map((row) => row.duty.minutes)).toEqual([1440]);
  });

  it("calculates partial In Route from effective signing and preserves incomplete duration", () => {
    const input = {
      ...inRoute,
      classification: "partial-day" as const,
      effectiveSignOnAt: stamp("08:00"),
      effectiveSignOffAt: stamp("14:30"),
    };
    expect(success(input)).toMatchObject({
      calculatedDutyMinutes: 390,
      effectiveDutyMinutes: 390,
    });
    expect(success({ ...input, effectiveSignOffAt: null })).toMatchObject({
      calculatedDutyMinutes: null,
      effectiveDutyMinutes: null,
    });
  });

  it("withholds In Route effective totals on duplicate journeys or ambiguous classifications", () => {
    const result = success({
      ...inRoute,
      classification: "full-transit-day",
      otherContributions: [
        {
          kind: "interval",
          journeyId: 13,
          from: stamp("00:00"),
          to: "2026-12-02T00:00",
        },
      ],
    });
    expect(result).toMatchObject({
      calculatedDutyMinutes: 1440,
      effectiveDutyMinutes: null,
      allocationStatus: "requires-review",
      issues: [
        { code: "OVERLAPPING_DUTY_INTERVAL", journeyId: 13, minutes: 1440 },
      ],
    });
    const duplicate = success({
      ...inRoute,
      classification: "full-transit-day",
      otherContributions: [
        { kind: "in-route-row", journeyId: 14, date: base.dutyDate },
      ],
    });
    expect(duplicate.effectiveDutyMinutes).toBeNull();
    expect(duplicate.issues).toContainEqual({
      code: "POSSIBLE_IN_ROUTE_DUPLICATION",
      journeyId: 14,
      date: base.dutyDate,
    });
    for (const input of [
      { ...inRoute, classification: "unknown" as const, manualDutyMinutes: 0 },
      {
        ...inRoute,
        classification: "full-transit-day" as const,
        effectiveSignOnAt: stamp("08:00"),
      },
    ]) {
      expect(success(input)).toMatchObject({
        calculatedDutyMinutes: null,
        effectiveDutyMinutes: null,
        issues: expect.arrayContaining([
          { code: "AMBIGUOUS_IN_ROUTE_CLASSIFICATION" },
        ]),
      });
    }
  });

  it("calculates Other from manual times and keeps its description", () => {
    const result = success({
      ...manual,
      type: "OTHER",
      description: "TEST other",
      manualSignOnAt: stamp("09:00"),
      manualSignOffAt: stamp("13:15"),
    });
    expect(result).toMatchObject({
      description: "TEST other",
      calculatedDutyMinutes: 255,
      effectiveDutyMinutes: 255,
    });
    const incomplete = {
      ...manual,
      type: "OTHER" as const,
      manualSignOnAt: stamp("09:00"),
    };
    expect(success(incomplete)).toMatchObject({
      calculatedDutyMinutes: null,
      effectiveDutyMinutes: null,
    });
    expect(success({ ...incomplete, manualDutyMinutes: 0 })).toMatchObject({
      calculatedDutyMinutes: null,
      effectiveDutyMinutes: 0,
      issues: [{ code: "MANUAL_DURATION_UNALLOCATED" }],
    });
    expect(
      success({ ...incomplete, manualDutyMinutes: 30 }).effectiveDutyMinutes,
    ).toBe(30);
  });

  it.each([
    ["2026-12-01", "2026-12-02"],
    ["2026-04-30", "2026-05-01"],
    ["2026-12-31", "2027-01-01"],
    ["2028-02-28", "2028-02-29"],
    ["2026-12-01", "2026-12-03"],
  ])(
    "splits Other across %s and %s, including out-of-period fragments",
    (from, to) => {
      const result = success({
        ...manual,
        type: "OTHER",
        dutyDate: from,
        manualSignOnAt: from + "T21:00",
        manualSignOffAt: to + "T07:00",
        registerPeriod: { id: 1, from, to: from },
      });
      const multiDay = to === "2026-12-03";
      expect(result.inPeriod.map((row) => row.duty.minutes)).toEqual([180]);
      expect(result.outOfPeriod.map((row) => row.duty.minutes)).toEqual(
        multiDay ? [1440, 420] : [420],
      );
      expect(result.calculatedDutyMinutes).toBe(multiDay ? 2040 : 600);
    },
  );

  it("preserves exact existing row identities, rest, and explicit-zero overrides", () => {
    const row = Object.freeze({
      id: 25,
      registerId: 1,
      dutyEntryId: 12,
      dutyDate: base.dutyDate,
      order: 0,
      createdAt: "",
      updatedAt: "",
      lateMemo: false,
      runningMinutes: 30,
      calculatedDutyMinutes: null,
      overrides: Object.freeze({ dutyMinutes: 0, progressiveMinutes: 0 }),
      rest: Object.freeze({
        outStationMinutes: 30,
        homeStationMinutes: null,
        periodicMinutes: null,
        nightInBed: false,
        periodicNote: null,
      }),
    });
    const result = success({
      ...manual,
      type: "OTHER",
      manualSignOnAt: stamp("09:00"),
      manualSignOffAt: stamp("13:15"),
      existingRows: Object.freeze([row]),
    });
    expect(result.inPeriod[0]?.existingRow).toEqual(row);
    expect(result.calculatedDutyMinutes).toBe(255);
  });

  it("rejects invalid signing inputs, backwards intervals and overflow", () => {
    expect(
      calculateSpecialDuty({
        ...manual,
        type: "OTHER",
        manualSignOnAt: stamp("24:00"),
      }),
    ).toMatchObject({ ok: false, code: "INVALID_EFFECTIVE_SIGNING_TIMESTAMP" });
    expect(
      calculateSpecialDuty({
        ...manual,
        type: "MAINTENANCE",
        manualSignOnAt: stamp("09:00"),
        manualSignOffAt: stamp("08:59"),
      }),
    ).toEqual({ ok: false, code: "BACKWARDS_DUTY_INTERVAL" });
    expect(
      calculateSpecialDuty({
        ...manual,
        type: "MAINTENANCE",
        manualSignOnAt: "9999-12-31T22:30",
      }),
    ).toEqual({ ok: false, code: "SPECIAL_DUTY_CALENDAR_OVERFLOW" });
    for (const manualDutyMinutes of [-1, 0.5, NaN, Number.MAX_SAFE_INTEGER + 1])
      expect(
        calculateSpecialDuty({ ...manual, type: "OTHER", manualDutyMinutes }),
      ).toEqual({ ok: false, code: "INVALID_MANUAL_DUTY_MINUTES" });
  });

  it("keeps elapsed and allocated Maintenance minutes independent of timezone", () => {
    const input = {
      ...manual,
      type: "MAINTENANCE",
      dutyDate: "2026-03-07",
      manualSignOnAt: "2026-03-07T22:30",
      registerPeriod: { id: 1, from: "2026-03-07", to: "2026-03-20" },
    } as const;
    const code = `import {calculateSpecialDuty} from ${JSON.stringify(new URL("./special-duty.ts", import.meta.url).href)};
      console.log(JSON.stringify(calculateSpecialDuty(${JSON.stringify(input)})));`;
    const result = success(input);
    expect(result.inPeriod.map((row) => row.duty.minutes)).toEqual([90, 390]);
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
