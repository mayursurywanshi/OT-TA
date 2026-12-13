import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { calculateJourneyTimings } from "./journey-timings.js";
import {
  calculateJourneySigning,
  type JourneySigningInput,
} from "./signing.js";

const noOverrides = { manualSignOnAt: null, manualSignOffAt: null };
const stamp = (clock: string) => `2026-12-01T${clock}`;
const base = {
  ...noOverrides,
  scheduledDepartureAt: stamp("08:00"),
  recordedArrivalAt: stamp("12:00"),
};
const manualOn = stamp("07:30");
const manualOff = stamp("12:45");

describe("train journey signing", () => {
  it.each([
    [stamp("08:00"), stamp("12:00"), stamp("07:00"), stamp("13:00")],
    [stamp("00:30"), stamp("05:00"), "2026-11-30T23:30", stamp("06:00")],
    [stamp("18:00"), stamp("23:30"), stamp("17:00"), "2026-12-02T00:30"],
    [stamp("22:00"), "2026-12-02T06:00", stamp("21:00"), "2026-12-02T07:00"],
    [null, stamp("12:00"), null, stamp("13:00")],
    [stamp("08:00"), null, stamp("07:00"), null],
    [null, null, null, null],
    [
      "2027-01-01T00:30",
      "2027-01-01T06:00",
      "2026-12-31T23:30",
      "2027-01-01T07:00",
    ],
    [
      "2028-02-28T22:00",
      "2028-02-28T23:30",
      "2028-02-28T21:00",
      "2028-02-29T00:30",
    ],
  ])(
    "derives and resolves defaults from %s and %s",
    (scheduledDepartureAt, recordedArrivalAt, on, off) => {
      expect(
        calculateJourneySigning({
          ...noOverrides,
          scheduledDepartureAt,
          recordedArrivalAt,
        }),
      ).toEqual({
        ok: true,
        ...noOverrides,
        calculatedSignOnAt: on,
        calculatedSignOffAt: off,
        effectiveSignOnAt: on,
        effectiveSignOffAt: off,
      });
    },
  );

  it.each([
    [manualOn, null, manualOn, stamp("13:00")],
    [null, manualOff, stamp("07:00"), manualOff],
    [manualOn, manualOff, manualOn, manualOff],
    [null, null, stamp("07:00"), stamp("13:00")],
  ])(
    "resolves or clears either manual override independently (%s, %s)",
    (manualSignOnAt, manualSignOffAt, on, off) => {
      expect(
        calculateJourneySigning({ ...base, manualSignOnAt, manualSignOffAt }),
      ).toEqual({
        ok: true,
        manualSignOnAt,
        manualSignOffAt,
        calculatedSignOnAt: stamp("07:00"),
        calculatedSignOffAt: stamp("13:00"),
        effectiveSignOnAt: on,
        effectiveSignOffAt: off,
      });
    },
  );

  it("uses valid manual signing even when either or both recorded times are missing", () => {
    for (const [manualSignOnAt, manualSignOffAt] of [
      [manualOn, null],
      [null, manualOff],
      [manualOn, manualOff],
    ] as const) {
      expect(
        calculateJourneySigning({
          scheduledDepartureAt: null,
          recordedArrivalAt: null,
          manualSignOnAt,
          manualSignOffAt,
        }),
      ).toEqual({
        ok: true,
        manualSignOnAt,
        manualSignOffAt,
        calculatedSignOnAt: null,
        calculatedSignOffAt: null,
        effectiveSignOnAt: manualSignOnAt,
        effectiveSignOffAt: manualSignOffAt,
      });
    }
    expect(
      calculateJourneySigning({
        ...base,
        scheduledDepartureAt: null,
        manualSignOnAt: manualOn,
      }),
    ).toMatchObject({
      ok: true,
      effectiveSignOnAt: manualOn,
      effectiveSignOffAt: stamp("13:00"),
    });
  });

  it("rejects a backwards effective interval and allows identical endpoints", () => {
    expect(
      calculateJourneySigning({ ...base, manualSignOnAt: stamp("13:01") }),
    ).toEqual({ ok: false, code: "BACKWARDS_EFFECTIVE_SIGNING_INTERVAL" });
    expect(
      calculateJourneySigning({ ...base, manualSignOffAt: stamp("06:59") }),
    ).toEqual({ ok: false, code: "BACKWARDS_EFFECTIVE_SIGNING_INTERVAL" });
    expect(
      calculateJourneySigning({ ...base, manualSignOffAt: stamp("07:00") }),
    ).toMatchObject({
      ok: true,
      effectiveSignOnAt: stamp("07:00"),
      effectiveSignOffAt: stamp("07:00"),
    });
  });

  it.each([
    ["scheduledDepartureAt", "0000-01-01T12:00"],
    ["recordedArrivalAt", "2027-02-29T12:00"],
    ["manualSignOnAt", "2026-12-01T24:00"],
    ["manualSignOffAt", "2026-12-01T12:00Z"],
  ])("reports invalid %s", (field, value) => {
    expect(calculateJourneySigning({ ...base, [field]: value })).toEqual({
      ok: false,
      code: "INVALID_SIGNING_TIMESTAMP",
      field,
    });
  });

  it.each([
    ["scheduledDepartureAt", "0001-01-01T00:59"],
    ["recordedArrivalAt", "9999-12-31T23:00"],
  ])(
    "reports calendar overflow in %s even if a manual override is present",
    (field, value) => {
      expect(
        calculateJourneySigning({
          scheduledDepartureAt: null,
          recordedArrivalAt: null,
          manualSignOnAt: manualOn,
          manualSignOffAt: manualOff,
          [field]: value,
        }),
      ).toEqual({ ok: false, code: "SIGNING_CALENDAR_OVERFLOW", field });
    },
  );

  it("accepts the last representable calculated defaults at each calendar boundary", () => {
    expect(
      calculateJourneySigning({
        ...noOverrides,
        scheduledDepartureAt: "0001-01-01T01:00",
        recordedArrivalAt: "9999-12-31T22:59",
      }),
    ).toMatchObject({
      ok: true,
      calculatedSignOnAt: "0001-01-01T00:00",
      calculatedSignOffAt: "9999-12-31T23:59",
    });
  });

  it("does not mutate recorded times or manual overrides", () => {
    const input: JourneySigningInput = Object.freeze({
      ...base,
      manualSignOnAt: manualOn,
      manualSignOffAt: manualOff,
    });
    const before = { ...input };
    expect(calculateJourneySigning(input).ok).toBe(true);
    expect(input).toEqual(before);
  });

  it.each([
    ["12:15", "13:00"],
    ["12:16", "13:16"],
  ])(
    "composes journey timing for actual arrival %s and produces sign-off %s",
    (actual, expected) => {
      const timings = calculateJourneyTimings({
        actualDepartureAt: stamp("08:00"),
        scheduledDepartureAt: stamp("08:00"),
        scheduledArrivalAt: stamp("12:00"),
        actualArrivalAt: stamp(actual),
      });
      if (!timings.ok) throw new Error(timings.code);
      expect(
        calculateJourneySigning({
          ...timings,
          scheduledDepartureAt: stamp("08:00"),
          ...noOverrides,
        }),
      ).toMatchObject({
        ok: true,
        effectiveSignOnAt: stamp("07:00"),
        effectiveSignOffAt: stamp(expected),
      });
    },
  );

  it("is independent of process timezone at a civil DST transition", () => {
    const moduleUrl = new URL("./signing.ts", import.meta.url).href;
    const input = {
      ...noOverrides,
      scheduledDepartureAt: "2026-03-08T01:05",
      recordedArrivalAt: "2026-03-08T01:30",
    };
    const code = `
      import {calculateJourneySigning} from ${JSON.stringify(moduleUrl)};
      console.log(JSON.stringify(calculateJourneySigning(${JSON.stringify(input)})));
    `;
    for (const TZ of ["UTC", "Asia/Kolkata", "America/New_York"]) {
      const output = execFileSync(
        process.execPath,
        ["--import", "tsx", "--input-type=module", "-e", code],
        {
          encoding: "utf8",
          env: { ...process.env, TZ },
        },
      );
      expect(JSON.parse(output)).toMatchObject({
        ok: true,
        effectiveSignOnAt: "2026-03-08T00:05",
        effectiveSignOffAt: "2026-03-08T02:30",
      });
    }
  });
});
