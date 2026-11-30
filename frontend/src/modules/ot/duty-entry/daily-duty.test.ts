import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  dailyChangeNotice,
  dailyDefaults,
  dailyDraft,
  dailyTimes,
  omitUnsetCreateFields,
  visibleTimes,
} from "./daily-duty-data.js";
import { DailyDutyFields } from "./daily-duty-dialog.js";
import { dateOptions, dutyPayload } from "./duty-form-data.js";
import type { DutyType, Entry } from "./duty-form-data.js";

const date = "2026-12-20";
const saved: Entry = {
  id: 4,
  registerId: 9,
  order: 0,
  type: "TRAIN_DUTY",
  dutyDate: date,
  journeyDate: date,
  description: "Synthetic",
  createdAt: "",
  updatedAt: "",
  train: {
    number: "00042",
    name: "Synthetic Express",
    from: { code: "TSTA", name: "Test Station A" },
    to: { code: "TSTB", name: "Test Station B" },
    source: "Synthetic",
    retrievedAt: null,
  },
  timings: {
    scheduledDepartureAt: "2026-12-20T23:00",
    scheduledArrivalAt: "2026-12-21T00:30",
    actualDepartureAt: "2026-12-20T23:10",
    actualArrivalAt: "2026-12-21T00:40",
    recordedDepartureAt: null,
    recordedArrivalAt: null,
    calculatedSignOnAt: null,
    calculatedSignOffAt: null,
    departureDelayMinutes: null,
    arrivalDelayMinutes: null,
  },
  overrides: { signOnAt: "2026-12-20T22:00", signOffAt: "2026-12-21T01:00" },
  rows: [date, "2026-12-21"].map((dutyDate, index) => ({
    id: 20 + index,
    registerId: 9,
    dutyEntryId: 4,
    dutyDate,
    order: index,
    createdAt: "",
    updatedAt: "",
    runningMinutes: null,
    calculatedDutyMinutes: null,
    lateMemo: false,
    overrides: { dutyMinutes: 90, progressiveMinutes: 0 },
    rest: {
      outStationMinutes: 0,
      homeStationMinutes: null,
      periodicMinutes: 60,
      nightInBed: false,
      periodicNote: "Synthetic",
    },
  })),
};

describe("daily duty form", () => {
  it.each([
    [
      "TRAIN_DUTY",
      [
        "actualDepartureAt",
        "actualArrivalAt",
        "manualSignOnAt",
        "manualSignOffAt",
      ],
    ],
    ["MAINTENANCE", ["manualSignOnAt", "manualSignOffAt"]],
    ["TR", []],
    ["LAP", []],
    ["IN_ROUTE", []],
  ] as const)("shows only the daily fields for %s", (type, expected) => {
    const input = { ...dailyDefaults(date), type };
    const markup = renderToStaticMarkup(
      createElement(DailyDutyFields, {
        input,
        dates: dateOptions(date, "2027-01-02"),
        change() {},
      }),
    );
    expect(markup).toContain("Train No. / Duty");
    expect(visibleTimes(type, false)).toEqual(expected);
    for (const key of Object.keys(dailyTimes) as (keyof typeof dailyTimes)[]) {
      expect(markup.includes(dailyTimes[key])).toBe(
        expected.some((field) => field === key),
      );
    }
    expect(markup).not.toMatch(
      /Journey Date|From station code|Duty rows|Night in Bed|Progressive override|Train name/,
    );
  });

  it("uses the selected date and preserves leading zeros in a minimal create payload", () => {
    const input = dailyDefaults(date);
    input.number = "00042";
    input.clocks.actualDepartureAt = "08:00";
    input.clocks.actualArrivalAt = "09:30";
    const payload = dutyPayload(dailyDraft(input));
    expect(payload.parsed.data).toMatchObject({
      dutyType: "TRAIN_DUTY",
      dutyDate: date,
      journeyDate: date,
      trainNumber: "00042",
      actualDepartureAt: date + "T08:00",
      actualArrivalAt: date + "T09:30",
      scheduledDepartureAt: null,
      rows: [{ dutyDate: date }],
    });
  });

  it("keeps entered overnight dates and rejects an invalid clock", () => {
    const input = dailyDefaults(date);
    input.number = "00042";
    input.clocks.actualArrivalAt = "00:15";
    input.dates.actualArrivalAt = "2026-12-21";
    expect(dutyPayload(dailyDraft(input)).parsed.data).toMatchObject({
      actualArrivalAt: "2026-12-21T00:15",
    });
    input.clocks.actualArrivalAt = "24:30";
    expect(dutyPayload(dailyDraft(input)).parsed.success).toBe(false);
  });

  it.each(["TR", "LAP", "MAINTENANCE", "IN_ROUTE"] as DutyType[])(
    "creates one selected-date row for %s",
    (type) => {
      const input = { ...dailyDefaults(date), type };
      const payload = dutyPayload(dailyDraft(input));
      expect(payload.parsed.data).toMatchObject({
        dutyType: type,
        rows: [{ dutyDate: date }],
        trainNumber: null,
        manualSignOnAt: null,
      });
      if (payload.kind !== "create" || !payload.parsed.success)
        throw Error("Expected valid create");
      const create = omitUnsetCreateFields(payload.parsed.data);
      expect(create).not.toHaveProperty("trainNumber");
      expect(create).not.toHaveProperty("manualSignOnAt");
    },
  );

  it("sends only the intended edit and preserves the hidden snapshot and row IDs", () => {
    const input = dailyDefaults(date, saved);
    input.clocks.manualSignOffAt = "01:15";
    expect(dutyPayload(dailyDraft(input, saved), saved).parsed.data).toEqual({
      manualSignOffAt: "2026-12-21T01:15",
    });
  });

  it("retains In Route journey values when adding optional signing times", () => {
    const entry = { ...saved, type: "IN_ROUTE" } satisfies Entry;
    const input = dailyDefaults(date, entry);
    input.clocks.manualSignOnAt = "22:15";
    expect(dutyPayload(dailyDraft(input, entry), entry).parsed.data).toEqual({
      manualSignOnAt: date + "T22:15",
    });
  });

  it("requires an explanation for train replacement and preserves scheduled times", () => {
    const input = dailyDefaults(date, saved);
    input.number = "00123";
    input.cached = { number: "00123", name: "New Synthetic", fromCode: "TSTC" };
    expect(dailyChangeNotice(input, saved)).toContain(
      "Scheduled times are kept",
    );
    expect(dutyPayload(dailyDraft(input, saved), saved).parsed.data).toEqual({
      trainNumber: "00123",
      trainName: "New Synthetic",
      fromStationCode: "TSTC",
      toStationCode: null,
      fromStationName: null,
      toStationName: null,
      trainSource: null,
    });
  });

  it("explains destructive type changes and clears only incompatible fields", () => {
    const input = { ...dailyDefaults(date, saved), type: "TR" as const };
    expect(dailyChangeNotice(input, saved)).toContain("incompatible");
    const payload = dutyPayload(dailyDraft(input, saved), saved);
    expect(payload.parsed.data).toMatchObject({
      dutyType: "TR",
      trainNumber: null,
      manualSignOnAt: null,
      manualSignOffAt: null,
      rows: {
        update: [
          { id: 20, manualDutyMinutes: null },
          { id: 21, manualDutyMinutes: null },
        ],
      },
    });
  });
});
