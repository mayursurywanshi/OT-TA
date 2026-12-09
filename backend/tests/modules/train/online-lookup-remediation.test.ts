import { getEventListeners } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TrainLookupResult } from "../../../../shared/types/train/online-lookup.js";
import { mockableRailTransport } from "../../../src/modules/train/online-lookup/https-transport.js";
import {
  railJsonLimits,
  withinRailJsonLimits,
} from "../../../src/modules/train/online-lookup/json-limits.js";
import {
  createLookupService,
  lookupServiceDeadlineMs,
} from "../../../src/modules/train/online-lookup/lookup-service.js";
import { railCoreProvider } from "../../../src/modules/train/online-lookup/railcore-adapter.js";

const testRequest = {
  trainNumber: "00123",
  originServiceDate: "2026-12-06",
  requestId: "one",
};
const endpoint = {
  train: testRequest.trainNumber,
  date: testRequest.originServiceDate,
};
const success = { success: true, data: { train_number: "00123" } };
const key = "synthetic_transport_token";
const ready = { kind: "unavailable", reason: "no-run" } as const;
const signal = () => new AbortController().signal;
const flush = () => vi.advanceTimersByTimeAsync(0);
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}
afterEach(() => vi.useRealTimers());

describe("cancellation-resistant lookup provider", () => {
  it("retires cancelled jobs, bounds abandoned operations and recovers capacity on settlement", async () => {
    vi.useFakeTimers();
    const pending: ReturnType<typeof deferred<TrainLookupResult>>[] = [];
    const lookup = vi.fn(() => {
      const job = deferred<TrainLookupResult>();
      pending.push(job);
      return job.promise;
    });
    const run = createLookupService({ lookup });
    for (let i = 0; i < 4; i++) {
      const controller = new AbortController();
      const result = run(
        { ...testRequest, trainNumber: "0012" + i },
        controller.signal,
      );
      await flush();
      controller.abort();
      expect(await result).toMatchObject({ code: "cancelled" });
      expect(getEventListeners(controller.signal, "abort")).toHaveLength(0);
      expect(vi.getTimerCount()).toBe(0);
    }
    expect(lookup).toHaveBeenCalledTimes(4);
    for (let i = 0; i < 100; i++)
      expect(await run(testRequest, signal())).toMatchObject({ code: "busy" });
    expect(lookup).toHaveBeenCalledTimes(4);
    pending[0]!.reject(new Error(key));
    await flush();
    const recovered = run(testRequest, signal());
    await flush();
    pending[4]!.resolve(ready);
    expect(await recovered).toEqual(ready);
    pending.slice(1, 4).forEach((job) => job.resolve(ready));
    await flush();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not let a late result affect the replacement with the same identity and request ID", async () => {
    vi.useFakeTimers();
    const old = deferred<TrainLookupResult>(),
      replacement = deferred<TrainLookupResult>();
    const lookup = vi
      .fn()
      .mockReturnValueOnce(old.promise)
      .mockReturnValueOnce(replacement.promise);
    const run = createLookupService({ lookup });
    const controller = new AbortController();
    const initial = run(testRequest, controller.signal);
    await flush();
    controller.abort();
    expect(await initial).toMatchObject({ code: "cancelled" });
    const next = run(testRequest, signal());
    await flush();
    old.resolve({ kind: "error", code: "permission" });
    await flush();
    const subscriber = run(testRequest, signal());
    expect(lookup).toHaveBeenCalledTimes(2);
    replacement.resolve(ready);
    expect(await next).toEqual(ready);
    expect(await subscriber).toEqual(ready);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("times out shared subscribers, aborts the provider and observes a late rejection", async () => {
    vi.useFakeTimers();
    const late = deferred<TrainLookupResult>();
    const lookup = vi.fn().mockReturnValue(late.promise);
    const run = createLookupService({ lookup });
    const a = new AbortController(),
      b = new AbortController();
    const first = run(testRequest, a.signal),
      second = run(testRequest, b.signal);
    await vi.advanceTimersByTimeAsync(lookupServiceDeadlineMs - 1);
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(lookup.mock.calls[0]?.[1].aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await first).toMatchObject({ code: "timeout" });
    expect(await second).toMatchObject({ code: "timeout" });
    expect(lookup.mock.calls[0]?.[1].aborted).toBe(true);
    expect(getEventListeners(a.signal, "abort")).toHaveLength(0);
    expect(getEventListeners(b.signal, "abort")).toHaveLength(0);
    late.reject(new Error(key));
    await flush();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps a shared job running after only one subscriber cancels", async () => {
    vi.useFakeTimers();
    const job = deferred<TrainLookupResult>();
    const lookup = vi.fn().mockReturnValue(job.promise);
    const run = createLookupService({ lookup });
    const a = new AbortController();
    const pa = run(testRequest, a.signal),
      pb = run(testRequest, signal());
    await flush();
    a.abort();
    expect(await pa).toMatchObject({ code: "cancelled" });
    expect(lookup.mock.calls[0]?.[1].aborted).toBe(false);
    job.resolve(ready);
    expect(await pb).toEqual(ready);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("bounded JSON and media type", () => {
  const fetchResponse = (
    text: string,
    type: string | null = "application/json",
    status = 200,
  ) =>
    mockableRailTransport(
      async () =>
        new Response(new TextEncoder().encode(text), {
          status,
          headers: type === null ? {} : { "Content-Type": type },
        }),
      key,
    )(endpoint, signal());

  it.each([
    "application/json",
    "application/json; charset=utf-8",
    "Application/JSON; Charset=UTF-8",
  ])("accepts documented JSON media type %s", async (type) => {
    expect(await fetchResponse(JSON.stringify(success), type)).toMatchObject({
      ok: true,
    });
  });

  it.each([
    null,
    "",
    "text/html",
    "text/plain",
    "application/octet-stream",
    "application /json",
    "application/problem+json",
    "application/json, text/html",
  ])(
    "rejects a successful response with unsupported media type %s",
    async (type) => {
      expect(await fetchResponse(JSON.stringify(success), type)).toEqual({
        ok: false,
        code: "invalid-response",
      });
    },
  );

  it.each([
    [401, "authentication"],
    [402, "quota"],
    [403, "permission"],
    [404, "no-run"],
    [429, "rate-limited"],
    [503, "provider-unavailable"],
  ] as const)("classifies a non-JSON HTTP %s safely", async (status, code) => {
    expect(await fetchResponse(key, "text/html", status)).toMatchObject({
      ok: false,
      code,
    });
  });

  it("accepts the documented station maximum and partial endpoint timing", async () => {
    const station = (code: string, role: string) => ({
      station_code: code,
      station_name: "Synthetic Station",
      stop_type: role,
    });
    const data = {
      train_number: testRequest.trainNumber,
      train_name: "Synthetic Train",
      source_station_code: "AAA",
      destination_station_code: "BBB",
      journey_date: testRequest.originServiceDate,
      status: "COMPLETED",
      stations: [
        station("AAA", "ORIGIN"),
        ...Array.from({ length: 998 }, () => station("MID", "STOP")),
        station("BBB", "DESTINATION"),
      ],
    };
    const result = await railCoreProvider(
      mockableRailTransport(
        async () => Response.json({ success: true, data }),
        key,
      ),
    ).lookup(testRequest, signal());
    expect(result).toMatchObject({
      kind: "found",
      actualCompleteness: "unavailable",
      origin: { code: "AAA" },
      destination: { code: "BBB" },
    });
    expect(result).not.toHaveProperty("stations");
  });

  it("accepts maximum depth and rejects the next level and 16,000 levels before parsing", async () => {
    const nested = (depth: number) =>
      '{"success":true,"data":{"extra":' +
      "[".repeat(depth) +
      "0" +
      "]".repeat(depth) +
      "}}";
    expect(await fetchResponse(nested(railJsonLimits.depth - 2))).toMatchObject(
      { ok: true },
    );
    for (const level of [railJsonLimits.depth - 1, 16_000])
      expect(await fetchResponse(nested(level))).toEqual({
        ok: false,
        code: "invalid-response",
      });
  });

  it("rejects per-container and total complexity below the byte limit", async () => {
    const values = [
      Array(railJsonLimits.array + 1).fill(0),
      Object.fromEntries(
        Array.from({ length: railJsonLimits.object + 1 }, (_, i) => [
          "p" + i,
          i,
        ]),
      ),
      Array.from({ length: 500 }, () => Array(110).fill(0)),
    ];
    for (const extra of values)
      expect(
        await fetchResponse(JSON.stringify({ ...success, data: { extra } })),
      ).toEqual({ ok: false, code: "invalid-response" });
  });

  it("ignores braces, brackets and escaped quotes inside strings and rejects malformed JSON", async () => {
    const data = {
      train_number: "00123",
      note: 'quoted "value" \\ [[[[[[[[[[[[[[[[[[[{}]],,[]',
    };
    expect(withinRailJsonLimits(JSON.stringify(data))).toBe(true);
    expect(
      await fetchResponse(JSON.stringify({ success: true, data })),
    ).toEqual({ ok: true, data: { success: true, data } });
    expect(await fetchResponse('{"success":true,,}')).toEqual({
      ok: false,
      code: "invalid-response",
    });
  });

  it("enforces streamed byte limit before nested JSON inspection", async () => {
    let cancelled = false;
    const chunk = new TextEncoder().encode("[".repeat(300_000));
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(chunk);
      },
      cancel() {
        cancelled = true;
      },
    });
    const transport = mockableRailTransport(
      async () =>
        new Response(stream, {
          headers: { "Content-Type": "application/json" },
        }),
      key,
    );
    expect(await transport(endpoint, signal())).toEqual({
      ok: false,
      code: "invalid-response",
    });
    expect(cancelled).toBe(true);
  });
});

it("uses the fixed RailCore GET path and key header for live and schedule requests", async () => {
  const fetcher = vi.fn<typeof fetch>(
    async () => new Response(null, { status: 401 }),
  );
  const transport = mockableRailTransport(fetcher, key);
  const signal = new AbortController().signal;
  for (const requested of [endpoint, { train: endpoint.train }]) {
    expect(await transport(requested, signal)).toMatchObject({
      ok: false,
      code: "authentication",
    });
  }
  const options = expect.objectContaining({
    method: "GET",
    redirect: "error",
    credentials: "omit",
    headers: { Accept: "application/json", "X-RailCore-Key": key },
  });
  expect(fetcher).toHaveBeenNthCalledWith(
    1,
    "https://ir.railcore.tech/v1/trains/00123/live?date=2026-12-06",
    options,
  );
  expect(fetcher).toHaveBeenNthCalledWith(
    2,
    "https://ir.railcore.tech/v1/trains/00123/schedule",
    options,
  );
});

it("classifies nested upstream DNS and timeout errors without emitting exception text", async () => {
  const diagnose = vi.fn();
  const fetcher = vi.fn<typeof fetch>();
  const transport = mockableRailTransport(fetcher, key, diagnose);
  const signal = new AbortController().signal;
  for (const [code, category, result] of [
    ["ENOTFOUND", "dns", "offline"],
    ["UND_ERR_CONNECT_TIMEOUT", "timeout", "timeout"],
  ]) {
    fetcher.mockRejectedValueOnce(
      new TypeError("synthetic secret", {
        cause: Object.assign(new Error("synthetic private address"), { code }),
      }),
    );
    expect(await transport(endpoint, signal)).toEqual({
      ok: false,
      code: result,
    });
    expect(diagnose).toHaveBeenLastCalledWith(category);
  }
});
