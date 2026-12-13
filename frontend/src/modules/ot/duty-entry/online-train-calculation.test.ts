import { withProvisionalJourneys } from "./web-provisional-journey.js";
import { continuousDutyCandidate } from "../../../../../backend/src/modules/ot/calculation/calculate-register.js";
import { createDutyRepository } from "../../../../../backend/src/modules/ot/duty-entry/duty.repository.js";
import { RegisterPaperPreview } from "../print-preview/register-paper-preview.js";
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { initializeDatabase } from "../../../../../backend/src/database/connection.js";
import { createDutyService } from "../../../../../backend/src/modules/ot/duty-entry/duty.service.js";
import { createRegisterService } from "../../../../../backend/src/modules/ot/register/register.service.js";
import { railCoreProvider } from "../../../../../backend/src/modules/train/online-lookup/railcore-adapter.js";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCredentialSession } from "../../../../../backend/src/electron/ipc/train/online-lookup.credential.js";
import { createOnlineLookupIpc } from "../../../../../backend/src/electron/ipc/train/online-lookup.ipc.js";
import { mockableRailTransport } from "../../../../../backend/src/modules/train/online-lookup/https-transport.js";
import { createLookupService } from "../../../../../backend/src/modules/train/online-lookup/lookup-service.js";
import { normalizeRailCore } from "../../../../../backend/src/modules/train/online-lookup/railcore-response.js";
import { dutyResponse } from "../../../../../shared/validations/ot/duty-entry.js";
import {
  applyDailyTrainDetails,
  dailyDefaults,
  dailyDraft,
} from "./daily-duty-data.js";
import { dutyPayload, makeDraft, type Entry } from "./duty-form-data.js";
import { trainSuggestions } from "./online-train-lookup.js";
import { DutyTable, rowValues } from "./duty-table.js";
import { PrintDutyTable } from "../print-preview/print-duty-table.js";
import { paginateDuties } from "../print-preview/print-pagination.js";

const date = "2026-12-03",
  next = "2026-12-04";
const request = {
  trainNumber: "12715",
  requestId: "mock-train-06",
  originServiceDate: date,
};
const origin = {
  stop_type: "ORIGIN",
  station_code: "NED",
  station_name: "Synthetic origin",
  scheduled_departure: date + "T09:30:00+05:30",
  actual_departure: date + "T09:37:51+05:30",
  timing_basis: "reported",
  has_departed: true,
};
const destination = {
  stop_type: "DESTINATION",
  station_code: "ASR",
  station_name: "Synthetic destination",
  scheduled_arrival: next + "T21:45:00+05:30",
  actual_arrival: next + "T21:45:56+05:30",
  timing_basis: "reported",
  has_arrived: true,
};
const payload = {
  train_number: "12715",
  train_name: "Synthetic Express",
  journey_date: date,
  source_station_code: "NED",
  destination_station_code: "ASR",
  status: "COMPLETED",
  stations: [origin, destination],
};
async function lookupThroughIpc() {
  const directory = await mkdtemp(join(tmpdir(), "otta-composed-train-"));
  const path = join(directory, "mock.key");
  const syntheticKey = "synthetic_composed_train_key";
  const session = createCredentialSession(async () => path);
  try {
    await writeFile(path, syntheticKey, { mode: 0o600 });
    const ipc = createOnlineLookupIpc(session, (input, signal, key) => {
      expect(key).toBe(syntheticKey);
      return createLookupService(
        railCoreProvider(
          mockableRailTransport(
            async () =>
              Response.json({
                success: true,
                data: { ...payload, providerOnly: "discarded" },
              }),
            key,
          ),
        ),
      )(input, signal);
    });
    expect(await ipc(true, 1, "select-credential", [])).toEqual({
      configured: true,
    });
    const result = await ipc(true, 1, "lookup", [request]);
    if (!("kind" in result) || result.kind !== "found")
      throw Error("Expected composed IPC train result");
    expect(result).not.toHaveProperty("providerOnly");
    expect(result).not.toHaveProperty("stations");
    return result;
  } finally {
    session.clear();
    await rm(directory, { recursive: true, force: true });
  }
}
function normalize(
  change = {},
  endpoints: unknown[] = [origin, destination],
  query = request,
) {
  const result = normalizeRailCore(
    { ...payload, ...change, stations: endpoints },
    query,
    "live",
    "2026-12-05T00:00:00Z",
  );
  if (result.kind !== "found") throw Error("Mock lookup did not normalize");
  return result;
}
function isolated(
  run: (db: ReturnType<typeof initializeDatabase>, id: number) => void,
) {
  const db = initializeDatabase(":memory:");
  try {
    run(db, createRegisterService(db).create({ periodFrom: "2026-12-01" }).id);
  } finally {
    db.close();
  }
}
function save(
  db: ReturnType<typeof initializeDatabase>,
  id: number,
  draft: ReturnType<typeof makeDraft>,
  previous?: Entry,
) {
  const d = createDutyService(db);
  const dto = dutyPayload(draft, previous);
  if (!dto.parsed.success) throw dto.parsed.error;
  return dutyResponse.parse(
    dto.kind === "create"
      ? d.create(id, dto.parsed.data)
      : d.update(previous!.id, dto.parsed.data),
  );
}
const entered = {
  trainNumber: "12715",
  fromStationCode: "NED",
  toStationCode: "ASR",
  scheduledDepartureAt: date + "T09:30",
  actualDepartureAt: date + "T09:37",
  scheduledArrivalAt: next + "T21:45",
  actualArrivalAt: next + "T21:45",
};
const expected = (entry: Entry) => {
  expect(entry.timings).toMatchObject({
    ...Object.fromEntries(
      Object.entries(entered).filter(([key]) => key.endsWith("At")),
    ),
    recordedArrivalAt: next + "T21:45",
    calculatedSignOnAt: date + "T08:30",
    calculatedSignOffAt: next + "T22:45",
  });
  expect(entry.rows.map((r) => [r.dutyDate, r.calculatedDutyMinutes])).toEqual([
    [date, 930],
    [next, 1365],
  ]);
  expect(entry.calculation?.closingProgressiveMinutes).toBe(2295);
  expect(entry.rows.some((r) => r.lateMemoState === "required")).toBe(false);
};
it.each([
  ["Daily", false],
  ["Daily", true],
  ["Advanced", false],
  ["Advanced", true],
] as const)(
  "normalizes and saves mock train 12715 using %s form (edit %s)",
  async (mode, edit) => {
    const result = await lookupThroughIpc();
    isolated((db, id) => {
      const previous = edit
        ? save(db, id, {
            ...makeDraft(date),
            ...entered,
            actualArrivalAt: next + "T22:10",
          })
        : undefined;
      const suggestions = trainSuggestions(result);
      const draft =
        mode === "Daily"
          ? dailyDraft(
              applyDailyTrainDetails(
                { ...dailyDefaults(date, previous), number: "12715" },
                suggestions,
              ),
              previous,
            )
          : {
              ...makeDraft(date, previous),
              trainNumber: "12715",
              ...suggestions,
            };
      const saved = save(db, id, draft, previous);
      expected(saved);
      expect(saved.train).toMatchObject({
        number: "12715",
        from: { code: "NED" },
        to: { code: "ASR" },
      });
      for (const paper of [false, true]) {
        const stationCells = saved.rows.map((row, index) =>
          rowValues(saved, row, index, paper).slice(1, 3),
        );
        expect(stationCells.flat()).toContain("NED");
        expect(stationCells.flat()).toContain("ASR");
        expect(stationCells.flat()).not.toContain("NED · Synthetic origin");
        expect(stationCells.flat()).not.toContain(
          "ASR · Synthetic destination",
        );
      }
      if (previous)
        expect(saved.rows.map((r) => r.id)).toEqual(
          previous.rows.map((r) => r.id),
        );
    });
    isolated((db, id) =>
      expected(save(db, id, { ...makeDraft(date), ...entered })),
    );
  },
);

it.each([
  ["21:45:00", "21:59:59", 14, false],
  ["21:45:00", "22:00:00", 15, false],
  ["21:45:00", "22:00:01", 15, true],
  ["21:45:00", "22:00:59", 15, true],
  ["21:45:00", "22:01:00", 16, false],
  ["21:45:30", "22:01:29", 16, false],
  ["21:45:30", "22:00:31", 15, true],
] as const)(
  "reviews %s / %s then persists the approved whole-minute decision",
  (scheduled, actual, delay, review) => {
    const result = normalize({}, [
      origin,
      {
        ...destination,
        scheduled_arrival: next + "T" + scheduled + "+05:30",
        actual_arrival: next + "T" + actual + "+05:30",
      },
    ]);
    expect(result.arrivalBoundaryReviewRequired).toBe(review);
    const patch = trainSuggestions(result);
    if (review) {
      expect(patch).not.toHaveProperty("actualArrivalAt");
      expect(patch).not.toHaveProperty("scheduledArrivalAt");
    }
    isolated((db, id) => {
      const saved = save(db, id, {
        ...makeDraft(date),
        trainNumber: "12715",
        ...patch,
        ...(review && {
          scheduledArrivalAt: result.scheduledArrival!.at,
          actualArrivalAt: result.actualArrival!.at,
        }),
      });
      expect(saved.timings.arrivalDelayMinutes).toBe(delay);
      expect(saved.rows.at(-1)?.lateMemoState).toBe(
        delay > 15 ? "required" : "not-required",
      );
    });
  },
);

it("keeps partial values unknown until manual completion, then honors and clears overrides", () => {
  isolated((db, id) => {
    const result = normalize({}, [
      origin,
      {
        ...destination,
        scheduled_arrival: undefined,
        actual_arrival: undefined,
        timing_basis: "estimated",
        has_arrived: false,
      },
    ]);
    const patch = trainSuggestions(result);
    const partial = save(db, id, {
      ...makeDraft(date),
      trainNumber: "12715",
      ...patch,
    });
    expect(partial.timings.actualArrivalAt).toBeNull();
    expect(partial.calculation?.closingProgressiveMinutes).toBeNull();
    expect(
      partial.rows.every((row) => row.calculatedDutyMinutes === null),
    ).toBe(true);
    const corrected = save(
      db,
      id,
      {
        ...makeDraft(date, partial),
        ...entered,
        fromStationCode: "TEST",
        manualSignOnAt: date + "T09:00",
        manualSignOffAt: next + "T23:00",
      },
      partial,
    );
    expect(corrected.train.from.code).toBe("TEST");
    const d = createDutyService(db),
      row = corrected.rows[0]!;
    const zero = d.update(corrected.id, {
      rows: { update: [{ id: row.id, manualDutyMinutes: 0 }] },
    });
    expect(zero.rows[0]?.calculation?.effectiveDutyMinutes).toBe(0);
    const cleared = d.update(corrected.id, {
      manualSignOnAt: null,
      manualSignOffAt: null,
      rows: { update: [{ id: row.id, manualDutyMinutes: null }] },
    });
    expected(dutyResponse.parse(cleared));
  });
});

it.each([
  ["23:55:00+05:30", "00:10:00+05:30", date, next, 55],
  ["00:05:00+05:30", "23:59:00+05:30", next, date, 65],
  ["18:29:59Z", "18:30:01Z", date, date, 59],
] as const)(
  "prints the recorded timestamp with its date on the actual event row (%s)",
  (sched, actual, sd, ad, min) => {
    isolated((db, id) => {
      const dep = {
        ...origin,
        scheduled_departure: date + "T22:00:00+05:30",
        actual_departure: date + "T22:00:00+05:30",
      };
      const query = { ...request, trainNumber: "00123" };
      const result = normalize(
        { train_number: "00123" },
        [
          dep,
          {
            ...destination,
            scheduled_arrival: sd + "T" + sched,
            actual_arrival: ad + "T" + actual,
          },
        ],
        query,
      );
      expect(result.arrivalDateReviewRequired).toBe(true);
      const entry = save(db, id, {
        ...makeDraft(date),
        trainNumber: "00123",
        ...trainSuggestions(result),
      });
      const recordDate = result.scheduledArrival!.at.slice(0, 10);
      const eventDate = result.actualArrival!.at.slice(0, 10);
      const index = entry.rows.findIndex((r) => r.dutyDate === eventDate);
      expect(entry.rows.map((r) => r.calculatedDutyMinutes)).toEqual([
        180,
        min,
      ]);
      expect(entry.train.number).toBe("00123");
      const values = rowValues(entry, entry.rows[index]!, index, true);
      const markup = renderToStaticMarkup(
        createElement(Fragment, null, values[4]),
      );
      expect(markup).toContain(
        'dateTime="' + result.scheduledArrival!.at + '"',
      );
      expect(markup).toContain(recordDate.split("-").reverse().join("/"));
      const earlier = Array.from({ length: 12 }, (_, n) => ({
        ...entry,
        id: 100 + n,
        rows: [
          { ...entry.rows[0]!, id: 100 + n, dutyDate: "2026-12-01", order: n },
        ],
      }));
      const pages = paginateDuties([...earlier, entry]);
      expect(pages[1]?.[0]).toEqual({ kind: "continuation", minutes: 180 });
      const table = renderToStaticMarkup(
        createElement(PrintDutyTable, {
          rows: paginateDuties([entry])[0]!,
          onValidation: () => {},
        }),
      );
      expect(table).toContain('dateTime="' + result.scheduledArrival!.at + '"');
      expect(table).toContain(recordDate.split("-").reverse().join("/"));
      expect(table).not.toContain("Late Memo");
    });
  },
);

it("uses reference timetable fallback for display and calculates only after manual completion", async () => {
  const endpoints = [
    { ...destination, scheduled_arrival: undefined, actual_arrival: undefined },
    origin,
  ];
  const provider = railCoreProvider(
    mockableRailTransport(
      async (url) =>
        Response.json({
          success: true,
          data: String(url).includes("/live?")
            ? { ...payload, stations: endpoints }
            : {
                ...payload,
                stops: [
                  { ...origin, day: 1, departure_time: "09:30" },
                  { ...destination, day: 2, arrival_time: "21:45" },
                ],
              },
        }),
      "synthetic_fallback_key",
    ),
  );
  const result = await provider.lookup(request, new AbortController().signal);
  if (result.kind !== "found") throw Error("Expected reference fallback");
  expect(result.scheduledArrival?.basis).toBe("reference-timetable");
  expect(result.actualArrival).toBeNull();
  isolated((db, id) => {
    const partial = save(db, id, {
      ...makeDraft(date),
      trainNumber: "12715",
      ...trainSuggestions(result),
    });
    expect(partial.calculation?.closingProgressiveMinutes).toBeNull();
    const completed = save(
      db,
      id,
      { ...makeDraft(date, partial), actualArrivalAt: next + "T21:45" },
      partial,
    );
    expected(completed);
  });
});

it("uses the same continuous-duty totals in the register and the printable table", () => {
  isolated((db, id) => {
    const service = createDutyService(db);
    const group = "a9e1cf94-aaae-4dad-b188-2cf002fb47c1";
    const first = service.create(id, {
      dutyType: "TRAIN_DUTY",
      dutyDate: date,
      trainNumber: "11430",
      continuousDutyId: group,
      scheduledDepartureAt: date + "T15:07",
      actualDepartureAt: date + "T15:07",
      actualArrivalAt: date + "T18:00",
    });
    const final = service.create(id, {
      dutyType: "TRAIN_DUTY",
      dutyDate: next,
      trainNumber: "17629",
      continuousDutyId: group,
      continuousComplete: true,
      scheduledDepartureAt: next + "T06:00",
      actualDepartureAt: next + "T06:00",
      actualArrivalAt: next + "T10:20",
    });
    const entries = [service.get(first.id), final].map((entry) =>
      dutyResponse.parse(entry),
    );
    expect(entries.map((entry) => entry.rows.length)).toEqual([1, 1]);
    for (const paper of [false, true]) {
      const clocks = entries.map((entry) =>
        renderToStaticMarkup(
          createElement(
            Fragment,
            null,
            ...rowValues(entry, entry.rows[0]!, 0, paper),
          ),
        ),
      );
      expect(clocks[0]).toContain("09:53");
      expect(clocks[0]).toContain("14:07");
      expect(clocks[0]).not.toContain("19:00");
      expect(clocks[1]).toContain("11:20");
      expect(clocks[1]).toContain("21:13");
      expect(clocks[1]).not.toContain("05:00");
    }
    const print = renderToStaticMarkup(
      createElement(PrintDutyTable, {
        rows: paginateDuties(entries)[0]!,
        onValidation: () => {},
      }),
    );
    expect(print).toContain("09:53");
    expect(print).toContain("11:20");
    expect(print).toContain("21:13");
  });
});

it("repairs the confirmed saved duty and renders the same totals and arrival row in the register and preview", () => {
  const db = initializeDatabase(":memory:");
  try {
    const register = createRegisterService(db).create({
      periodFrom: "2026-12-01",
    });
    const repo = createDutyRepository(db);
    const service = createDutyService(db);
    const journeys = [
      {
        trainNumber: "17630",
        dutyDate: "2026-12-01",
        scheduledDepartureAt: "2026-12-01T15:50",
        actualDepartureAt: "2026-12-01T15:50",
        actualArrivalAt: "2026-12-02T04:35",
      },
      {
        trainNumber: "11429",
        dutyDate: "2026-12-02",
        scheduledDepartureAt: "2026-12-02T06:46",
        actualDepartureAt: "2026-12-02T06:46",
        fromStationCode: "HDP",
      },
      {
        trainNumber: "11430",
        dutyDate: "2026-12-02",
        scheduledDepartureAt: "2026-12-02T15:07",
        actualDepartureAt: "2026-12-02T15:07",
        actualArrivalAt: "2026-12-02T18:25",
      },
      {
        trainNumber: "17629",
        dutyDate: "2026-12-02",
        scheduledDepartureAt: "2026-12-02T22:19",
        actualDepartureAt: "2026-12-02T22:19",
      },
    ];
    const ids = journeys.map((header) => {
      const id = repo.insert(register.id, {
        ...header,
        dutyType: "TRAIN_DUTY",
      });
      repo.insertRow(register.id, id, { dutyDate: header.dutyDate }, false);
      return id;
    });
    const original = ids.map((id) => repo.rows(id)[0]!.id);
    const correction = {
      signOnAt: "2026-12-01T14:50",
      signOffAt: "2026-12-03T11:20",
      journeys: journeys.map(({ trainNumber, dutyDate }, index) => ({
        trainNumber,
        date: dutyDate,
        ...(index === 1 && {
          fill: {
            toStationCode: "HGL",
            scheduledArrivalAt: "2026-12-02T13:00",
          },
        }),
        ...(index === 3 && {
          fill: {
            scheduledDepartureAt: "2026-12-02T22:19",
            actualDepartureAt: "2026-12-02T22:19",
            actualArrivalAt: "2026-12-03T09:53",
            scheduledArrivalAt: "2026-12-03T10:20",
          },
        }),
      })),
    };
    const conflict = {
      ...correction,
      journeys: correction.journeys.map((item, index) =>
        index === 3
          ? {
              ...item,
              fill: { ...item.fill, actualDepartureAt: "2026-12-02T22:20" },
            }
          : item,
      ),
    };
    expect(() => service.applyConfirmedCorrection(conflict)).toThrow();
    expect(service.get(ids[1]!).train.to.code).toBeNull();
    service.applyConfirmedCorrection(correction);
    const entries = service
      .list(register.id, {})
      .items.map((entry) => dutyResponse.parse(entry));
    expect(ids.map((id) => repo.rows(id)[0]!.id)).toEqual(original);
    expect(entries[1]!.timings.actualArrivalAt).toBeNull();
    expect(entries[3]!.timings.recordedArrivalAt).toBe("2026-12-03T10:20");
    expect(entries[3]!.rows.map((row) => row.dutyDate)).toEqual([
      "2026-12-02",
      "2026-12-03",
    ]);
    const daily = entries
      .flatMap((entry) => entry.rows)
      .filter((row) => row.calculation?.effectiveDutyMinutes != null);
    expect(
      daily.map((row) => [
        row.dutyDate,
        row.calculation?.effectiveDutyMinutes,
        row.calculation?.effectiveProgressiveMinutes,
      ]),
    ).toEqual([
      ["2026-12-01", 550, 550],
      ["2026-12-02", 1440, 1990],
      ["2026-12-03", 680, 2670],
    ]);
    for (const html of [
      renderToStaticMarkup(
        createElement(DutyTable, { entries, select: () => {} }),
      ),
      renderToStaticMarkup(
        createElement(RegisterPaperPreview, {
          record: register,
          entries,
          zoom: 100,
        }),
      ),
    ]) {
      for (const value of [
        "HGL",
        "10:20",
        "09:10",
        "24:00",
        "11:20",
        "33:10",
        "44:30",
      ])
        expect(html).toContain(value);
      for (const value of ["05:35", "05:46", "14:07", "13:00"])
        expect(html).not.toContain(value);
    }
  } finally {
    db.close();
  }
});

it("saves an unsaved fourth journey and recalculates the three preceding independent entries", () => {
  const db = initializeDatabase(":memory:");
  try {
    const register = createRegisterService(db).create({
      periodFrom: "2026-12-01",
    });
    const service = createDutyService(db);
    const firstDay = "2026-12-01";
    const secondDay = "2026-12-02";
    const thirdDay = "2026-12-03";
    const first = service.create(register.id, {
      dutyType: "TRAIN_DUTY",
      dutyDate: firstDay,
      trainNumber: "17630",
      scheduledDepartureAt: firstDay + "T15:50",
      actualDepartureAt: firstDay + "T15:50",
      actualArrivalAt: secondDay + "T04:35",
    });
    const second = service.create(register.id, {
      dutyType: "TRAIN_DUTY",
      dutyDate: secondDay,
      trainNumber: "11429",
      scheduledDepartureAt: secondDay + "T06:46",
      actualDepartureAt: secondDay + "T06:46",
      scheduledArrivalAt: secondDay + "T13:00",
      fromStationCode: "HDP",
      toStationCode: "HGL",
    });
    const third = service.create(register.id, {
      dutyType: "TRAIN_DUTY",
      dutyDate: secondDay,
      trainNumber: "11430",
      scheduledDepartureAt: secondDay + "T15:07",
      actualDepartureAt: secondDay + "T15:07",
      actualArrivalAt: secondDay + "T21:10",
    });
    const unsaved = {
      dutyType: "TRAIN_DUTY" as const,
      dutyDate: secondDay,
      trainNumber: "17629",
      scheduledDepartureAt: secondDay + "T22:19",
      actualDepartureAt: secondDay + "T22:19",
      scheduledArrivalAt: thirdDay + "T10:20",
      actualArrivalAt: thirdDay + "T09:53",
    };
    expect(() => service.create(register.id, unsaved)).toThrow();
    expect(service.list(register.id, {}).items).toHaveLength(3);
    expect(() =>
      service.create(register.id, {
        ...unsaved,
        continuousDutyId: "previous",
        continuousComplete: null,
        confirmContinuousEntryIds: [third.id],
      }),
    ).toThrow();
    expect(
      service
        .list(register.id, {})
        .items.map((entry) => entry.continuousDutyId),
    ).toEqual([undefined, undefined, undefined]);
    const last = service.create(register.id, {
      ...unsaved,
      continuousDutyId: "previous",
      continuousComplete: null,
      confirmContinuousEntryIds: [first.id, second.id, third.id],
    });
    const entries = createDutyService(db)
      .list(register.id, {})
      .items.map((entry) => dutyResponse.parse(entry));
    expect(entries.map((entry) => entry.id)).toEqual([
      first.id,
      second.id,
      third.id,
      last.id,
    ]);
    expect(new Set(entries.map((entry) => entry.continuousDutyId)).size).toBe(
      1,
    );
    expect(
      entries.map((entry) => [
        entry.calculation?.effectiveSignOnAt,
        entry.calculation?.effectiveSignOffAt,
      ]),
    ).toEqual([
      [firstDay + "T14:50", null],
      [null, null],
      [null, null],
      [null, thirdDay + "T11:20"],
    ]);
    expect(entries[1]?.timings.actualArrivalAt).toBeNull();
    expect(entries[3]?.rows.map((row) => row.dutyDate)).toEqual([
      secondDay,
      thirdDay,
    ]);
    expect(
      entries
        .flatMap((entry) => entry.rows)
        .filter((row) => row.calculation?.effectiveDutyMinutes != null)
        .map((row) => [
          row.dutyDate,
          row.calculation?.effectiveDutyMinutes,
          row.calculation?.effectiveProgressiveMinutes,
        ]),
    ).toEqual([
      [firstDay, 550, 550],
      [secondDay, 1440, 1990],
      [thirdDay, 680, 2670],
    ]);
    for (const html of [
      renderToStaticMarkup(
        createElement(DutyTable, { entries, select: () => {} }),
      ),
      renderToStaticMarkup(
        createElement(RegisterPaperPreview, {
          record: register,
          entries,
          zoom: 100,
        }),
      ),
    ]) {
      for (const value of ["09:10", "24:00", "33:10", "11:20", "44:30"])
        expect(html).toContain(value);
      for (const value of ["05:35", "05:46", "14:07", "22:10"])
        expect(html).not.toContain(value);
    }
  } finally {
    db.close();
  }
});

it("saves a new overnight train as a continuation of saved Maintenance Duty", () => {
  const db = initializeDatabase(":memory:");
  try {
    const register = createRegisterService(db).create({
      periodFrom: "2026-11-28",
    });
    const service = createDutyService(db);
    const maintenance = service.create(register.id, {
      dutyType: "MAINTENANCE",
      dutyDate: "2026-11-29",
      manualSignOnAt: "2026-11-29T10:00",
      manualSignOffAt: "2026-11-29T18:00",
    });
    const train = {
      dutyType: "TRAIN_DUTY" as const,
      dutyDate: "2026-11-29",
      trainNumber: "17614",
      scheduledDepartureAt: "2026-11-29T18:20",
      actualDepartureAt: "2026-11-29T18:26",
      scheduledArrivalAt: "2026-11-30T08:35",
      actualArrivalAt: "2026-11-30T08:54",
    };
    expect(() => service.create(register.id, train)).toThrowError(
      expect.objectContaining({
        issues: expect.arrayContaining([
          expect.objectContaining({
            detail: expect.objectContaining({
              code: "OVERLAPPING_DUTY_INTERVAL",
            }),
          }),
        ]),
      }),
    );
    expect(service.list(register.id, {}).items).toHaveLength(1);
    expect(
      continuousDutyCandidate(
        service.list(register.id, {}).items,
        train.actualDepartureAt,
        null,
      )?.kind,
    ).toBe("confirm");
    const confirmation = {
      continuousDutyId: "previous" as const,
      continuousComplete: null,
      confirmContinuousEntryIds: [maintenance.id],
    };
    // A physical overlap or a manually confirmed train boundary prevents linking.
    for (const change of [
      { actualDepartureAt: "2026-11-29T17:59" },
      { manualSignOnAt: "2026-11-29T17:26" },
    ]) {
      expect(() =>
        service.create(register.id, { ...train, ...change, ...confirmation }),
      ).toThrow();
      expect(service.list(register.id, {}).items).toEqual([maintenance]);
    }
    const saved = service.create(register.id, {
      ...train,
      continuousDutyId: "previous",
      continuousComplete: null,
      confirmContinuousEntryIds: [maintenance.id],
    });
    expect(saved.calculation?.effectiveSignOnAt).toBeNull();
    expect(saved.calculation?.effectiveSignOffAt).toBe("2026-11-30T09:54");
    expect(saved.rows.map((row) => row.dutyDate)).toEqual([
      "2026-11-29",
      "2026-11-30",
    ]);
    const entries = createDutyService(db)
      .list(register.id, {})
      .items.map((entry) => dutyResponse.parse(entry));
    const [reopenedMaintenance, reopenedTrain] = entries;
    expect(reopenedMaintenance?.id).toBe(maintenance.id);
    expect(reopenedMaintenance?.overrides).toEqual(maintenance.overrides);
    expect(reopenedMaintenance?.rows[0]?.calculation).toMatchObject({
      effectiveDutyMinutes: 480,
      effectiveProgressiveMinutes: 480,
    });
    expect(reopenedTrain?.id).toBe(saved.id);
    expect(
      reopenedTrain?.rows.map((row) => [
        row.calculation?.effectiveDutyMinutes,
        row.calculation?.effectiveProgressiveMinutes,
      ]),
    ).toEqual([
      [360, 840],
      [594, 1434],
    ]);
    const html = renderToStaticMarkup(
      createElement(
        Fragment,
        null,
        ...paginateDuties(entries).map((page, index) =>
          createElement(PrintDutyTable, {
            key: index,
            rows: page,
            onValidation: () => {},
          }),
        ),
      ),
    );
    for (const text of [
      "08:00",
      "06:00",
      "14:00",
      "09:54",
      "23:54",
      "Late Memo",
      "08:54",
      "18:20",
    ])
      expect(html).toContain(text);
  } finally {
    db.close();
  }
});

it("adds independent Maintenance and train durations to the progressive total", () => {
  isolated((db, id) => {
    const service = createDutyService(db);
    const day = "2026-12-03";
    const nextDay = "2026-12-04";
    const maintenance = service.create(id, {
      dutyType: "MAINTENANCE",
      dutyDate: day,
      manualSignOnAt: day + "T10:00",
      manualSignOffAt: day + "T18:00",
    });
    const train = service.create(id, {
      dutyType: "TRAIN_DUTY",
      dutyDate: day,
      trainNumber: "17614",
      scheduledDepartureAt: day + "T19:30",
      actualDepartureAt: day + "T19:30",
      scheduledArrivalAt: nextDay + "T08:00",
      actualArrivalAt: nextDay + "T08:00",
    });
    expect(maintenance.rows[0]?.calculation?.effectiveDutyMinutes).toBe(480);
    expect(train.calculation?.effectiveSignOnAt).toBe(day + "T18:30");
    expect(train.timings.recordedDepartureAt).toBe(day + "T19:30");
    expect(
      train.rows.map((row) => row.calculation?.effectiveDutyMinutes),
    ).toEqual([330, 540]);
    expect(train.calculation?.closingProgressiveMinutes).toBe(1350);
  });
});

it.each([null, date + "T18:45"])(
  "projects a next-day destination while preserving the saved departure %s",
  (savedDeparture) => {
    isolated((db, id) => {
      const service = createDutyService(db);
      const created = service.create(id, {
        dutyType: "TRAIN_DUTY",
        dutyDate: date,
        trainNumber: "17612",
        fromStationCode: "CSMT",
        toStationCode: "NED",
        scheduledDepartureAt: date + "T18:45",
        actualDepartureAt: savedDeparture,
        scheduledArrivalAt: next + "T07:20",
        rows: [{ dutyDate: date }],
      });
      const period = { from: date, to: next };
      const reopen = () => dutyResponse.parse(service.get(created.id));
      const draft = withProvisionalJourneys([reopen()], period);
      expect(draft.provisional).toBe(true);
      expect(
        draft.entries[0]?.rows[0]?.calculation?.journeyProjection,
      ).toMatchObject({
        fromStation: { value: { code: "CSMT" } },
        toStation: { value: null },
        departure: { value: savedDeparture },
        signOn: { value: date + "T17:45" },
      });
      expect(reopen().timings.actualDepartureAt).toBe(savedDeparture);
      expect(draft.entries[0]?.rows[1]).toMatchObject({
        dutyDate: next,
        calculation: {
          effectiveDutyMinutes: null,
          effectiveProgressiveMinutes: null,
          column8Marker: null,
          journeyProjection: {
            toStation: { value: { code: "NED" } },
            arrival: { value: null },
            signOff: { value: null },
          },
        },
      });
      expect(reopen().rows).toHaveLength(1);
      const later = service.create(id, {
        dutyType: "TRAIN_DUTY",
        dutyDate: "2026-12-07",
        trainNumber: "17612",
        scheduledDepartureAt: "2026-12-07T18:45",
        actualDepartureAt: "2026-12-07T18:45",
        scheduledArrivalAt: "2026-12-08T07:20",
        actualArrivalAt: "2026-12-08T07:36",
        rows: [{ dutyDate: "2026-12-07" }],
      });
      expect(service.get(later.id).rows.map((row) => row.dutyDate)).toEqual([
        "2026-12-07",
        "2026-12-08",
      ]);
      service.update(created.id, {
        actualDepartureAt: date + "T18:55",
        actualArrivalAt: next + "T07:36",
      });
      const verified = reopen();
      expect(verified.id).toBe(created.id);
      expect(service.list(id, {}).items).toHaveLength(2);
      expect(
        verified.rows.map((row) => [row.dutyDate, row.lateMemoState]),
      ).toEqual([
        [date, "not-required"],
        [next, "required"],
      ]);
      expect(withProvisionalJourneys([verified], period).provisional).toBe(
        false,
      );
    });
  },
);
