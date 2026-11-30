import { describe, expect, it } from "vitest";
import {
  formatCivilDate,
  formatCivilDateTime,
  formatClock,
  formatDuration,
  parseCivilDate,
} from "./civil-format.js";

describe("frontend civil formatting", () => {
  it.each([
    ["2026-11-01", "01/11/2026"],
    ["2026-11-14", "14/11/2026"],
    ["2027-01-02", "02/01/2027"],
    ["2028-02-29", "29/02/2028"],
    ["0001-01-01", "01/01/0001"],
  ])("round trips %s across the input boundary", (iso, display) => {
    expect(formatCivilDate(iso)).toBe(display);
    expect(parseCivilDate(display)).toBe(iso);
  });

  it.each([
    "29/02/2027",
    "31/11/2026",
    "01/13/2026",
    "01/01/0000",
    "2026-11-01",
  ])("rejects %s as a display date", (value) => {
    expect(parseCivilDate(value)).toBeNull();
  });

  it("keeps clock times in 24-hour form and preserves the actual overnight date for details", () => {
    expect(formatClock("2027-01-02T00:00")).toBe("00:00");
    expect(formatCivilDateTime("2027-01-02T23:59")).toBe("02/01/2027 23:59");
    expect(formatClock("07:00 PM")).toBe("");
  });

  it.each([
    [0, "00:00"],
    [480, "08:00"],
    [1440, "24:00"],
    [1650, "27:30"],
    [null, ""],
  ])("formats elapsed %s minutes", (minutes, expected) => {
    expect(formatDuration(minutes)).toBe(expected);
  });
});
