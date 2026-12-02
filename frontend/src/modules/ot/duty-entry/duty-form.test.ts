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
import { dutyResponse } from "../../../../../shared/validations/ot/duty-entry.js";
import { initializeDatabase } from "../../../../../backend/src/database/connection.js";
import { createDutyService } from "../../../../../backend/src/modules/ot/duty-entry/duty.service.js";
import { createRegisterService } from "../../../../../backend/src/modules/ot/register/register.service.js";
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

const projectionValue = <T>(value: T) => ({ state: "value" as const, value });
const projectionUnknown = { state: "unknown" as const, value: null };

function managedEntry(
  duty: number | null,
  progressive: number | null,
  lateMemoState: NonNullable<
    Entry["rows"][number]["lateMemoState"]
  > = "not-required",
): Entry {
  return {
    ...record,
    type: "TRAIN_DUTY",
    timings: {
      ...record.timings,
      recordedDepartureAt: "2026-12-31T08:00",
      actualDepartureAt: "2026-12-31T08:01",
      recordedArrivalAt: "2026-12-31T12:00",
      actualArrivalAt: "2026-12-31T12:15",
      arrivalDelayMinutes: 15,
    },
    overrides: {
      signOnAt: "2026-12-31T06:30",
      signOffAt: null,
    },
    calculation: {
      status: duty === null ? "incomplete" : "completed",
      issues: [],
      calculatedSignOnAt: "2026-12-31T07:00",
      calculatedSignOffAt: "2026-12-31T13:00",
      effectiveSignOnAt: "2026-12-31T06:30",
      effectiveSignOffAt: "2026-12-31T13:00",
      closingProgressiveMinutes: progressive,
    },
    rows: [
      {
        ...record.rows[0]!,
        lateMemo: lateMemoState !== "required",
        lateMemoState,
        calculatedDutyMinutes: 777,
        overrides: { dutyMinutes: 29, progressiveMinutes: 31 },
        calculation: {
          dutyState: duty === null ? "unknown" : "allocated",
          effectiveDutyMinutes: duty,
          calculatedProgressiveMinutes: 33,
          effectiveProgressiveMinutes: progressive,
          column8Marker: lateMemoState === "required" ? "Late Memo" : null,
          journeyProjection: {
            representation: "train-duty",
            trainNumber: projectionValue("00042"),
            fromStation: projectionValue(record.train.from),
            toStation: projectionValue(record.train.to),
            departure: projectionValue("2026-12-31T08:00"),
            arrival: projectionValue("2026-12-31T12:00"),
            signOn: projectionValue("2026-12-31T06:30"),
            signOff: projectionValue("2026-12-31T13:00"),
          },
        },
      },
    ],
  };
}

function registerMarkup(
  entries: unknown[],
  selection?: { entryId: number; rowId: number },
) {
  return renderToStaticMarkup(
    createElement(DutyTable, {
      entries: entries.map((entry) => dutyResponse.parse(entry)),
      selection,
      select() {},
    }),
  );
}

function dutyCells(markup: string) {
  return Array.from(
    markup.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g),
    (match) => match[1],
  );
}

describe("authoritative duty register display", () => {
  it.each([
    [0, "00:00"],
    [240, "04:00"],
    [376, "06:16"],
    [1440, "24:00"],
    [2040, "34:00"],
    [3812, "63:32"],
  ] as const)(
    "displays %i backend minutes as %s in both hours columns",
    (minutes, clock) => {
      const markup = registerMarkup([managedEntry(minutes, minutes)]);
      const cells = dutyCells(markup);
      expect(cells[8]).toMatch(new RegExp(`>${clock}<`));
      expect(cells[9]).toMatch(new RegExp(`>${clock}<`));
      expect(cells[8]).not.toContain(">12:57<");
    },
  );

  it("shows explicit zero duty and checkpoint overrides while retaining Column 8 running minutes", () => {
    const entry = managedEntry(0, 0, "required");
    const row = entry.rows[0]!;
    row.overrides = { dutyMinutes: 0, progressiveMinutes: 0 };
    row.runningMinutes = 241;
    const cells = dutyCells(registerMarkup([entry]));
    expect(cells[7]).toBe("04:01 · Late Memo");
    expect(cells[8]).toContain(">00:00<");
    expect(cells[9]).toContain(">00:00<");
  });

  it("keeps incomplete values blank and explicit false and zero rest values visible", () => {
    const entry = managedEntry(null, null, "unknown");
    entry.rows[0]!.rest = {
      outStationMinutes: 0,
      homeStationMinutes: null,
      periodicMinutes: 60,
      nightInBed: false,
      periodicNote: "Synthetic rest",
    };
    const cells = dutyCells(registerMarkup([entry]));
    expect(cells.slice(8, 13)).toEqual([
      "",
      "",
      "00:00",
      "",
      "01:00 · Night in Bed: No · Synthetic rest",
    ]);
    expect(cells[7]).toContain('aria-label="Late Memo status unknown"');
    expect(cells[7]).not.toContain(">Late Memo<");
  });

  it.each([
    [15, "12:00", "13:00", 360, "not-required", "06:00"],
    [16, "12:16", "13:16", 376, "required", "06:16"],
  ] as const)(
    "uses backend recorded and effective values at %i minutes",
    (delay, recorded, off, duty, memo, formatted) => {
      const entry = managedEntry(duty, duty, memo);
      entry.timings.arrivalDelayMinutes = delay;
      entry.timings.actualArrivalAt = `2026-12-31T12:${delay}`;
      entry.timings.recordedArrivalAt = `2026-12-31T${recorded}`;
      entry.calculation!.effectiveSignOffAt = `2026-12-31T${off}`;
      const projection = entry.rows[0]!.calculation!.journeyProjection!;
      projection.arrival = projectionValue(`2026-12-31T${recorded}`);
      projection.signOff = projectionValue(`2026-12-31T${off}`);
      const cells = dutyCells(registerMarkup([entry]));
      for (const [index, clock] of [
        "08:00",
        recorded,
        "06:30",
        off,
      ].entries()) {
        expect(cells[index + 3]).toContain(`>${clock}</time>`);
      }
      expect(cells[7]).toBe(delay === 16 ? "Late Memo" : "");
      expect(cells[8]).toContain(`>${formatted}<`);
    },
  );

  it("keeps unknown or unresolved managed events blank in both layouts", () => {
    const entry = managedEntry(null, null);
    entry.timings.recordedDepartureAt = null;
    entry.timings.recordedArrivalAt = "2027-01-01T00:16";
    entry.calculation!.effectiveSignOffAt = "2027-01-01T01:16";
    const projection = entry.rows[0]!.calculation!.journeyProjection!;
    projection.departure = projectionUnknown;
    projection.arrival = projectionUnknown;
    projection.signOff = projectionUnknown;
    entry.rows.push(record.rows[1]!);
    const cells = dutyCells(registerMarkup([entry]));
    expect([cells[3], cells[4], cells[6], cells[13 + 4]]).toEqual([
      "",
      "",
      "",
      "",
    ]);
    const paper = dutyCells(
      renderToStaticMarkup(createElement(DutyTable, { entries: [entry] })),
    );
    expect([paper[3], paper[4], paper[6]]).toEqual(["", "", ""]);
    expect(paper[9]).toBe("");
  });

  it("renders all nine approved rows with closing 63:32 and keeps the existing row actions and columns", () => {
    const entries = (
      [
        ["MAINTENANCE", 480, 480],
        ["TRAIN_DUTY", 240, 720],
        ["TRAIN_DUTY", 767, 1487],
        ["TR", 0, 1487],
        ["LAP", 0, 1487],
        ["TRAIN_DUTY", 180, 1667],
        ["TRAIN_DUTY", 450, 2117],
        ["IN_ROUTE", 1440, 3557],
        ["OTHER", 255, 3812],
      ] as const
    ).reduce<Entry[]>((all, [type, duty, progressive], index) => {
      const entry = managedEntry(duty, progressive);
      const id = index + 100;
      const dutyDate = `2026-12-0${index + 1}`;
      const row = {
        ...entry.rows[0]!,
        id,
        dutyEntryId: index === 6 ? 105 : id,
        dutyDate,
      };
      if (index === 6) {
        const overnight = all.at(-1)!;
        overnight.rows.push(row);
      } else {
        all.push({ ...entry, id, type, dutyDate, rows: [row] });
      }
      return all;
    }, []);
    const markup = registerMarkup(entries, { entryId: 105, rowId: 106 });
    expect(markup.match(/scope="col"/g)).toHaveLength(14);
    expect(markup.match(/scope="row"/g)).toHaveLength(9);
    expect(markup).not.toMatch(/colspan/i);
    for (const label of ["Maintenance Duty", "TR", "LAP", "In Route"])
      expect(markup).toContain(label);
    expect(markup).toContain(
      'aria-pressed="true" aria-label="Select 07/12/2026, entry 105, row 106"',
    );
    expect(
      visibleCells(renderToStaticMarkup(createElement(DutyTable, { entries }))),
    ).toEqual(visibleCells(markup));
    const cells = dutyCells(markup);
    expect(
      cells
        .filter((_, index) => index % 13 === 9)
        .map((cell) => cell?.match(/>(\d+:\d+)</)?.[1]),
    ).toEqual([
      "08:00",
      "12:00",
      "24:47",
      "24:47",
      "24:47",
      "27:47",
      "35:17",
      "59:17",
      "63:32",
    ]);
  });
});

function isolatedJourney(
  work: (
    service: ReturnType<typeof createDutyService>,
    registerId: number,
  ) => void,
) {
  const db = initializeDatabase(":memory:");
  try {
    const register = createRegisterService(db).create({
      periodFrom: "2026-12-01",
    });
    work(createDutyService(db), register.id);
  } finally {
    db.close();
  }
}

function trainJourney(arrival: string) {
  return {
    dutyType: "TRAIN_DUTY" as const,
    dutyDate: "2026-12-03",
    trainNumber: "00042",
    fromStationCode: "TEST-A",
    toStationCode: "TEST-B",
    scheduledDepartureAt: "2026-12-03T22:00",
    actualDepartureAt: "2026-12-03T22:00",
    scheduledArrivalAt: arrival,
    actualArrivalAt: arrival,
  };
}

function visibleCells(markup: string) {
  return dutyCells(markup).map((cell) =>
    cell
      ?.replace(/<style\b[^>]*>[\s\S]*?<\/style>/g, "")
      .replace(/<[^>]*>/g, ""),
  );
}

describe("dated backend journey projections", () => {
  it("places the overnight station and events only on the supplied rows", () => {
    isolatedJourney((service, id) => {
      const entry = service.create(id, trainJourney("2026-12-04T06:00"));
      const [first, last] = entry.rows;
      const markup = registerMarkup([entry], {
        entryId: entry.id,
        rowId: last!.id,
      });
      const cells = visibleCells(markup);
      expect(cells.slice(0, 10)).toEqual([
        "00042",
        "TEST-A",
        "—",
        "22:00",
        "—",
        "21:00",
        "—",
        "",
        "03:00",
        "03:00",
      ]);
      expect(cells.slice(13, 23)).toEqual([
        "00042",
        "—",
        "TEST-B",
        "—",
        "06:00",
        "—",
        "07:00",
        "",
        "07:00",
        "10:00",
      ]);
      expect(markup).toContain(
        `aria-pressed="false" aria-label="Select 03/12/2026, entry ${entry.id}, row ${first!.id}"`,
      );
      expect(markup).toContain(
        `aria-pressed="true" aria-label="Select 04/12/2026, entry ${entry.id}, row ${last!.id}"`,
      );
      expect(markup.match(/scope="col"/g)).toHaveLength(14);
      expect(markup.match(/scope="row"/g)).toHaveLength(2);
    });
  });

  it("uses the backend In Route representation and special-duty borders in a three-day journey", () => {
    isolatedJourney((service, id) => {
      const entry = service.create(id, trainJourney("2026-12-05T06:00"));
      const markup = registerMarkup([entry]);
      const cells = visibleCells(markup);
      expect(cells[13]).toBe("In Route00042");
      expect(cells.slice(14, 20)).toEqual(["—", "—", "—", "—", "—", "—"]);
      expect([
        cells[8],
        cells[9],
        cells[21],
        cells[22],
        cells[34],
        cells[35],
      ]).toEqual(["03:00", "03:00", "24:00", "27:00", "07:00", "34:00"]);
      expect(markup).toContain("::before");
      expect(markup).toContain("::after");
      expect(markup).not.toMatch(/colspan/i);
      expect(cells).toHaveLength(39);
    });
  });

  it("renders midnight sign-off on an event-only date without fabricating a duty contribution", () => {
    isolatedJourney((service, id) => {
      const entry = service.create(id, trainJourney("2026-12-03T23:00"));
      const cells = visibleCells(registerMarkup([entry]));
      expect(cells[6]).toBe("—");
      expect(cells[19]).toBe("00:00");
      expect(cells[21]).toBe("");
      expect(cells[22]).toBe("03:00");
    });
  });

  it("renders an exact zero-duration journey as 00:00", () => {
    isolatedJourney((service, id) => {
      const entry = service.create(id, {
        ...trainJourney("2026-12-03T22:00"),
        manualSignOnAt: "2026-12-03T22:00",
        manualSignOffAt: "2026-12-03T22:00",
      });
      const cells = visibleCells(registerMarkup([entry]));
      expect(cells.slice(3, 10)).toEqual([
        "22:00",
        "22:00",
        "22:00",
        "22:00",
        "",
        "00:00",
        "00:00",
      ]);
    });
  });

  it("keeps cross-date overrides, arrival Late Memo and manual rest attached to backend row IDs", () => {
    isolatedJourney((service, id) => {
      const entry = service.create(id, {
        ...trainJourney("2026-12-04T06:00"),
        actualArrivalAt: "2026-12-04T06:16",
        manualSignOnAt: "2026-12-02T23:30",
      });
      const arrival = entry.rows.at(-1)!;
      const updated = service.update(entry.id, {
        rows: {
          update: [
            {
              id: arrival.id,
              outStationRestMinutes: 0,
              nightInBed: false,
              periodicRestNote: "Synthetic rest",
              progressiveOverrideMinutes: 0,
            },
          ],
        },
      });
      expect(updated.rows.map((row) => row.id)).toEqual(
        entry.rows.map((row) => row.id),
      );
      const cells = visibleCells(registerMarkup([updated]));
      expect([cells[5], cells[18], cells[31]]).toEqual(["23:30", "—", "—"]);
      expect([cells[7], cells[20], cells[33]]).toEqual(["", "", "Late Memo"]);
      expect(cells.slice(35, 39)).toEqual([
        "00:00",
        "00:00",
        "",
        "Night in Bed: No · Synthetic rest",
      ]);
    });
  });
});

it("leaves unresolved projected arrival blank even when an actual arrival is available", () => {
  const entry = managedEntry(null, null, "unknown");
  entry.timings.actualArrivalAt = "2027-01-01T00:10";
  const projection = entry.rows[0]!.calculation!.journeyProjection!;
  projection.arrival = { state: "unresolved", value: null };
  projection.toStation = { state: "not-applicable", value: null };
  const cells = visibleCells(registerMarkup([entry]));
  expect([cells[2], cells[4]]).toEqual(["—", ""]);
});

it("keeps both table layouts in physical order with the same timing, memo and rest values", () => {
  isolatedJourney((service, id) => {
    const multi = service.create(id, {
      ...trainJourney("2026-12-05T06:00"),
      actualArrivalAt: "2026-12-05T06:16",
      manualSignOnAt: "2026-12-02T23:30",
    });
    const arrival = multi.rows.at(-1)!;
    service.update(multi.id, {
      rows: {
        update: [
          {
            id: arrival.id,
            manualDutyMinutes: 0,
            progressiveOverrideMinutes: 0,
            nightInBed: false,
          },
        ],
      },
    });
    service.create(id, {
      dutyType: "TRAIN_DUTY",
      dutyDate: "2026-12-06",
      trainNumber: "00099",
      actualDepartureAt: "2026-12-06T22:00",
      actualArrivalAt: "2026-12-06T23:00",
    });
    const entries = service
      .list(id, {})
      .items.map((entry) => dutyResponse.parse(entry));
    const interactive = registerMarkup(entries);
    const paper = renderToStaticMarkup(createElement(DutyTable, { entries }));
    expect(visibleCells(paper)).toEqual(visibleCells(interactive));
    for (const markup of [interactive, paper]) {
      expect(markup.match(/scope="col"/g)).toHaveLength(14);
      expect(markup).not.toMatch(/colspan/i);
      expect(markup).toContain("Late Memo status unknown");
      expect(markup).toContain("Night in Bed: No");
      expect(markup).toContain("In Route");
      expect(markup).toContain(">00:00</time>");
      expect(markup).toContain(">00:00</span>");
      expect(markup).toContain("::before");
      expect(markup).toContain("::after");
    }
  });
});
