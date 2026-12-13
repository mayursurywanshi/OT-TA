import { previewDutyDraft } from "./duty-draft-preview.js";
import { makeDraft } from "./duty-form-data.js";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { TrainLookupResult } from "../../../../../shared/types/train/online-lookup.js";
import { DailyDutyDialog } from "./daily-duty-dialog.js";
import { DutyEntryEditor } from "./duty-entry-dialog.js";
import type { Entry } from "./duty-form-data.js";

const mock = vi.hoisted(() => ({ hook: vi.fn() }));
vi.mock("./use-online-train-lookup.js", () => ({
  useOnlineTrainLookup: mock.hook,
}));
vi.mock("../register/register-edit-dialog.js", () => ({
  RegisterEditDialog: ({
    children,
    title,
  }: {
    children: ReactNode;
    title: string;
  }) => createElement("form", { "aria-label": title }, children),
}));

const date = "2026-12-06";
const entry: Entry = {
  id: 1,
  registerId: 1,
  order: 0,
  description: null,
  createdAt: "",
  updatedAt: "",
  type: "TRAIN_DUTY",
  dutyDate: date,
  journeyDate: date,
  train: {
    number: "00123",
    name: "Saved manual train",
    source: null,
    retrievedAt: null,
    from: { code: "AAA", name: null },
    to: { code: "ZZZ", name: null },
  },
  timings: {
    actualArrivalAt: "2026-12-07T06:22",
    scheduledDepartureAt: null,
    scheduledArrivalAt: null,
    actualDepartureAt: null,
    recordedDepartureAt: null,
    recordedArrivalAt: null,
    calculatedSignOnAt: null,
    calculatedSignOffAt: null,
    departureDelayMinutes: null,
    arrivalDelayMinutes: null,
  },
  overrides: { signOnAt: null, signOffAt: null },
  rows: [],
};
const found: Extract<TrainLookupResult, { kind: "found" }> = {
  kind: "found",
  trainNumber: "00123",
  trainName: "Synthetic online train",
  originServiceDate: date,
  origin: { role: "origin", code: "AAA", name: "Origin" },
  destination: { role: "destination", code: "ZZZ", name: "Destination" },
  scheduledDeparture: { at: "2026-12-06T22:00", basis: "dated-schedule" },
  scheduledArrival: { at: "2026-12-07T06:00", basis: "reference-timetable" },
  actualDeparture: null,
  actualArrival: null,
  status: "completed",
  actualCompleteness: "unavailable",
  provider: "railcore",
  retrievedAt: "2026-12-07T00:00:00Z",
  arrivalBoundaryReviewRequired: false,
  arrivalDateReviewRequired: false,
  arrivalAutoApplyAllowed: false,
  arrivalDelay: null,
};
const enabled = {
  hasDesktopBridge: true,
  checkingCapability: false,
  available: true,
  configured: true,
  credentialBusy: false,
  valid: true,
  identity: "mock",
  load: vi.fn(),
  clear: vi.fn(),
  refresh: vi.fn(),
  dismiss: vi.fn(),
};
const dates = [date, "2026-12-07"];
const props = {
  registerId: 1,
  dates,
  close: vi.fn(),
  saved: vi.fn(),
  reconcile: vi.fn(),
};

it.each([
  ["Daily Add", DailyDutyDialog, undefined],
  ["Daily Edit", DailyDutyDialog, entry],
] as const)(
  "renders the %s online controls with status and manual inputs",
  (_mode, Dialog, saved) => {
    mock.hook.mockReset().mockReturnValue({ ...enabled, result: found });
    const markup = renderToStaticMarkup(
      createElement(Dialog, { ...props, entry: saved }),
    );
    expect(mock.hook).toHaveBeenCalledWith(saved ? "00123" : "", date);
    expect(markup).toContain('aria-live="polite"');
    expect(markup).toContain("Review and Apply Train Details");
    expect(markup).toContain("Actual arrival unavailable");
    expect(markup).toContain("Includes reference timetable suggestions");
    expect(markup).toContain("Clear API Key");
    expect(markup).not.toContain("Synthetic online train");
    expect(props.saved).not.toHaveBeenCalled();
  },
);

it("shows independent seconds-boundary and cross-midnight notices for Inline Edit", () => {
  mock.hook.mockReturnValue({
    ...enabled,
    result: {
      ...found,
      arrivalBoundaryReviewRequired: true,
      arrivalDateReviewRequired: true,
      arrivalDelay: { rawMilliseconds: 901000, normalizedMinutes: 15 },
      actualArrival: { at: "2026-12-07T06:15", basis: "reported" },
    },
  });
  const markup = renderToStaticMarkup(
    createElement(DutyEntryEditor, { ...props, entry }),
  );
  expect(markup).toContain("Check the exact arrival time before saving.");
  expect(markup).toContain("Check the arrival date.");
});

it("offers the credential picker only for an available capability", () => {
  mock.hook.mockReturnValue({ ...enabled, configured: false });
  const markup = renderToStaticMarkup(createElement(DailyDutyDialog, props));
  expect(markup).toContain("API credential not configured");
  expect(markup).toContain("Load lookup access token");
  expect(markup).not.toContain("synthetic_lookup_key");
  mock.hook.mockReturnValue({
    ...enabled,
    available: false,
    configured: false,
  });
  const disabled = renderToStaticMarkup(createElement(DutyEntryEditor, props));
  expect(disabled).toContain("Live lookup is disabled in this build.");
  expect(disabled).not.toContain("Load lookup access token");
});

it("keeps special duty outside online lookup", () => {
  mock.hook.mockClear();
  const markup = renderToStaticMarkup(
    createElement(DailyDutyDialog, {
      ...props,
      entry: { ...entry, type: "TR" },
    }),
  );
  expect(mock.hook).not.toHaveBeenCalled();
  expect(markup).not.toContain("Refresh Train Details");
});

it("renders the offline register editor as a table row with one save action", () => {
  mock.hook.mockReturnValue({
    ...enabled,
    available: false,
    configured: false,
  });
  const markup = renderToStaticMarkup(createElement(DutyEntryEditor, props));
  expect(markup).toContain('aria-label="New duty row"');
  expect(markup).toContain("Save Entry");
  expect(markup).not.toContain("Night in Bed");
  expect(markup).toContain("Scheduled departure time");
  expect(markup).not.toContain('role="dialog"');
  expect(markup).not.toContain("Load RailCore key");
});

it("preserves manual signing inputs for maintenance without requesting train lookup", () => {
  mock.hook.mockClear();
  const markup = renderToStaticMarkup(
    createElement(DutyEntryEditor, {
      ...props,
      entry: { ...entry, type: "MAINTENANCE" },
    }),
  );
  expect(markup).toContain("Sign On time");
  expect(markup).not.toContain("Scheduled departure time");
  expect(mock.hook).not.toHaveBeenCalled();
});

it("previews the recorded arrival tolerance and Late Memo without saving", () => {
  const register = { id: 1, from: date, to: "2026-12-19" };
  const draft = {
    ...makeDraft(date),
    trainNumber: "00123",
    scheduledDepartureAt: date + "T08:00",
    actualDepartureAt: date + "T08:00",
    scheduledArrivalAt: date + "T12:00",
    actualArrivalAt: date + "T12:15",
  };
  expect(previewDutyDraft(draft, register, [])?.rows[0]).toMatchObject({
    effectiveDutyMinutes: 360,
    effectiveProgressiveMinutes: 360,
    column8Marker: null,
  });
  expect(
    previewDutyDraft(
      { ...draft, actualArrivalAt: date + "T12:16", manualLateMemo: "yes" },
      register,
      [],
    )?.rows[0],
  ).toMatchObject({
    effectiveDutyMinutes: 376,
    effectiveProgressiveMinutes: 376,
    column8Marker: "Late Memo",
  });
  expect(props.saved).not.toHaveBeenCalled();
});

it("previews overnight allocation and an explicit zero checkpoint in row order", () => {
  const draft = {
    ...makeDraft(date),
    trainNumber: "00123",
    scheduledDepartureAt: date + "T22:00",
    actualDepartureAt: date + "T22:00",
    actualArrivalAt: "2026-12-08T06:00",
  };
  draft.rows[0]!.progressiveOverrideMinutes = "00:00";
  const preview = previewDutyDraft(
    draft,
    { id: 1, from: date, to: "2026-12-19" },
    [],
  );
  expect(
    preview?.rows.map((row) => [
      row.date,
      row.effectiveDutyMinutes,
      row.effectiveProgressiveMinutes,
    ]),
  ).toEqual([
    [date, 180, 0],
    ["2026-12-07", 1440, 1440],
    ["2026-12-08", 420, 1860],
  ]);
});

it("shows scheduled times in the register without inventing cancelled journey duty", () => {
  mock.hook.mockReturnValue({ ...enabled, result: undefined });
  const markup = renderToStaticMarkup(
    createElement(DutyEntryEditor, {
      ...props,
      dates: ["2026-12-01", "2026-12-02", "2026-12-03"],
      entry: {
        ...entry,
        dutyDate: "2026-12-01",
        timings: {
          ...entry.timings,
          actualArrivalAt: null,
          scheduledDepartureAt: "2026-12-01T23:30",
          scheduledArrivalAt: "2026-12-03T16:50",
        },
      },
    }),
  );
  expect(markup).toContain("Scheduled: 23:30");
  expect(markup).not.toContain("Scheduled: 16:50");
  expect(markup).toContain('value="16:50"');
  expect(markup).not.toContain("Calculated continuation");
});

it.each([
  ["2026-12-07T13:41", 0],
  ["2026-12-08T00:41", 1],
  ["2026-12-09T00:41", 2],
])(
  "displays calculated continuation rows for an arrival of %s",
  (arrival, count) => {
    mock.hook.mockReturnValue({ ...enabled, result: undefined });
    const markup = renderToStaticMarkup(
      createElement(DutyEntryEditor, {
        ...props,
        dates: ["2026-12-07", "2026-12-08", "2026-12-09"],
        entry: {
          ...entry,
          dutyDate: "2026-12-07",
          journeyDate: "2026-12-07",
          train: { ...entry.train, number: "12715" },
          timings: {
            ...entry.timings,
            scheduledDepartureAt: "2026-12-07T09:30",
            scheduledArrivalAt: count === 2 ? "2026-12-08T21:45" : arrival,
            actualDepartureAt: "2026-12-07T09:37",
            actualArrivalAt: arrival,
          },
        },
      }),
    );
    expect(
      markup.match(/aria-label="Calculated continuation/g)?.length ?? 0,
    ).toBe(count);
    if (count === 2) {
      expect(markup).toContain("12715 · In Route");
      expect(markup).toContain("41:11");
      expect(markup).toContain("Unselected");
      expect(markup).not.toContain("Scheduled: 21:45");
      expect(markup.indexOf('value="21:45"')).toBeGreaterThan(
        markup.indexOf('aria-label="Calculated continuation for 09/12/2026"'),
      );
    }
  },
);

it("displays codes without saved station names in editable columns", () => {
  mock.hook.mockReturnValue({ ...enabled, result: undefined });
  const markup = renderToStaticMarkup(
    createElement(DutyEntryEditor, {
      ...props,
      entry: {
        ...entry,
        train: {
          ...entry.train,
          from: { code: "NED", name: "Synthetic origin" },
          to: { code: "ASR", name: "Synthetic destination" },
        },
      },
    }),
  );
  expect(markup).toContain('value="NED"');
  expect(markup).toContain('value="ASR"');
  expect(markup).not.toContain("Synthetic origin");
  expect(markup).not.toContain("Synthetic destination");
});

it("places missing overnight station and timing controls in their event rows", () => {
  mock.hook.mockReturnValue({ ...enabled, result: undefined });
  const markup = renderToStaticMarkup(
    createElement(DutyEntryEditor, {
      ...props,
      dates: [date, "2026-12-07"],
      entry: {
        ...entry,
        train: {
          ...entry.train,
          from: { code: null, name: null },
          to: { code: null, name: null },
        },
        timings: {
          ...entry.timings,
          scheduledDepartureAt: date + "T18:45",
          scheduledArrivalAt: "2026-12-07T07:20",
          actualArrivalAt: null,
        },
      },
    }),
  );
  const [departure, arrival] = markup.split(
    'aria-label="Provisional continuation for 07/12/2026"',
  );
  expect(departure).toContain("From Station");
  expect(departure).toContain("Departure date");
  expect(departure).not.toContain("To Station");
  expect(departure).not.toContain("Arrival date");
  expect(arrival).toContain("To Station");
  expect(arrival).toContain('value="07/12/2026"');
  expect(arrival).toContain('placeholder="HH:MM"');
  expect(arrival).not.toContain("From Station");
});
