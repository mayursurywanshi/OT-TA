import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { OtRegister } from "../../../../../shared/types/ot/register.js";
import {
  dutyBelongsToRegister,
  type Entry,
} from "../duty-entry/duty-form-data.js";
import {
  headerBandOverflows,
  PrintRegisterPage,
} from "./print-register-page.js";
import { dutyCellOverflows, unusedDutySpan } from "./print-duty-table.js";
import { paginateDuties } from "./print-pagination.js";
import { PrintPreviewPage } from "./print-preview-page.js";
import {
  fitPaperWidth,
  RegisterPaperPreview,
  stepZoom,
} from "./register-paper-preview.js";

import { dutyApi } from "../duty-entry/duty-api.js";
import { registerApi } from "../register/register-api.js";
import {
  boundedPage,
  loadPreview,
  matchingPreview,
  previewEligibility,
} from "./print-preview-state.js";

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

function physicalRows(count: number): Entry[] {
  const source = entry();
  return Array.from({ length: count }, (_, index) => ({
    ...source,
    id: index + 1,
    rows: [
      {
        ...source.rows[0]!,
        id: index + 1,
        dutyEntryId: index + 1,
        order: index,
        overrides: { dutyMinutes: null, progressiveMinutes: 60 * (index + 1) },
      },
    ],
  }));
}

describe("print pagination", () => {
  it.each([
    [0, [0]],
    [1, [1]],
    [9, [9]],
    [12, [12]],
    [13, [13]],
    [14, [13, 1]],
    [25, [13, 12]],
    [26, [13, 12, 1]],
    [37, [13, 12, 12]],
    [38, [13, 12, 12, 1]],
  ] as const)(
    "uses exact page capacity for %i duty rows",
    (count, expected) => {
      const input = physicalRows(count).reverse();
      const before = structuredClone(input);
      const pages = paginateDuties(input);
      expect(
        pages.map((page) => page.filter((row) => row.kind === "duty").length),
      ).toEqual(expected);
      expect(
        pages.flatMap((page) =>
          page.flatMap((row) => (row.kind === "duty" ? [row.row.id] : [])),
        ),
      ).toEqual(Array.from({ length: count }, (_, index) => index + 1));
      for (const [index, page] of pages.entries()) {
        expect(page).toHaveLength(13);
        if (index)
          expect(page[0]).toEqual({
            kind: "continuation",
            minutes: 60 * (13 + (index - 1) * 12),
          });
        expect(page.filter((row) => row.kind === "blank")).toHaveLength(
          13 - expected[index]! - Number(index > 0),
        );
      }
      expect(input).toEqual(before);
    },
  );

  it.each([
    [0, "00:00"],
    [null, ""],
    [3812, "63:32"],
  ] as const)(
    "renders the saved boundary value %s on a full repeated page with only two populated continuation cells",
    (value, text) => {
      const entries = physicalRows(14);
      entries[12]!.rows[0]!.overrides.progressiveMinutes = value;
      const markup = paper(entries);
      expect(
        markup.match(/RUNNING STAFF HOURS OF DUTY REGISTER/g),
      ).toHaveLength(2);
      expect(markup.match(/class="otta-print-duty-numbers"/g)).toHaveLength(2);
      const continuation = markup.match(
        /data-print-row="continuation">([\s\S]*?)<\/tr>/,
      )?.[1];
      const cells = Array.from(
        continuation!.matchAll(/<td>(.*?)<\/td>/g),
        (match) => match[1],
      );
      expect(cells).toEqual(
        Array.from({ length: 14 }, (_, i) =>
          i === 1 ? "Continue" : i === 10 ? text : "",
        ),
      );
      expect(markup.match(/data-print-row="blank"/g)).toHaveLength(11);
    },
  );

  it("uses backend effective checkpoints instead of underlying override or calculated values", () => {
    const entries = physicalRows(26);
    for (const [index, effective] of [
      [12, 0],
      [24, null],
    ] as const) {
      const duty = entries[index]!;
      duty.calculation = {
        status: effective === null ? "incomplete" : "completed",
        issues: [],
        calculatedSignOnAt: null,
        calculatedSignOffAt: null,
        effectiveSignOnAt: null,
        effectiveSignOffAt: null,
        closingProgressiveMinutes: effective,
      };
      duty.rows[0]!.calculation = {
        dutyState: "allocated",
        effectiveDutyMinutes: 480,
        calculatedProgressiveMinutes: 480,
        effectiveProgressiveMinutes: effective,
        column8Marker: null,
        journeyProjection: null,
      };
    }
    const pages = paginateDuties(entries);
    expect(pages[1]?.[0]).toEqual({ kind: "continuation", minutes: 0 });
    expect(pages[2]?.[0]).toEqual({ kind: "continuation", minutes: null });
  });

  it("keeps adjacent overnight physical rows and date-specific values across a page boundary", () => {
    const entries = physicalRows(12);
    const journey = entry();
    journey.rows[0]!.order = 12;
    journey.rows[0]!.overrides.progressiveMinutes = 780;
    journey.rows[1]!.rest.periodicNote = "Synthetic arrival rest";
    const pages = paginateDuties([...entries, journey]);
    expect(pages[0]?.at(-1)).toMatchObject({ kind: "duty", row: { id: 40 } });
    expect(pages[1]?.[0]).toEqual({ kind: "continuation", minutes: 780 });
    expect(pages[1]?.[1]).toMatchObject({
      kind: "duty",
      row: { id: 41, dutyDate: "2026-12-02" },
    });
    expect(
      paper([...entries, journey]).split('data-print-page="2"')[1],
    ).not.toContain("Synthetic arrival rest");
  });
});

describe("preview snapshot and output eligibility", () => {
  it("rejects old responses after switching or refreshing even when the register ID is the same", () => {
    const before = { id: record.id };
    const current = { id: record.id };
    const result = { record, entries: [entry()] };
    expect(
      matchingPreview(current, { request: before, result }),
    ).toBeUndefined();
    expect(
      matchingPreview({ id: 7 }, { request: before, result }),
    ).toBeUndefined();
    expect(matchingPreview(current, { request: current, result })).toBe(result);
  });

  it("reads fresh persisted details and rejects deleted, mismatched and failed snapshots", async () => {
    const headers = vi.spyOn(registerApi, "get");
    const duties = vi.spyOn(dutyApi, "list");
    const items = [entry()];
    try {
      headers.mockResolvedValue({ ok: true, data: record });
      duties.mockResolvedValue({ ok: true, data: { items } });
      expect(await loadPreview(record.id)).toEqual({ record, entries: items });
      const changed = {
        ...record,
        employee: { ...record.employee, name: "Synthetic refreshed" },
      };
      headers.mockResolvedValueOnce({ ok: true, data: changed });
      expect(await loadPreview(record.id)).toEqual({
        record: changed,
        entries: items,
      });
      expect(headers).toHaveBeenCalledTimes(2);
      expect(duties).toHaveBeenCalledTimes(2);
      headers.mockResolvedValueOnce({
        ok: false,
        error: { code: "REGISTER_NOT_FOUND", message: "Deleted" },
      });
      expect(await loadPreview(record.id)).toMatchObject({
        error: expect.stringContaining("no longer exists"),
      });
      duties.mockResolvedValueOnce({
        ok: true,
        data: { items: [{ ...entry(), registerId: 0 }] },
      });
      expect(await loadPreview(record.id)).toMatchObject({
        error: expect.stringContaining("Duty entries"),
      });
      headers.mockRejectedValueOnce(Error("Unavailable"));
      expect(await loadPreview(record.id)).toEqual({
        error: "The selected register could not be loaded.",
      });
    } finally {
      headers.mockRestore();
      duties.mockRestore();
    }
  });

  it("blocks empty, loading, unavailable, stale, mixed draft, pending and overflowing previews", () => {
    const request = { id: record.id };
    const snapshot = { record, entries: [entry()] };
    expect(
      previewEligibility(undefined, undefined, "pending").reasons[0],
    ).toMatch(/Select/);
    expect(previewEligibility(request, undefined, "valid").reasons[0]).toMatch(
      /load/,
    );
    expect(
      previewEligibility(request, { error: "Unavailable" }, "valid").eligible,
    ).toBe(false);
    expect(previewEligibility({ id: 0 }, snapshot, "valid").eligible).toBe(
      false,
    );
    expect(
      previewEligibility(request, { ...snapshot, entries: [] }, "valid")
        .reasons[0],
    ).toMatch(/no saved duty rows/);
    expect(
      previewEligibility(
        request,
        { ...snapshot, entries: [entry(), { ...entry(), rows: [] }] },
        "valid",
      ).reasons[0],
    ).toMatch(/Resolve/);
    expect(previewEligibility(request, snapshot, "pending").reasons[0]).toMatch(
      /all pages/,
    );
    expect(
      previewEligibility(request, snapshot, "overflow").reasons[0],
    ).toMatch(/Correct/);
    expect(previewEligibility(request, snapshot, "valid")).toEqual({
      eligible: true,
      reasons: [],
    });
  });

  it("clamps direct or sequential page requests after a snapshot shrinks", () => {
    expect(boundedPage(0, 3)).toBe(1);
    expect(boundedPage(2, 3)).toBe(2);
    expect(boundedPage(3, 2)).toBe(2);
    expect(boundedPage(3, 0)).toBe(1);
  });
});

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

  it("renders the approved English header with saved month, year and field widths", () => {
    const markup = paper([]);
    for (const text of [
      "S. C. Rly.",
      "G.R. 9 / C and T. 432-B",
      "RUNNING STAFF HOURS OF DUTY REGISTER FOR THE MONTH OF December 2026",
      "Period 01/12/2026 To 14/12/2026",
      "67mm 54mm 56mm 48mm 52mm",
      "P.F. No. 000123",
      "<dt>A/c or Ticket No.</dt><dd>000456</dd>",
    ])
      expect(markup).toContain(text);
    expect(
      [...markup.matchAll(/min-height:(\d+)mm/g)].map((match) => match[1]),
    ).toEqual(["210", "5", "6", "6", "8"]);
    expect(markup).toMatch(
      /Period 01\/12\/2026 To 14\/12\/2026.*P\.F\. No\. 000123.*RUNNING STAFF.*<dt>A\/c or Ticket No\.<\/dt>/,
    );
    expect(markup).not.toContain("PF/A/c");
  });

  it("leaves optional fields blank and supports another render of the same page shell", () => {
    const empty: OtRegister = {
      ...record,
      employee: {
        name: null,
        designation: null,
        pfNumber: null,
        accountOrTicketNumber: null,
        headquarters: null,
        shedOrYard: null,
      },
      period: { ...record.period, month: null, year: null },
    };
    const page = (zoom: number) =>
      renderToStaticMarkup(
        createElement(PrintRegisterPage, {
          record: empty,
          zoom,
          children: "Synthetic body",
        }),
      );
    for (const zoom of [50, 150]) {
      const markup = page(zoom);
      expect(markup.match(/<dd><\/dd>/g)).toHaveLength(5);
      expect(markup).toContain("width:297mm;min-height:210mm");
      expect(markup).toContain("Synthetic body");
      expect(markup).toContain('data-print-layout="pending"');
      expect(markup).not.toContain("December");
    }
  });

  it("rejects a band that cannot fit without shrinking approved geometry at different zooms", () => {
    for (const scale of [0.5, 1, 1.5]) {
      expect(headerBandOverflows(277 * scale, 8 * scale, 8)).toBe(false);
      expect(headerBandOverflows(277 * scale, 8.8 * scale, 8)).toBe(true);
    }
  });

  it("preserves fourteen numbered, centered, bordered columns and separates overnight dates", () => {
    const markup = paper([entry()]);
    expect(markup.match(/scope="col"/g)).toHaveLength(14);
    expect(markup.match(/scope="row"/g)).toHaveLength(2);
    const body = markup.split("<tbody>")[1]!;
    expect(body.match(/<td\b/g)).toHaveLength(26 + 11 * 14);
    expect(markup).toContain("Duty Hours from departure to arrival");
    expect(markup).toContain('colSpan="2" scope="colgroup">Station');
    expect(markup).toContain(
      'class="otta-print-duty-numbers"><td></td><td>1</td>',
    );
    expect(
      Array.from(markup.matchAll(/<col style="width:(\d+)mm"/g), (m) =>
        Number(m[1]),
      ),
    ).toEqual([18, 24, 18, 18, 17, 16, 18, 19, 24, 26, 23, 14, 15, 27]);
    expect(markup).toContain("otta-print-duty-label");
    expect(markup).toContain("In Route");
    expect(markup).toContain(">00:00</span>");
    expect(markup).not.toContain("27:30");
    expect(markup).toContain(">22:00</time>");
    expect(markup).toContain("02/12/2026 06:30");
    expect(body).not.toMatch(
      /colspan|\(entered\)|\(manual\)|\(calculated\)|Late Memo/i,
    );
  });

  it("spans only consecutive unused cells and protects projections and dash markers", () => {
    expect(
      unusedDutySpan(["date", "", "", "", "", "", "09:00", "17:00"]),
    ).toEqual({ start: 1, width: 93 });
    expect(
      unusedDutySpan([
        "date",
        "00042",
        "—",
        "TEST-B",
        "—",
        "00:00",
        "",
        "07:00",
      ]),
    ).toBeUndefined();
    expect(
      unusedDutySpan(["date", "00042", "", "", "22:00", "—", "—", "—"]),
    ).toEqual({ start: 2, width: 36 });
  });

  it("detects horizontal or vertical overflow and allows corrected cell geometry", () => {
    for (const mm of [2, 4, 6]) {
      expect(dutyCellOverflows(60, 62, 7.2 * mm, mm)).toBe(true);
      expect(dutyCellOverflows(60, 60, 7.5 * mm, mm)).toBe(true);
      expect(dutyCellOverflows(60, 60, 7.2 * mm, mm)).toBe(false);
    }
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
    expect(fitPaperWidth(1200)).toBe(106);
    expect(fitPaperWidth(562)).toBe(50);
    expect(fitPaperWidth(3000)).toBe(200);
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
    expect(markup).toMatch(/<button[^>]*disabled[^>]*>Download PDF<\/button>/);
    expect(markup).toContain("Select a saved register");
    expect(markup).not.toContain("RUNNING STAFF HOURS OF DUTY REGISTER");
  });
});
