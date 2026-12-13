import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { calculateDutyDuration } from "./duty-duration.js";
import { calculateJourneyTimings } from "./journey-timings.js";
import { calculateJourneySigning } from "./signing.js";

const stamp = (clock: string) => `2026-12-01T${clock}`;
const noOverrides = { manualSignOnAt: null, manualSignOffAt: null };

describe("total duty duration", () => {
  it.each([
    [stamp("07:00"), stamp("13:00"), 360],
    [stamp("07:00"), stamp("13:16"), 376],
    [stamp("06:30"), stamp("13:30"), 420],
    [stamp("21:00"), "2026-12-02T07:00", 600],
    [stamp("08:00"), "2026-12-02T08:00", 1440],
    [stamp("21:00"), "2026-12-03T07:00", 2040],
    [stamp("07:00"), stamp("07:00"), 0],
    [null, stamp("13:00"), null],
    [stamp("07:00"), null, null],
    [null, null, null],
    ["2028-02-28T21:00", "2028-02-29T07:00", 600],
    ["2026-12-31T21:00", "2027-01-01T07:00", 600],
    ["0001-01-01T00:00", "9999-12-31T23:59", 5258964959],
  ])(
    "calculates %s to %s as %s whole minutes",
    (effectiveSignOnAt, effectiveSignOffAt, dutyMinutes) => {
      expect(
        calculateDutyDuration({ effectiveSignOnAt, effectiveSignOffAt }),
      ).toEqual({ ok: true, dutyMinutes });
    },
  );

  it("rejects backwards intervals without inferring an overnight date", () => {
    expect(
      calculateDutyDuration({
        effectiveSignOnAt: stamp("13:00"),
        effectiveSignOffAt: stamp("07:00"),
      }),
    ).toEqual({ ok: false, code: "BACKWARDS_DUTY_INTERVAL" });
  });

  it.each([
    ["effectiveSignOnAt", "2026-12-01T24:00"],
    ["effectiveSignOffAt", "2027-02-29T07:00"],
    ["effectiveSignOnAt", "10000-01-01T07:00"],
    ["effectiveSignOffAt", "2026-12-01T07:00Z"],
    ["effectiveSignOffAt", Number.MAX_SAFE_INTEGER + 1],
  ])(
    "rejects invalid %s %s even when the other endpoint is missing",
    (field, value) => {
      const input = {
        effectiveSignOnAt: null,
        effectiveSignOffAt: null,
        [field]: value,
      };
      expect(calculateDutyDuration(input)).toEqual({
        ok: false,
        code: "INVALID_EFFECTIVE_SIGNING_TIMESTAMP",
        field,
      });
    },
  );

  it.each([
    ["12:15", 360],
    ["12:16", 376],
  ])(
    "composes recorded timings and signing defaults for actual arrival %s",
    (actualArrival, expectedMinutes) => {
      const timing = calculateJourneyTimings({
        scheduledDepartureAt: stamp("08:00"),
        actualDepartureAt: stamp("08:00"),
        scheduledArrivalAt: stamp("12:00"),
        actualArrivalAt: stamp(actualArrival),
      });
      if (!timing.ok) throw new Error(timing.code);
      const signing = calculateJourneySigning({
        ...timing,
        scheduledDepartureAt: stamp("08:00"),
        ...noOverrides,
      });
      if (!signing.ok) throw new Error(signing.code);
      expect(calculateDutyDuration(signing)).toEqual({
        ok: true,
        dutyMinutes: expectedMinutes,
      });
    },
  );

  it("uses effective manual signing and preserves source timings, overrides and rest", () => {
    const source = Object.freeze({
      scheduledDepartureAt: stamp("08:00"),
      recordedArrivalAt: stamp("12:00"),
      manualSignOnAt: stamp("06:30"),
      manualSignOffAt: stamp("13:30"),
    });
    const signing = calculateJourneySigning(source);
    if (!signing.ok) throw new Error(signing.code);
    const input = Object.freeze({ ...signing, outStationRestMinutes: 60 });
    const before = { ...input };
    expect(calculateDutyDuration(input)).toEqual({
      ok: true,
      dutyMinutes: 420,
    });
    expect(input).toEqual(before);
    expect(source).toEqual({
      scheduledDepartureAt: stamp("08:00"),
      recordedArrivalAt: stamp("12:00"),
      manualSignOnAt: stamp("06:30"),
      manualSignOffAt: stamp("13:30"),
    });
    expect(signing).toMatchObject({
      calculatedSignOnAt: stamp("07:00"),
      calculatedSignOffAt: stamp("13:00"),
    });
  });

  it("is independent of timezone across a civil DST transition", () => {
    const moduleUrl = new URL("./duty-duration.ts", import.meta.url).href;
    const code = `
      import {calculateDutyDuration} from ${JSON.stringify(moduleUrl)};
      console.log(JSON.stringify(calculateDutyDuration({
        effectiveSignOnAt: "2026-03-08T01:30",
        effectiveSignOffAt: "2026-03-08T03:30"
      })));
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
      expect(JSON.parse(output)).toEqual({ ok: true, dutyMinutes: 120 });
    }
  });
});
