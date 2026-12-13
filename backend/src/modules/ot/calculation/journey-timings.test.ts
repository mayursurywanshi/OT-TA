import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import {
  calculateJourneyTimings,
  type JourneyTimingInput,
} from "./journey-timings.js";

const empty: JourneyTimingInput = Object.freeze({
  scheduledDepartureAt: null,
  actualDepartureAt: null,
  scheduledArrivalAt: null,
  actualArrivalAt: null,
});
const day = "2026-12-01";
const stamp = (time: string) => `${day}T${time}`;

describe("journey timings", () => {
  it.each([
    ["11:45", "12:00", -15, "not-required"],
    ["12:00", "12:00", 0, "not-required"],
    ["12:01", "12:00", 1, "not-required"],
    ["12:14", "12:00", 14, "not-required"],
    ["12:15", "12:00", 15, "not-required"],
    ["12:16", "12:16", 16, "not-required"],
    ["13:00", "13:00", 60, "not-required"],
  ])(
    "records arrival %s as %s with delay %i and memo %s",
    (actual, recorded, delay, state) => {
      expect(
        calculateJourneyTimings({
          ...empty,
          scheduledArrivalAt: stamp("12:00"),
          actualArrivalAt: stamp(actual),
        }),
      ).toEqual({
        ok: true,
        recordedDepartureAt: null,
        departureDelayMinutes: null,
        recordedArrivalAt: stamp(recorded),
        arrivalDelayMinutes: delay,
        lateMemo: { state, date: null },
      });
    },
  );

  it.each([
    ["07:55", -5, "08:00"],
    ["08:00", 0, "08:00"],
    ["08:09", 9, "08:00"],
    ["08:10", 10, "08:00"],
    ["08:11", 11, "08:00"],
    ["09:00", 60, "08:00"],
    ["09:01", 61, "08:00"],
  ])(
    "records departure %s from the schedule despite the measured delay",
    (actual, delay, recorded) => {
      expect(
        calculateJourneyTimings({
          ...empty,
          scheduledDepartureAt: stamp("08:00"),
          actualDepartureAt: stamp(actual),
          scheduledArrivalAt: stamp("12:00"),
          actualArrivalAt: stamp("12:15"),
        }),
      ).toMatchObject({
        ok: true,
        recordedDepartureAt: stamp(recorded),
        departureDelayMinutes: delay,
        recordedArrivalAt: stamp("12:00"),
        lateMemo: { state: "not-required" },
      });
    },
  );

  it.each([false, true])(
    "handles all missing combinations with actual sources present = %s",
    (hasActual) => {
      for (const departureScheduled of [false, true]) {
        for (const departureActual of [false, true]) {
          for (const arrivalScheduled of [false, true]) {
            const result = calculateJourneyTimings({
              scheduledDepartureAt: departureScheduled ? stamp("08:00") : null,
              actualDepartureAt: departureActual ? stamp("08:05") : null,
              scheduledArrivalAt: arrivalScheduled ? stamp("12:00") : null,
              actualArrivalAt: hasActual ? stamp("12:15") : null,
            });
            expect(result).toEqual({
              ok: true,
              recordedDepartureAt: departureScheduled
                ? stamp("08:00")
                : departureActual
                  ? stamp("08:05")
                  : null,
              departureDelayMinutes:
                departureScheduled && departureActual ? 5 : null,
              recordedArrivalAt: hasActual
                ? stamp(arrivalScheduled ? "12:00" : "12:15")
                : null,
              arrivalDelayMinutes: arrivalScheduled && hasActual ? 15 : null,
              lateMemo: {
                state:
                  arrivalScheduled && hasActual ? "not-required" : "unknown",
                date: null,
              },
            });
          }
        }
      }
    },
  );

  it.each([
    ["2026-12-31T23:55", "2027-01-01T00:11", 16, "2027-01-01"],
    ["2026-04-30T23:44", "2026-05-01T00:00", 16, "2026-05-01"],
    ["2028-02-28T23:40", "2028-02-29T00:05", 25, "2028-02-29"],
    ["2026-12-01T12:00", "2026-12-03T12:47", 2927, "2026-12-03"],
  ])(
    "preserves the actual arrival date from %s to %s",
    (scheduled, actual, delay) => {
      expect(
        calculateJourneyTimings({
          ...empty,
          scheduledArrivalAt: scheduled,
          actualArrivalAt: actual,
        }),
      ).toMatchObject({
        ok: true,
        recordedArrivalAt: actual,
        arrivalDelayMinutes: delay,
        lateMemo: { state: "not-required", date: null },
      });
    },
  );

  it.each([
    ["scheduledDepartureAt", "2027-02-29T08:00"],
    ["actualDepartureAt", "2026-12-01T24:00"],
    ["scheduledArrivalAt", "2026-12-01T08:00Z"],
    ["actualArrivalAt", "2026-12-01 08:00"],
  ])("reports an invalid %s even beside missing timestamps", (field, value) => {
    expect(calculateJourneyTimings({ ...empty, [field]: value })).toEqual({
      ok: false,
      code: "INVALID_SOURCE_TIMESTAMP",
      field,
    });
  });

  it.each(["scheduled", "actual"] as const)(
    "rejects a backwards %s interval",
    (type) => {
      const arrivalField = `${type}ArrivalAt`;
      expect(
        calculateJourneyTimings({
          ...empty,
          [`${type}DepartureAt`]: stamp("22:00"),
          [arrivalField]: stamp("06:00"),
        }),
      ).toEqual({
        ok: false,
        code: "BACKWARDS_SOURCE_INTERVAL",
        field: arrivalField,
      });
    },
  );

  it("rejects backwards recorded timings even with valid source pairs", () => {
    expect(
      calculateJourneyTimings({
        scheduledDepartureAt: stamp("08:00"),
        scheduledArrivalAt: stamp("12:00"),
        actualDepartureAt: stamp("12:05"),
        manualDepartureAt: stamp("12:05"),
        actualArrivalAt: stamp("12:10"),
      }),
    ).toEqual({ ok: false, code: "BACKWARDS_RECORDED_INTERVAL" });
  });

  it("allows equal endpoints and leaves the frozen snapshots unchanged", () => {
    const input = Object.freeze({
      scheduledDepartureAt: stamp("12:00"),
      scheduledArrivalAt: stamp("12:00"),
      actualDepartureAt: stamp("12:00"),
      actualArrivalAt: stamp("12:00"),
    });
    const before = { ...input };
    expect(calculateJourneyTimings(input)).toMatchObject({
      ok: true,
      recordedDepartureAt: stamp("12:00"),
      recordedArrivalAt: stamp("12:00"),
      departureDelayMinutes: 0,
      arrivalDelayMinutes: 0,
    });
    expect(input).toEqual(before);
  });

  it("calculates departure and arrival consistently across process timezones", () => {
    const moduleUrl = new URL("./journey-timings.ts", import.meta.url).href;
    const input = {
      scheduledDepartureAt: "2026-03-08T01:00",
      actualDepartureAt: "2026-03-08T01:05",
      scheduledArrivalAt: "2026-03-08T01:55",
      actualArrivalAt: "2026-03-08T02:11",
    };
    const code = `
      import {calculateJourneyTimings} from ${JSON.stringify(moduleUrl)};
      console.log(JSON.stringify(calculateJourneyTimings(${JSON.stringify(input)})));
    `;
    const expected = {
      ok: true,
      recordedDepartureAt: input.scheduledDepartureAt,
      recordedArrivalAt: input.actualArrivalAt,
      departureDelayMinutes: 5,
      arrivalDelayMinutes: 16,
      lateMemo: { state: "not-required", date: null },
    };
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

it("retains the previous evening's schedule across midnight", () => {
  expect(
    calculateJourneyTimings({
      scheduledDepartureAt: "2026-11-29T23:55",
      actualDepartureAt: "2026-11-30T00:05",
      scheduledArrivalAt: "2026-11-30T08:00",
      actualArrivalAt: "2026-11-30T08:15",
    }),
  ).toMatchObject({
    recordedDepartureAt: "2026-11-29T23:55",
    recordedArrivalAt: "2026-11-30T08:00",
    lateMemo: { state: "not-required" },
  });
});

it("uses only an explicit departure correction and generates no Late Memo", () => {
  expect(
    calculateJourneyTimings({
      scheduledDepartureAt: "2026-11-29T23:40",
      actualDepartureAt: "2026-11-29T23:51",
      manualDepartureAt: "2026-11-29T23:50",
      scheduledArrivalAt: "2026-11-30T08:00",
      actualArrivalAt: "2026-11-30T08:16",
    }),
  ).toMatchObject({
    recordedDepartureAt: "2026-11-29T23:50",
    lateMemo: { state: "not-required", date: null },
  });
});
