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
import { rowValues } from "./duty-table.js";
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
    calculatedSignOnAt: date + "T08:37",
    calculatedSignOffAt: next + "T22:45",
  });
  expect(entry.rows.map((r) => [r.dutyDate, r.calculatedDutyMinutes])).toEqual([
    [date, 923],
    [next, 1365],
  ]);
  expect(entry.calculation?.closingProgressiveMinutes).toBe(2288);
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
