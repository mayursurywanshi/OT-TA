import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { OtRegister } from "../../../../../shared/types/ot/register.js";
import {
  dutyBelongsToRegister,
  type Entry,
} from "../duty-entry/duty-form-data.js";
import { PrintPreviewPage } from "./print-preview-page.js";
import {
  fitPaper,
  RegisterPaperPreview,
  stepZoom,
} from "./register-paper-preview.js";

const record: OtRegister = {
  id: 49,
  createdAt: "",
  updatedAt: "",
  employee: {
    name: "TEST Employee",
    designation: "Test Technician",
    pfNumber: "000123",
    accountOrTicketNumber: "000456",
    headquarters: null,
    shedOrYard: null,
  },
  period: { from: "2026-12-01", to: "2026-12-14", month: 12, year: 2026 },
};

function entry(): Entry {
  const date = "2026-12-01";
  return {
    id: 70,
    registerId: record.id,
    createdAt: "",
    updatedAt: "",
    order: 1,
    dutyDate: date,
    type: "IN_ROUTE",
    journeyDate: null,
    description: null,
    train: {
      number: "00042",
      name: null,
      from: { code: "TESTA", name: null },
      to: { code: null, name: null },
      source: null,
      retrievedAt: null,
    },
    timings: {
      scheduledDepartureAt: null,
      scheduledArrivalAt: null,
      actualDepartureAt: date + "T22:00",
      actualArrivalAt: "2026-12-02T06:30",
      recordedDepartureAt: null,
      recordedArrivalAt: null,
      calculatedSignOnAt: null,
      calculatedSignOffAt: null,
      departureDelayMinutes: null,
      arrivalDelayMinutes: null,
    },
    overrides: { signOnAt: null, signOffAt: null },
    rows: Array.from({ length: 2 }, (_, index) => ({
      id: 40 + index,
      dutyEntryId: 70,
      registerId: record.id,
      dutyDate: index ? "2026-12-02" : date,
      order: index,
      createdAt: "",
      updatedAt: "",
      lateMemo: false,
      runningMinutes: null,
      calculatedDutyMinutes: null,
      overrides: { dutyMinutes: index ? null : 0, progressiveMinutes: null },
      rest: {
        outStationMinutes: null,
        homeStationMinutes: null,
        periodicMinutes: 1650,
        nightInBed: false,
        periodicNote: null,
      },
    })),
  };
}

const paper = (entries: Entry[]) =>
  renderToStaticMarkup(
    createElement(RegisterPaperPreview, { record, entries, zoom: 100 }),
  );

describe("read-only print preview", () => {
  it("rejects a duty or physical row from a different record", () => {
    expect(dutyBelongsToRegister(entry(), record.id)).toBe(true);
    expect(dutyBelongsToRegister(entry(), record.id + 1)).toBe(false);
    const wrongEntry = entry();
    wrongEntry.rows[0]!.dutyEntryId += 1;
    expect(dutyBelongsToRegister(wrongEntry, record.id)).toBe(false);
    const wrongRegister = entry();
    wrongRegister.rows[0]!.registerId += 1;
    expect(dutyBelongsToRegister(wrongRegister, record.id)).toBe(false);
  });

  it("renders the A4 landscape header without internal IDs or controls", () => {
    const markup = paper([]);
    expect(markup).toContain("width:297mm;min-height:210mm");
    for (const value of [
      "TEST Employee",
      "000123",
      "000456",
      "01/12/2026",
      "14/12/2026",
    ])
      expect(markup).toContain(value);
    expect(markup).not.toContain("Register ID");
    expect(markup).not.toMatch(/<button/);
    expect(markup).toContain("No duty rows have been recorded.");
  });

  it("preserves fourteen numbered, centered, bordered columns and separates overnight dates", () => {
    const markup = paper([entry()]);
    expect(markup.match(/scope="col"/g)).toHaveLength(14);
    expect(markup.match(/scope="row"/g)).toHaveLength(2);
    expect(markup.match(/<td\b/g)).toHaveLength(26);
    expect(markup).toContain("8. Duty Hours from departure to arrival");
    expect(markup).toContain("text-align:center;vertical-align:middle");
    expect(markup).toContain("border-collapse:collapse");
    expect(markup).toContain("::before");
    expect(markup).toContain("::after");
    expect(markup).toContain("In Route");
    expect(markup).toContain(">00:00</span>");
    expect(markup).toContain("27:30");
    expect(markup).toContain(">22:00</time>");
    expect(markup).toContain("02/12/2026 06:30");
    expect(markup).not.toMatch(
      /colspan|\(entered\)|\(manual\)|\(calculated\)|Late Memo/i,
    );
  });

  it("keeps all long-register rows and identifies rowless entries without adding a physical row", () => {
    const entries = Array.from({ length: 9 }, (_, index) => {
      const item = entry();
      return {
        ...item,
        id: 70 + index,
        rows: item.rows.map((row) => ({
          ...row,
          id: row.id + index * 2,
          dutyEntryId: 70 + index,
        })),
      };
    });
    entries.push({
      ...entry(),
      id: 500,
      type: "OTHER",
      description: "TEST rowless entry",
      rows: [],
    });
    const markup = paper(entries);
    expect(markup.match(/scope="row"/g)).toHaveLength(18);
    expect(markup).toContain("Entries without saved duty rows");
    expect(markup).toContain("TEST rowless entry");
  });

  it("fits both landscape dimensions and bounds manual zoom", () => {
    expect(fitPaper(1200, 800)).toBe(100);
    expect(fitPaper(562, 400)).toBe(50);
    expect(fitPaper(1200, 300)).toBeLessThan(50);
    expect(stepZoom(50, -1)).toBe(50);
    expect(stepZoom(200, 1)).toBe(200);
    expect(stepZoom(stepZoom(100, 1), -1)).toBe(100);
  });

  it("leaves both output controls disabled and does not initially render a register", () => {
    const markup = renderToStaticMarkup(
      createElement(PrintPreviewPage, {
        initialId: null,
        connection: { status: "checking", retry() {} },
        create() {},
        savedRegisters() {},
      }),
    );
    expect(markup).toMatch(/<button[^>]*disabled[^>]*>Print<\/button>/);
    expect(markup).toMatch(/<button[^>]*disabled[^>]*>Save PDF<\/button>/);
    expect(markup).toContain("Select a saved register");
    expect(markup).not.toContain("OVERTIME DUTY REGISTER");
  });
});
