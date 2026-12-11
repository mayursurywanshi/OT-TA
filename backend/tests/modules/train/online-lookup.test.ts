import { afterEach, describe, expect, it, vi } from "vitest";
import { normalizeRailCore } from "../../../src/modules/train/online-lookup/railcore-response.js";
import {
  mockableRailTransport,
  productionRailTransport,
} from "../../../src/modules/train/online-lookup/https-transport.js";
import { railCoreProvider } from "../../../src/modules/train/online-lookup/railcore-adapter.js";
import { createLookupService } from "../../../src/modules/train/online-lookup/lookup-service.js";
import { limitRailRequests } from "../../../src/modules/train/online-lookup/rate-limit.js";

const request = {
  requestId: "mock-1",
  trainNumber: "00123",
  originServiceDate: "2026-12-06",
};
const origin = {
  stop_type: "ORIGIN",
  station_code: "AAA",
  station_name: "Test Origin",
  scheduled_departure: "2026-12-06T22:00:00+05:30",
  actual_departure: "2026-12-06T22:01:59+05:30",
  timing_basis: "reported",
  has_departed: true,
};
const destination = {
  stop_type: "DESTINATION",
  station_code: "ZZZ",
  station_name: "Test Destination",
  scheduled_arrival: "2026-12-07T06:00:00+05:30",
  actual_arrival: "2026-12-07T06:16:01+05:30",
  timing_basis: "reported",
  has_arrived: true,
};
const payload = {
  train_number: "00123",
  train_name: "Synthetic Train",
  journey_date: request.originServiceDate,
  source_station_code: "AAA",
  destination_station_code: "ZZZ",
  status: "COMPLETED",
  stations: [destination, origin],
};
const reference = {
  ...payload,
  stops: [
    { ...origin, departure_time: "22:00", day: 1 },
    { ...destination, arrival_time: "06:00", day: 2 },
  ],
};
const signal = () => new AbortController().signal;
const timestamp = "2026-12-08T00:00:00Z";
const normalize = (value: unknown) =>
  normalizeRailCore(value, request, "live", timestamp);
const found = (result: ReturnType<typeof normalize>) => {
  if (result.kind !== "found") throw new Error("Expected normalized result");
  return result;
};
const invalid = { kind: "error", code: "invalid-response" };
const syntheticKey = "synthetic_lookup_key";
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("RailCore response", () => {
  it("selects shuffled endpoints by role, preserves leading zeros and truncates IST times", () => {
    expect(normalize(payload)).toMatchObject({
      kind: "found",
      trainNumber: "00123",
      origin: { code: "AAA" },
      destination: { code: "ZZZ" },
      actualDeparture: { at: "2026-12-06T22:01" },
      actualArrival: { at: "2026-12-07T06:16" },
      actualCompleteness: "complete",
      arrivalAutoApplyAllowed: true,
    });
  });

  it("keeps a special train identifier", () => {
    expect(
      normalizeRailCore(
        { ...payload, train_number: "0A123" },
        { ...request, trainNumber: "0A123" },
        "live",
        timestamp,
      ),
    ).toMatchObject({ trainNumber: "0A123" });
  });

  it.each(["estimated", "predicted", "scheduled", "reported"])(
    "requires explicit and confirmed actuals (%s)",
    (basis) => {
      expect(
        normalize({
          ...payload,
          stations: [
            origin,
            {
              ...destination,
              timing_basis: basis,
              has_arrived: false,
              eta: destination.actual_arrival,
            },
          ],
        }),
      ).toMatchObject({ actualCompleteness: "partial", actualArrival: null });
    },
  );

  it("keeps a reported departure when arrival is missing", () => {
    expect(
      normalize({
        ...payload,
        stations: [origin, { ...destination, actual_arrival: undefined }],
      }),
    ).toMatchObject({ actualCompleteness: "partial", actualArrival: null });
  });

  it.each([
    { train_number: "0123" },
    { journey_date: "2026-12-05" },
    { destination_station_code: "MID" },
    { stations: [origin] },
    { stations: [origin, origin, destination] },
    { stations: [origin, { ...destination, actual_arrival: "invalid" }] },
    {
      stations: [
        origin,
        { ...destination, actual_arrival: "2026-12-06T21:59:00+05:30" },
      ],
    },
  ])("rejects inconsistent or invalid response %#", (change) => {
    expect(normalize({ ...payload, ...change })).toEqual(invalid);
  });

  it.each(["CANCELLED", "DIVERTED", "RESCHEDULED"])(
    "prevents auto-application for %s",
    (status) => {
      expect(normalize({ ...payload, status })).toMatchObject({
        status: status.toLowerCase(),
        arrivalAutoApplyAllowed: false,
      });
    },
  );

  it.each([
    ["06:00:00", "06:14:59", 14, false],
    ["06:00:00", "06:15:00", 15, false],
    ["06:00:00", "06:15:01", 15, true],
    ["06:00:00", "06:15:59", 15, true],
    ["06:00:00", "06:16:00", 16, false],
    ["06:00:30", "06:15:31", 15, true],
    ["06:00:30", "06:16:00", 16, false],
  ])(
    "compares raw and minute decisions at %s / %s",
    (scheduled, actual, minutes, review) => {
      const result = found(
        normalize({
          ...payload,
          stations: [
            origin,
            {
              ...destination,
              scheduled_arrival: "2026-12-07T" + scheduled + "+05:30",
              actual_arrival: "2026-12-07T" + actual + "+05:30",
            },
          ],
        }),
      );
      expect(result.arrivalDelay?.normalizedMinutes).toBe(minutes);
      expect(result.arrivalBoundaryReviewRequired).toBe(review);
      expect(result.arrivalAutoApplyAllowed).toBe(!review);
    },
  );

  it("detects OT-78-R01 independently of the seconds threshold", () => {
    expect(
      normalize({
        ...payload,
        stations: [
          origin,
          {
            ...destination,
            scheduled_arrival: "2026-12-06T23:55:00+05:30",
            actual_arrival: "2026-12-07T00:10:00+05:30",
          },
        ],
      }),
    ).toMatchObject({
      arrivalDateReviewRequired: true,
      arrivalBoundaryReviewRequired: false,
      arrivalAutoApplyAllowed: true,
    });
  });

  it("preserves later calendar dates in IST when converting from UTC", () => {
    expect(
      normalize({
        ...payload,
        stations: [
          origin,
          {
            ...destination,
            scheduled_arrival: "2026-12-07T18:29:59Z",
            actual_arrival: "2026-12-07T18:30:01Z",
          },
        ],
      }),
    ).toMatchObject({
      scheduledArrival: { at: "2026-12-07T23:59" },
      actualArrival: { at: "2026-12-08T00:00" },
      arrivalDateReviewRequired: true,
    });
  });
});

const successEnvelope = (data: unknown) => ({ success: true, data });
const composed = (fetcher: typeof fetch) =>
  railCoreProvider(mockableRailTransport(fetcher, syntheticKey));

describe("transport and orchestration", () => {
  it("uses dated status first and skips schedule when complete", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(Response.json(successEnvelope(payload)));
    expect(await composed(fetcher).lookup(request, signal())).toMatchObject({
      kind: "found",
      trainNumber: "00123",
      actualCompleteness: "complete",
    });
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(
      "https://ir.railcore.tech/v1/trains/00123/live?date=2026-12-06",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it("fills only missing schedule fields and labels reference provenance", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json(
          successEnvelope({
            ...payload,
            stations: [
              origin,
              { ...destination, scheduled_arrival: undefined },
            ],
          }),
        ),
      )
      .mockResolvedValueOnce(Response.json(successEnvelope(reference)));
    expect(await composed(fetcher).lookup(request, signal())).toMatchObject({
      scheduledDeparture: { basis: "dated-schedule" },
      scheduledArrival: { basis: "reference-timetable" },
      actualArrival: { basis: "reported" },
      arrivalAutoApplyAllowed: false,
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("retains reported arrival autofill when only departure needs a timetable reference", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json(
          successEnvelope({
            ...payload,
            stations: [
              { ...origin, scheduled_departure: undefined },
              destination,
            ],
          }),
        ),
      )
      .mockResolvedValueOnce(Response.json(successEnvelope(reference)));

    expect(await composed(fetcher).lookup(request, signal())).toMatchObject({
      scheduledDeparture: { basis: "reference-timetable" },
      scheduledArrival: { basis: "dated-schedule" },
      actualArrival: { basis: "reported" },
      arrivalDelay: { normalizedMinutes: 16 },
      arrivalAutoApplyAllowed: true,
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("keeps partial dated fields when optional fallback fails", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json(
          successEnvelope({
            ...payload,
            stations: [
              origin,
              { ...destination, scheduled_arrival: undefined },
            ],
          }),
        ),
      )
      .mockResolvedValueOnce(
        Response.json({ success: false, error: { code: "NOT_FOUND" } }),
      );
    expect(await composed(fetcher).lookup(request, signal())).toMatchObject({
      actualArrival: { basis: "reported" },
      scheduledArrival: null,
    });
  });

  it.each([
    "authentication",
    "permission",
    "quota",
    "offline",
    "timeout",
    "provider-unavailable",
    "rate-limited",
  ])("does not invoke fallback on %s", async (code) => {
    const transport = vi.fn().mockResolvedValue({ ok: false, code });
    expect(
      await railCoreProvider(transport).lookup(request, signal()),
    ).toMatchObject({ kind: "error", code });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("reports a missing run without inventing one from the reference schedule", async () => {
    const transport = vi.fn().mockResolvedValue({ ok: false, code: "no-run" });
    expect(await railCoreProvider(transport).lookup(request, signal())).toEqual(
      { kind: "unavailable", reason: "no-run" },
    );
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("rejects URL injection and redirects", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 302 }));
    const transport = mockableRailTransport(fetcher, syntheticKey);
    expect(
      await transport({ train: "https://elsewhere.test" }, signal()),
    ).toMatchObject({ code: "invalid-request" });
    expect(fetcher).not.toHaveBeenCalled();
    expect(await transport({ train: "00123" }, signal())).toMatchObject({
      code: "invalid-response",
    });
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(
      "https://ir.railcore.tech/v1/trains/00123/schedule",
      expect.objectContaining({ redirect: "error" }),
    );
  });

  it.each([
    () => new Response("x".repeat(1048577)),
    () => new Response("not JSON"),
    () => new Response("{}", { headers: { "Content-Length": "1048577" } }),
  ])("rejects malformed or oversized body %#", async (response) => {
    expect(
      await mockableRailTransport(async () => response(), syntheticKey)(
        { train: "00123" },
        signal(),
      ),
    ).toMatchObject({ code: "invalid-response" });
  });

  it("sets a 12 second deadline and honors caller cancellation", async () => {
    const clock = vi.spyOn(AbortSignal, "timeout");
    try {
      const abort = new AbortController();
      const run = mockableRailTransport(
        async (_url, options) =>
          new Promise((_resolve, reject) => {
            options?.signal?.addEventListener("abort", () =>
              reject(new Error(syntheticKey)),
            );
          }),
        syntheticKey,
      )({ train: "00123" }, abort.signal);
      abort.abort();
      expect(await run).toEqual({ ok: false, code: "cancelled" });
      expect(clock).toHaveBeenCalledWith(12000);
    } finally {
      clock.mockRestore();
    }
  });

  it("classifies actual deadline expiry without returning transport errors", async () => {
    const timeout = new AbortController();
    const clock = vi
      .spyOn(AbortSignal, "timeout")
      .mockReturnValue(timeout.signal);
    try {
      const run = mockableRailTransport(
        async (_url, options) =>
          new Promise((_resolve, reject) => {
            options?.signal?.addEventListener("abort", () =>
              reject(new Error(syntheticKey)),
            );
          }),
        syntheticKey,
      )({ train: "00123" }, signal());
      timeout.abort();
      expect(await run).toEqual({ ok: false, code: "timeout" });
    } finally {
      clock.mockRestore();
    }
  });

  it("shares Retry-After and rejects quota exhaustion", async () => {
    let now = 1000;
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, { status: 429, headers: { "Retry-After": "30" } }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 402 }));
    const limited = limitRailRequests(
      mockableRailTransport(fetcher, syntheticKey),
      () => now,
    );
    expect(await limited({ train: "00123" }, signal())).toMatchObject({
      retryAfterSeconds: 30,
    });
    expect(await limited({ train: "00123" }, signal())).toMatchObject({
      code: "rate-limited",
    });
    now += 30_000;
    expect(await limited({ train: "00123" }, signal())).toMatchObject({
      code: "quota",
    });
    expect(await limited({ train: "00123" }, signal())).toMatchObject({
      code: "quota",
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("deduplicates active jobs, isolates cancellation and bounds distinct requests", async () => {
    const lookup = vi.fn().mockImplementation(() => new Promise(() => {}));
    const run = createLookupService({ lookup });
    const a = new AbortController(),
      b = new AbortController(),
      c = new AbortController();
    const first = run(request, a.signal),
      second = run({ ...request, requestId: "mock-2" }, b.signal);
    const third = run({ ...request, trainNumber: "00900" }, c.signal);
    expect(
      await run({ ...request, trainNumber: "00901" }, signal()),
    ).toMatchObject({ code: "busy" });
    expect(lookup).toHaveBeenCalledTimes(2);
    a.abort();
    expect(await first).toMatchObject({ code: "cancelled" });
    expect(lookup.mock.calls[0]?.[1].aborted).toBe(false);
    b.abort();
    c.abort();
    expect(await second).toMatchObject({ code: "cancelled" });
    expect(await third).toMatchObject({ code: "cancelled" });
    expect(lookup.mock.calls[0]?.[1].aborted).toBe(true);
  });

  it("production transport has no network binding, even with global fetch", async () => {
    const tripwire = vi.fn(() => {
      throw new Error("Network access");
    });
    vi.stubGlobal("fetch", tripwire);
    expect(
      await productionRailTransport(
        { train: "00123", date: request.originServiceDate },
        signal(),
      ),
    ).toEqual({ ok: false, code: "disabled" });
    expect(tripwire).not.toHaveBeenCalled();
  });
});

it.each([
  ["TRAIN_NOT_FOUND", "train-not-found"],
  ["HISTORICAL_DATA_UNAVAILABLE", "no-historical-data"],
  ["NOT_FOUND", "no-run"],
])(
  "classifies a bounded dated 404 (%s) without exposing provider text",
  async (code, reason) => {
    const fetcher = vi.fn().mockResolvedValue(
      Response.json(
        {
          error: { code, message: syntheticKey },
        },
        { status: 404 },
      ),
    );
    const provider = railCoreProvider(
      mockableRailTransport(fetcher, syntheticKey),
    );
    expect(await provider.lookup(request, signal())).toEqual({
      kind: "unavailable",
      reason,
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  },
);

it("preserves validated fields while flagging a short-terminated journey", async () => {
  const fetcher = vi.fn().mockResolvedValue(
    Response.json(
      successEnvelope({
        ...payload,
        status: "SHORT_TERMINATED",
        stations: [
          origin,
          {
            ...destination,
            scheduled_arrival: undefined,
            actual_arrival: undefined,
          },
        ],
      }),
    ),
  );
  expect(await composed(fetcher).lookup(request, signal())).toMatchObject({
    status: "short-terminated",
    actualCompleteness: "partial",
    scheduledArrival: null,
    actualDeparture: { basis: "reported" },
    arrivalAutoApplyAllowed: false,
  });
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it.each([
  null,
  [],
  payload,
  { data: payload },
  { success: "true", data: payload },
  { success: true },
  { success: true, data: null },
  { success: true, data: [] },
  { success: true, data: "text" },
  successEnvelope(successEnvelope(payload)),
  { success: true, data: payload, error: { code: "NOT_FOUND" } },
  { success: false },
  { success: false, error: { code: 42 } },
  { success: false, data: payload, error: { code: "NOT_FOUND" } },
])("rejects malformed or contradictory HTTP 200 envelope %#", async (body) => {
  expect(
    await composed(async () => Response.json(body)).lookup(request, signal()),
  ).toEqual(invalid);
});

it.each([
  ["TRAIN_NOT_FOUND", { kind: "unavailable", reason: "train-not-found" }],
  [
    "HISTORICAL_DATA_UNAVAILABLE",
    { kind: "unavailable", reason: "no-historical-data" },
  ],
  ["NOT_FOUND", { kind: "unavailable", reason: "no-run" }],
  ["UNRECOGNIZED", { kind: "error", code: "provider-unavailable" }],
])(
  "classifies HTTP 200 provider failure %s without payload exposure",
  async (code, expected) => {
    const body = {
      success: false,
      data: null,
      error: { code, message: syntheticKey },
    };
    expect(
      await composed(async () => Response.json(body)).lookup(request, signal()),
    ).toEqual(expected);
  },
);

it.each([
  ["wrong train", { train_number: "00124" }, invalid],
  ["wrong date", { journey_date: "2026-12-07" }, invalid],
  ["missing origin", { stations: [destination] }, invalid],
  ["inconsistent destination", { destination_station_code: "BBB" }, invalid],
  [
    "reported actual arrival missing",
    { stations: [origin, { ...destination, actual_arrival: undefined }] },
    { kind: "found", actualCompleteness: "partial", actualArrival: null },
  ],
  [
    "cancelled",
    { status: "CANCELLED" },
    { kind: "found", status: "cancelled", arrivalAutoApplyAllowed: false },
  ],
  [
    "diverted",
    { stations: [origin, { ...destination, is_diverted: true }] },
    { kind: "found", status: "diverted", arrivalAutoApplyAllowed: false },
  ],
  [
    "rescheduled",
    { rescheduled_minutes: 60 },
    { kind: "found", status: "rescheduled", arrivalAutoApplyAllowed: false },
  ],
])("validates composed dated results for %s", async (_, change, expected) => {
  const body = successEnvelope({ ...payload, ...change });
  expect(
    await composed(async () => Response.json(body)).lookup(request, signal()),
  ).toMatchObject(expected);
});

it("preserves independently validated dated times when the schedule envelope is malformed", async () => {
  const dated = {
    ...payload,
    stations: [origin, { ...destination, scheduled_arrival: undefined }],
  };
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json(successEnvelope(dated)))
    .mockResolvedValueOnce(
      Response.json(successEnvelope(successEnvelope(reference))),
    );
  expect(await composed(fetcher).lookup(request, signal())).toMatchObject({
    kind: "found",
    scheduledDeparture: { basis: "dated-schedule" },
    scheduledArrival: null,
    actualArrival: { basis: "reported" },
  });
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("preserves explicit dates across three civil days in a composed lookup", async () => {
  const body = successEnvelope({
    ...payload,
    stations: [
      origin,
      {
        ...destination,
        scheduled_arrival: "2026-12-08T06:00:00+05:30",
        actual_arrival: "2026-12-08T06:16:01+05:30",
      },
    ],
  });
  expect(
    await composed(async () => Response.json(body)).lookup(request, signal()),
  ).toMatchObject({
    kind: "found",
    actualDeparture: { at: "2026-12-06T22:01" },
    scheduledArrival: { at: "2026-12-08T06:00" },
    actualArrival: { at: "2026-12-08T06:16" },
  });
});

it("preserves RailCore's stale freshness indicator and the lookup receipt time", () => {
  expect(
    normalize({ ...payload, freshness: { state: "stale" } }),
  ).toMatchObject({
    kind: "found",
    retrievedAt: timestamp,
    sourceStale: true,
  });
  expect(
    normalize({ ...payload, freshness: { state: "fresh" } }),
  ).not.toHaveProperty("sourceStale");
});
