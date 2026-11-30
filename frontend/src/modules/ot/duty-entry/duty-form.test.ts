import { formatDuration, parseDuration } from "../../../utils/civil-format.js";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  dateOptions,
  dutyLabels,
  dutyPayload,
  makeDraft,
  makeRow,
} from "./duty-form-data.js";
import type { Entry } from "./duty-form-data.js";
import { DutyTable, headings, validDutySelection } from "./duty-table.js";

const record: Entry = {
  id: 7,
  registerId: 23,
  order: 0,
  type: "IN_ROUTE",
  dutyDate: "2026-12-31",
  journeyDate: "2026-12-31",
  description: null,
  createdAt: "",
  updatedAt: "",
  train: {
    number: "00042",
    name: null,
    from: { code: "TSTA", name: "Test Station A" },
    to: { code: "TSTB", name: "Test Station B" },
    source: null,
    retrievedAt: null,
  },
  timings: {
    scheduledDepartureAt: null,
    scheduledArrivalAt: null,
    recordedDepartureAt: null,
    recordedArrivalAt: null,
    actualDepartureAt: "2026-12-31T23:59",
    actualArrivalAt: "2027-01-02T00:00",
    calculatedSignOnAt: null,
    calculatedSignOffAt: null,
    departureDelayMinutes: null,
    arrivalDelayMinutes: null,
  },
  overrides: { signOnAt: null, signOffAt: null },
  rows: ["2026-12-31", "2027-01-01"].map((date, index) => ({
    id: 40 + index,
    dutyEntryId: 7,
    registerId: 23,
    dutyDate: date,
    order: 0,
    createdAt: "",
    updatedAt: "",
    runningMinutes: null,
    calculatedDutyMinutes: null,
    lateMemo: false,
    overrides: { dutyMinutes: null, progressiveMinutes: null },
    rest: {
      outStationMinutes: null,
      homeStationMinutes: null,
      periodicMinutes: null,
      nightInBed: null,
      periodicNote: null,
    },
  })),
};

describe("duty register form", () => {
  it.each([
    ["2026-12-20", "2027-01-02"],
    ["2028-02-20", "2028-03-04"],
    ["2027-02-20", "2027-03-05"],
  ])("lists only fourteen dates from %s", (from, to) => {
    const dates = dateOptions(from, to);
    expect(dates).toHaveLength(14);
    expect(dates.at(-1)).toBe(to);
  });

  it.each([
    ["27:30", 1650],
    ["08:30", 510],
    ["00:00", 0],
    ["", null],
    ["-1:20", NaN],
    ["10:60", NaN],
    ["999999999999999999:00", NaN],
  ])("parses elapsed %s", (raw, expected) => {
    expect(parseDuration(raw)).toEqual(expected);
    if (expected !== null && Number.isFinite(expected))
      expect(formatDuration(expected)).toBe(raw);
  });

  it.each(Object.keys(dutyLabels) as (keyof typeof dutyLabels)[])(
    "creates an explicit %s row",
    (dutyType) => {
      const draft = makeDraft("2026-12-31");
      draft.dutyType = dutyType;
      draft.trainNumber = "00042";
      const payload = dutyPayload(draft);
      expect(payload.parsed.success).toBe(true);
      if (!payload.parsed.success || payload.kind !== "create") return;
      expect(payload.parsed.data.trainNumber).toBe(
        ["IN_ROUTE", "TRAIN_DUTY"].includes(dutyType) ? "00042" : null,
      );
      expect(payload.parsed.data.rows).toHaveLength(1);
    },
  );

  it("preserves overnight civil values and rejects impossible clock values", () => {
    const draft = makeDraft(record.dutyDate, record);
    draft.actualArrivalAt = "2027-01-02T00:01";
    const valid = dutyPayload(draft, record);
    expect(valid.parsed.data).toEqual({ actualArrivalAt: "2027-01-02T00:01" });
    draft.actualArrivalAt = "2027-01-02T24:30";
    expect(dutyPayload(draft, record).parsed.success).toBe(false);
  });

  it("updates durable row IDs, removes only the requested row, and preserves zero and null", () => {
    const draft = makeDraft(record.dutyDate, record);
    draft.rows[0]!.progressiveOverrideMinutes = "00:00";
    draft.rows[0]!.nightInBed = "no";
    draft.rows[0]!.outStationRestMinutes = "27:30";
    draft.rows.splice(1, 1, makeRow("2027-01-02"));
    const payload = dutyPayload(draft, record);
    expect(payload.parsed.data).toMatchObject({
      rows: {
        update: [
          {
            id: 40,
            progressiveOverrideMinutes: 0,
            nightInBed: false,
            outStationRestMinutes: 1650,
          },
        ],
        remove: [41],
        add: [
          { dutyDate: "2027-01-02", nightInBed: null, manualDutyMinutes: null },
        ],
      },
    });
    expect(payload.parsed.data).not.toHaveProperty("timings");
  });

  it("renders fourteen numbered headings and fourteen unmerged cells per physical row", () => {
    const markup = renderToStaticMarkup(
      createElement(DutyTable, { entries: [record], select() {} }),
    );
    expect(markup.match(/scope="col"/g)).toHaveLength(14);
    expect(markup.match(/<td\b/g)).toHaveLength(26);
    expect(markup.match(/scope="row"/g)).toHaveLength(2);
    expect(markup).not.toMatch(/colspan/i);
    expect(markup).not.toContain("Late Memo");
    expect(markup).toContain(headings[8]);
    expect(markup).toContain("In Route");
    expect(
      markup.match(/<time[^>]+dateTime="2026-12-31T23:59"/gi),
    ).toHaveLength(1);
  });

  it("keeps full special labels and visible border styles and leaves null values blank", () => {
    const row = record.rows[0]!;
    const entry = {
      ...record,
      type: "MAINTENANCE" as const,
      rows: [
        {
          ...row,
          overrides: { dutyMinutes: 0, progressiveMinutes: null },
        },
      ],
    };
    const markup = renderToStaticMarkup(
      createElement(DutyTable, { entries: [entry], select() {} }),
    );
    expect(markup).toContain("Maintenance Duty");
    expect(markup).toContain("white-space:nowrap");
    expect(markup).toContain("::before");
    expect(markup).toContain("::after");
    expect(markup).toContain("border-collapse:collapse");
    expect(markup).toContain("#64748B");
    expect(markup).toContain(">00:00</span>");
    expect(markup).not.toContain(">—</td>");
    expect(markup).toMatch(/<time[^>]*>23:59<\/time>/);
    expect(markup).toContain('title="31/12/2026 23:59 (entered)"');
  });

  it("keeps a choice only if both IDs still match, even when entries share a date", () => {
    const row = record.rows[0]!;
    const other = {
      ...record,
      id: 8,
      rows: [{ ...row, id: 88, dutyEntryId: 8 }],
    };
    const selected = { entryId: other.id, rowId: 88 };
    expect(validDutySelection([record, other], selected)).toBe(selected);
    expect(validDutySelection([record], selected)).toBeUndefined();
    expect(
      validDutySelection([record, other], { entryId: 7, rowId: 88 }),
    ).toBeUndefined();
    expect(
      validDutySelection([{ ...other, rows: [] }], { entryId: 8 }),
    ).toEqual({ entryId: 8 });
  });

  it("centers heading and data cells only within the register table", () => {
    const markup = renderToStaticMarkup(
      createElement(DutyTable, { entries: [record], select() {} }),
    );
    expect(markup).toMatch(
      /\.css-[\w-]+ th,\.css-[\w-]+ td\{[^}]*text-align:center;vertical-align:middle;/,
    );
  });

  it("renders an empty state without fabricating a row", () => {
    const markup = renderToStaticMarkup(
      createElement(DutyTable, { entries: [], select() {} }),
    );
    expect(markup).toContain("No duty rows have been recorded.");
    expect(markup).not.toMatch(/<td\b/);
  });
});
