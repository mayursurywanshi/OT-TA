import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import type {
  OnlineTrainLookupBridge,
  TrainLookupResult,
} from "../../../../../shared/types/train/online-lookup.js";
import { createOnlineLookupApi } from "../../train/common/online-lookup-api.js";
import {
  OnlineTrainLookup,
  trainLookupReceipt,
  trainSuggestions,
} from "./online-train-lookup.js";
import { scheduleTrainLookup } from "./use-online-train-lookup.js";
import { dailyDefaults, dailyDraft } from "./daily-duty-data.js";

const identity = { trainNumber: "00123", originServiceDate: "2026-12-06" };
const found: Extract<TrainLookupResult, { kind: "found" }> = {
  ...identity,
  kind: "found",
  trainName: "Synthetic Express",
  origin: { role: "origin", name: "Test Origin", code: "AAA" },
  destination: { role: "destination", name: "Test Destination", code: "ZZZ" },
  scheduledDeparture: { at: "2026-12-06T22:00", basis: "dated-schedule" },
  scheduledArrival: { at: "2026-12-08T12:00", basis: "dated-schedule" },
  actualDeparture: { at: "2026-12-06T22:01", basis: "reported" },
  actualArrival: { at: "2026-12-08T12:16", basis: "reported" },
  status: "completed",
  actualCompleteness: "complete",
  provider: "railcore",
  retrievedAt: "2026-12-08T10:10:00Z",
  arrivalBoundaryReviewRequired: false,
  arrivalDateReviewRequired: false,
  arrivalAutoApplyAllowed: true,
  arrivalDelay: { normalizedMinutes: 16, rawMilliseconds: 960000 },
};

function bridgeMock() {
  return {
    capability: vi
      .fn()
      .mockResolvedValue({ available: true, configured: true }),
    credentialStatus: vi.fn().mockResolvedValue({ configured: true }),
    selectCredential: vi.fn().mockResolvedValue({ configured: true }),
    clearCredential: vi.fn().mockResolvedValue({ configured: false }),
    lookup: vi.fn().mockResolvedValue(found),
    cancel: vi.fn().mockResolvedValue({ cancelled: true }),
  } satisfies OnlineTrainLookupBridge;
}

afterEach(() => vi.useRealTimers());

it("waits 500 ms and keeps leading zeros in the single bridge request", async () => {
  vi.useFakeTimers();
  const bridge = bridgeMock(),
    publish = vi.fn();
  const stop = scheduleTrainLookup(
    createOnlineLookupApi(bridge),
    identity,
    publish,
  );
  await vi.advanceTimersByTimeAsync(499);
  expect(bridge.lookup).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(bridge.lookup).toHaveBeenCalledExactlyOnceWith({
    ...identity,
    requestId: expect.any(String),
  });
  expect(publish.mock.calls.map(([value]) => value.kind)).toEqual([
    "loading",
    "found",
  ]);
  await vi.advanceTimersByTimeAsync(1000);
  expect(bridge.lookup).toHaveBeenCalledTimes(1);
  stop();
});

it.each([
  { ...identity, trainNumber: "00" },
  { ...identity, originServiceDate: "2026-02-30" },
])("skips invalid or incomplete lookup %#", async (input) => {
  vi.useFakeTimers();
  const bridge = bridgeMock();
  scheduleTrainLookup(createOnlineLookupApi(bridge), input, vi.fn());
  await vi.runAllTimersAsync();
  expect(bridge.lookup).not.toHaveBeenCalled();
});

it("cancels the debounce before sending a superseded request", async () => {
  vi.useFakeTimers();
  const bridge = bridgeMock();
  scheduleTrainLookup(createOnlineLookupApi(bridge), identity, vi.fn())();
  await vi.runAllTimersAsync();
  expect(bridge.lookup).not.toHaveBeenCalled();
});

it("cancels by request ID and ignores late completion after closure", async () => {
  vi.useFakeTimers();
  const bridge = bridgeMock();
  let resolve!: (result: TrainLookupResult) => void;
  bridge.lookup.mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  const publish = vi.fn();
  const stop = scheduleTrainLookup(
    createOnlineLookupApi(bridge),
    identity,
    publish,
  );
  await vi.advanceTimersByTimeAsync(500);
  stop();
  expect(bridge.cancel).toHaveBeenCalledWith(
    bridge.lookup.mock.calls[0]?.[0].requestId,
  );
  resolve(found);
  await vi.advanceTimersByTimeAsync(0);
  expect(publish.mock.calls).toEqual([[{ kind: "loading" }]]);
});

it.each([
  { trainNumber: "00999" },
  { originServiceDate: "2026-12-05" },
  { raw: "forbidden extra field" },
])("rejects mismatched or malformed bridge results %#", async (change) => {
  const bridge = bridgeMock();
  bridge.lookup.mockResolvedValue({ ...found, ...change });
  expect(
    await createOnlineLookupApi(bridge).lookup({
      ...identity,
      requestId: "test",
    }),
  ).toEqual({ kind: "error", code: "invalid-response" });
});

it("uses credential bridge status only and safely handles malformed credential output", async () => {
  const bridge = bridgeMock(),
    api = createOnlineLookupApi(bridge);
  expect(await api.capability()).toEqual({ available: true, configured: true });
  expect(await api.credential("selectCredential")).toBe(true);
  expect(await api.credential("clearCredential")).toBe(false);
  bridge.credentialStatus.mockResolvedValue({
    configured: true,
    path: "unexpected",
  });
  expect(await api.credential("credentialStatus")).toBe(false);
});

it.each([
  "offline",
  "quota",
  "provider-unavailable",
  "authentication",
  "permission",
])("preserves the safe error category %s", async (code) => {
  const bridge = bridgeMock();
  bridge.lookup.mockResolvedValue({ kind: "error", code });
  expect(
    await createOnlineLookupApi(bridge).lookup({
      ...identity,
      requestId: "test",
    }),
  ).toEqual({ kind: "error", code });
});

it("shows unavailable status without credential or refresh actions on the browser path", async () => {
  expect(await createOnlineLookupApi().capability()).toEqual({
    available: false,
    configured: false,
  });
  const markup = renderToStaticMarkup(
    createElement(OnlineTrainLookup, {
      number: identity.trainNumber,
      date: identity.originServiceDate,
      editing: false,
      current: {},
      apply: vi.fn(),
    }),
  );
  expect(markup).toContain('role="status"');
  expect(markup).toContain("Online lookup unavailable");
  expect(markup).not.toMatch(
    /Load RailCore key|Refresh Train Details|Synthetic Express/,
  );
});

it("maps endpoint identities and dated timing values without calendar shifts", () => {
  expect(trainSuggestions(found)).toEqual({
    trainName: "Synthetic Express",
    fromStationCode: "AAA",
    fromStationName: "Test Origin",
    toStationCode: "ZZZ",
    toStationName: "Test Destination",
    scheduledDepartureAt: "2026-12-06T22:00",
    actualDepartureAt: "2026-12-06T22:01",
    scheduledArrivalAt: "2026-12-08T12:00",
    actualArrivalAt: "2026-12-08T12:16",
  });
});

it("leaves manual actual arrival untouched on partial reference information", () => {
  const patch = trainSuggestions({
    ...found,
    actualArrival: null,
    arrivalAutoApplyAllowed: false,
    actualCompleteness: "partial",
    scheduledArrival: { at: "2026-12-08T12:00", basis: "reference-timetable" },
  });
  expect({ actualArrivalAt: "2026-12-08T12:30", ...patch }).toMatchObject({
    scheduledArrivalAt: "2026-12-08T12:00",
    actualArrivalAt: "2026-12-08T12:30",
  });
});

it("withholds both arrival fields for a threshold disagreement", () => {
  const patch = trainSuggestions({
    ...found,
    arrivalBoundaryReviewRequired: true,
  });
  expect(patch).not.toHaveProperty("scheduledArrivalAt");
  expect(patch).not.toHaveProperty("actualArrivalAt");
  expect(patch.actualDepartureAt).toBe("2026-12-06T22:01");
});

it("keeps both dated arrivals available for explicit cross-midnight review", () => {
  const patch = trainSuggestions({ ...found, arrivalDateReviewRequired: true });
  expect(patch).toMatchObject({
    scheduledArrivalAt: found.scheduledArrival?.at,
    actualArrivalAt: found.actualArrival?.at,
  });
});

it.each(["cancelled", "diverted", "rescheduled"] as const)(
  "reserves actual timings for manual review when %s",
  (status) => {
    const patch = trainSuggestions({ ...found, status });
    expect(patch).not.toHaveProperty("actualDepartureAt");
    expect(patch).not.toHaveProperty("actualArrivalAt");
  },
);

it("preserves reviewed Daily schedule values and manual actual dates in the existing save draft", () => {
  const form = dailyDefaults(identity.originServiceDate);
  form.number = identity.trainNumber;
  form.onlineDetails = {
    trainName: "Synthetic Express",
    fromStationCode: "AAA",
    toStationCode: "ZZZ",
    scheduledDepartureAt: "2026-12-06T22:00",
    scheduledArrivalAt: "2026-12-08T12:00",
  };
  form.clocks.actualArrivalAt = "12:27";
  form.dates.actualArrivalAt = "2026-12-08";
  expect(dailyDraft(form)).toMatchObject({
    trainNumber: "00123",
    fromStationCode: "AAA",
    toStationCode: "ZZZ",
    scheduledArrivalAt: "2026-12-08T12:00",
    actualArrivalAt: "2026-12-08T12:27",
  });
});

it.each(["rate-limited", "provider-unavailable"] as const)(
  "honors Retry-After for %s across form resets and never retries in the background",
  async (code) => {
    vi.useFakeTimers();
    const bridge = bridgeMock();
    bridge.lookup.mockResolvedValueOnce({
      kind: "error",
      code,
      retryAfterSeconds: 30,
    });
    const first = createOnlineLookupApi(bridge);
    const request = { ...identity, requestId: "retry-after" };
    expect(await first.lookup(request)).toMatchObject({
      code,
      retryAfterSeconds: 30,
    });
    await vi.advanceTimersByTimeAsync(10000);
    const second = createOnlineLookupApi(bridge);
    expect(await second.lookup(request)).toMatchObject({
      code,
      retryAfterSeconds: 20,
    });
    expect(bridge.lookup).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(20000);
    expect(bridge.lookup).toHaveBeenCalledTimes(1);
    expect(await second.lookup(request)).toEqual(found);
    expect(bridge.lookup).toHaveBeenCalledTimes(2);
  },
);

it("retains form values after a failed refresh and recovers on a deliberate refresh", async () => {
  vi.useFakeTimers();
  const bridge = bridgeMock(),
    api = createOnlineLookupApi(bridge);
  bridge.lookup.mockResolvedValueOnce({ kind: "error", code: "timeout" });
  const draft = { actualArrivalAt: "2026-12-08T12:30" };
  const publish = vi.fn();
  scheduleTrainLookup(api, identity, publish);
  await vi.advanceTimersByTimeAsync(500);
  expect(publish.mock.lastCall).toEqual([{ kind: "error", code: "timeout" }]);
  expect(draft.actualArrivalAt).toBe("2026-12-08T12:30");
  expect(bridge.lookup).toHaveBeenCalledTimes(1);
  scheduleTrainLookup(api, identity, publish);
  await vi.advanceTimersByTimeAsync(500);
  expect(publish.mock.lastCall).toEqual([found]);
  expect(draft.actualArrivalAt).toBe("2026-12-08T12:30");
});

it("withholds unconfirmed actuals from a short-terminated train", () => {
  expect(
    trainSuggestions({ ...found, status: "short-terminated" }),
  ).not.toHaveProperty("actualArrivalAt");
  expect(
    trainSuggestions({ ...found, status: "short-terminated" }),
  ).not.toHaveProperty("actualDepartureAt");
});

it("keeps verified endpoints and schedules for stale live and cancelled reports", () => {
  expect(trainLookupReceipt(found)).toBe(
    "Retrieved 08/12/2026 15:40 IST. Completed journey. These are historical timings.",
  );
  for (const status of ["running", "cancelled"] as const) {
    const patch = trainSuggestions({ ...found, status, sourceStale: true });
    expect(patch).toMatchObject({
      fromStationCode: found.origin.code,
      toStationCode: found.destination.code,
      scheduledDepartureAt: found.scheduledDeparture?.at,
      scheduledArrivalAt: found.scheduledArrival?.at,
    });
    expect(patch).not.toHaveProperty("actualDepartureAt");
    expect(patch).not.toHaveProperty("actualArrivalAt");
  }
});

it("keeps reported historical actuals for completed journeys despite live freshness", () => {
  expect(trainSuggestions({ ...found, sourceStale: true })).toEqual(
    trainSuggestions(found),
  );
});

it("starts a pending lookup immediately and only once when Enter is repeated", async () => {
  vi.useFakeTimers();
  const bridge = bridgeMock();
  const publish = vi.fn();
  const lookup = scheduleTrainLookup(
    createOnlineLookupApi(bridge),
    identity,
    publish,
  );
  lookup.start();
  lookup.start();
  expect(bridge.lookup).toHaveBeenCalledOnce();
  expect(publish).toHaveBeenCalledWith({ kind: "loading" });
  await vi.advanceTimersByTimeAsync(500);
  expect(bridge.lookup).toHaveBeenCalledOnce();
});

it("waits for each row's Enter and matches different dates and trains even when replies arrive out of order", async () => {
  vi.useFakeTimers();
  const bridge = bridgeMock();
  const second = { trainNumber: "17057", originServiceDate: "2026-12-01" };
  const secondResult = {
    ...found,
    ...second,
    origin: { ...found.origin, code: "CSMT" },
    scheduledDeparture: {
      at: "2026-12-01T21:30",
      basis: "dated-schedule" as const,
    },
    actualDeparture: null,
    actualArrival: null,
  };
  let resolveFirst!: (result: typeof found) => void;
  bridge.lookup
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFirst = resolve;
        }),
    )
    .mockResolvedValueOnce(secondResult);
  const api = createOnlineLookupApi(bridge);
  const firstPublish = vi.fn();
  const secondPublish = vi.fn();
  const first = scheduleTrainLookup(api, identity, firstPublish, null);
  const next = scheduleTrainLookup(api, second, secondPublish, null);

  await vi.advanceTimersByTimeAsync(2000);
  expect(bridge.lookup).not.toHaveBeenCalled();
  first.start();
  next.start();
  next.start();
  await vi.advanceTimersByTimeAsync(0);
  expect(bridge.lookup.mock.calls.map(([query]) => query)).toEqual([
    { ...identity, requestId: expect.any(String) },
    { ...second, requestId: expect.any(String) },
  ]);
  expect(bridge.lookup.mock.calls[0]?.[0].requestId).not.toBe(
    bridge.lookup.mock.calls[1]?.[0].requestId,
  );
  expect(secondPublish).toHaveBeenLastCalledWith(secondResult);
  expect(trainSuggestions(secondResult)).toMatchObject({
    fromStationCode: "CSMT",
    scheduledDepartureAt: "2026-12-01T21:30",
  });
  expect(trainSuggestions(secondResult)).not.toHaveProperty(
    "actualDepartureAt",
  );
  expect(firstPublish).toHaveBeenCalledOnce();
  resolveFirst(found);
  await vi.advanceTimersByTimeAsync(0);
  expect(firstPublish).toHaveBeenLastCalledWith(found);
  expect(secondPublish).toHaveBeenLastCalledWith(secondResult);
});
