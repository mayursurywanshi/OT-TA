import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import {
  addCalendarDays,
  addCivilMinutes,
  compareCivilDates,
  daysInMonth,
  elapsedCivilMinutes,
  fromCivilMinutes,
  isCivilDate,
  isCivilDateTime,
  isCivilTime,
  isLeapYear,
  isMidnight,
  nextMidnight,
  signedCivilMinutes,
  splitDurationMinutes,
  subtractCivilMinutes,
  toCivilMinutes,
  toDurationMinutes,
} from "./civil-time.js";

describe("civil time arithmetic", () => {
  it.each([
    ["2026-12-01T08:00", "2026-12-01T12:00", 240],
    ["2026-12-01T22:00", "2026-12-02T06:00", 480],
    ["2026-12-31T23:55", "2027-01-01T00:11", 16],
    ["2026-12-01T08:00", "2026-12-01T08:00", 0],
    ["2026-12-01T08:00", "2026-12-03T09:00", 2940],
  ])("measures elapsed minutes from %s to %s", (start, end, expected) => {
    expect(elapsedCivilMinutes(start, end)).toBe(expected);
  });

  it("adds and subtracts signed offsets across midnight and year rollover", () => {
    expect(subtractCivilMinutes("2027-01-01T00:30", 60)).toBe(
      "2026-12-31T23:30",
    );
    expect(addCivilMinutes("2026-12-31T23:30", 60)).toBe("2027-01-01T00:30");
    expect(addCivilMinutes("2027-01-01T00:30", -60)).toBe("2026-12-31T23:30");
    expect(subtractCivilMinutes("2026-12-31T23:30", -60)).toBe(
      "2027-01-01T00:30",
    );
  });

  it("handles Gregorian leap years and calendar-day ordering", () => {
    expect(isLeapYear(1900)).toBe(false);
    expect(isLeapYear(2000)).toBe(true);
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(2027, 2)).toBe(28);
    expect(addCalendarDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addCalendarDays("2028-03-01", -1)).toBe("2028-02-29");
    expect(addCalendarDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(compareCivilDates("2026-12-31", "2027-01-01")).toBe(-1);
    expect(compareCivilDates("2027-01-01", "2026-12-31")).toBe(1);
    expect(compareCivilDates("2027-01-01", "2027-01-01")).toBe(0);
  });

  it("validates exact date, clock and datetime shapes", () => {
    for (const value of [
      "2027-02-29",
      "1900-02-29",
      "0000-01-01",
      "10000-01-01",
      "2026-04-31",
      "2026-1-01",
      "2026-12-01\n",
      null,
    ])
      expect(isCivilDate(value)).toBe(false);
    expect(isCivilDate("2000-02-29")).toBe(true);
    for (const value of ["24:00", "08:60", "8:00", "08:00\n", "08:00:00", 800])
      expect(isCivilTime(value)).toBe(false);
    for (const value of ["00:00", "23:59"])
      expect(isCivilTime(value)).toBe(true);
    for (const value of [
      "2026-12-01 08:00",
      "2026-12-01T08:00Z",
      "2026-12-01T08:00+05:30",
      "2026-12-01T08:00\n",
    ])
      expect(isCivilDateTime(value)).toBe(false);
    expect(isCivilDateTime("0001-01-01T00:00")).toBe(true);
  });

  it("preserves signed differences, nulls and zero without inferring overnight", () => {
    expect(signedCivilMinutes("2026-12-01T08:55", "2026-12-01T09:00")).toBe(-5);
    expect(signedCivilMinutes(null, "2026-12-01T09:00")).toBeNull();
    expect(elapsedCivilMinutes("2026-12-01T00:00", null)).toBeNull();
    expect(elapsedCivilMinutes(null, null)).toBeNull();
    expect(() =>
      elapsedCivilMinutes("2026-12-01T22:00", "2026-12-01T06:00"),
    ).toThrow(RangeError);
    expect(() => elapsedCivilMinutes(null, "malformed")).toThrow(RangeError);
  });

  it("identifies midnight and the strictly following midnight", () => {
    expect(isMidnight("2026-12-31T00:00")).toBe(true);
    expect(isMidnight("2026-12-31T23:59")).toBe(false);
    expect(nextMidnight("2026-12-31T00:00")).toBe("2027-01-01T00:00");
    expect(nextMidnight("2026-12-31T23:59")).toBe("2027-01-01T00:00");
    expect(() => nextMidnight("9999-12-31T12:00")).toThrow(RangeError);
  });

  it.each([
    "0001-01-01T00:00",
    "0004-02-29T00:30",
    "0099-12-31T23:59",
    "1900-03-01T10:20",
    "2000-02-29T11:40",
    "9999-12-31T23:59",
  ])("round-trips %s", (value) => {
    expect(fromCivilMinutes(toCivilMinutes(value))).toBe(value);
  });

  it("rejects invalid input and overflows at both supported bounds", () => {
    const first = "0001-01-01T00:00";
    const last = "9999-12-31T23:59";
    expect(toCivilMinutes(first)).toBe(0);
    expect(() => subtractCivilMinutes(first, 1)).toThrow(RangeError);
    expect(() => addCivilMinutes(last, 1)).toThrow(RangeError);
    expect(() => addCalendarDays(first.slice(0, 10), -1)).toThrow(RangeError);
    expect(() => addCalendarDays(last.slice(0, 10), 1)).toThrow(RangeError);
    expect(() => addCalendarDays("bad", 0)).toThrow(RangeError);
    expect(() => daysInMonth(2027, 13)).toThrow(RangeError);
    expect(() => isLeapYear(0)).toThrow(RangeError);
    for (const value of [0.5, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => addCivilMinutes(first, value)).toThrow(RangeError);
      expect(() => addCalendarDays(first.slice(0, 10), value)).toThrow(
        RangeError,
      );
      expect(() => fromCivilMinutes(value)).toThrow(RangeError);
    }
    expect(() => fromCivilMinutes(-1)).toThrow(RangeError);
    expect(() => fromCivilMinutes(Number.MAX_SAFE_INTEGER)).toThrow(RangeError);
  });

  it("converts long durations without wrapping or rounding", () => {
    const total =
      toDurationMinutes(8, 0) +
      toDurationMinutes(4, 0) +
      toDurationMinutes(12, 47);
    expect(total).toBe(1487);
    expect(splitDurationMinutes(total)).toEqual({ hours: 24, minutes: 47 });
    expect(splitDurationMinutes(0)).toEqual({ hours: 0, minutes: 0 });
    const max = splitDurationMinutes(Number.MAX_SAFE_INTEGER);
    expect(toDurationMinutes(max.hours, max.minutes)).toBe(
      Number.MAX_SAFE_INTEGER,
    );
    for (const [hours, minutes] of [
      [-1, 0],
      [1, 60],
      [1, -1],
      [1, 0.25],
      [1.5, 0],
      [Number.MAX_SAFE_INTEGER, 0],
    ] as const)
      expect(() => toDurationMinutes(hours, minutes)).toThrow(RangeError);
    expect(() => splitDurationMinutes(-1)).toThrow(RangeError);
    expect(() => splitDurationMinutes(1.5)).toThrow(RangeError);
  });

  it("produces identical results across process timezones, including DST boundaries", () => {
    const moduleUrl = new URL("./civil-time.ts", import.meta.url).href;
    const code = `
      import {addCivilMinutes, elapsedCivilMinutes, nextMidnight} from ${JSON.stringify(moduleUrl)};
      console.log(JSON.stringify([
        addCivilMinutes("2026-03-08T01:30", 60),
        elapsedCivilMinutes("2026-11-01T00:00", "2026-11-02T00:00"),
        nextMidnight("2026-12-31T23:59")
      ]));
    `;
    const results = ["UTC", "Asia/Kolkata", "America/New_York"].map((TZ) =>
      execFileSync(
        process.execPath,
        ["--import", "tsx", "--input-type=module", "-e", code],
        {
          encoding: "utf8",
          env: { ...process.env, TZ },
        },
      ).trim(),
    );
    const expected = JSON.stringify([
      "2026-03-08T02:30",
      1440,
      "2027-01-01T00:00",
    ]);
    expect(results).toEqual([expected, expected, expected]);
  });
});
