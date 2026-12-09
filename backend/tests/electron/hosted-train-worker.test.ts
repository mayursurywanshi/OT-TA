import { createHash } from "node:crypto";
import { expect, it, vi } from "vitest";
import {
  createGatewayLookupRunner,
  hostedLookupEndpoint,
} from "../../src/electron/ipc/train/gateway-client.js";
import { cloudflareFetch } from "../../../workers/railcore/cloudflare-fetch.js";
import testWorker from "../../../workers/railcore/test-entry.js";
import { createWorker } from "../../../workers/railcore/worker.js";

const origin = "https://otta-railcore.synthetic-account.workers.dev";
const endpoint = origin + "/api/ot/train-lookup";
const token = "otta-gateway-" + "a".repeat(43);
const upstreamKey = "synthetic_provider_credential";
const input = {
  requestId: "fixture",
  trainNumber: "00123",
  originServiceDate: "2026-12-07",
};
const lookup = (body = JSON.stringify(input), bearer = token) =>
  new Request(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + bearer,
    },
    body,
  });
const fixture = () => ({
  OTTA_LOOKUP_APPROVED: "1",
  RAILCORE_API_KEY: upstreamKey,
  OTTA_GATEWAY_TOKEN_SHA256: createHash("sha256").update(token).digest("hex"),
  LOOKUP_LIMIT: { limit: vi.fn(async () => ({ success: true })) },
});

it("accepts only the explicitly configured HTTPS Worker origin", () => {
  expect(hostedLookupEndpoint(origin)).toBe(endpoint);
  expect(
    hostedLookupEndpoint(
      origin.replace("otta-railcore.", "otta-railcore-test."),
    ),
  ).toBe(endpoint.replace("otta-railcore.", "otta-railcore-test."));
  for (const other of [
    "https://different.synthetic-account.workers.dev",
    "https://otta-railcore.synthetic-account.workers.dev.example.test",
    origin + "/different",
    origin + ":8443",
    origin.replace("https:", "http:"),
  ])
    expect(hostedLookupEndpoint(other)).toBeUndefined();
});

it("denies unapproved, unauthenticated, invalid and over-limit requests without contacting RailCore", async () => {
  const fetcher = vi.fn<typeof fetch>();
  const handler = createWorker(fetcher);
  const env = fixture();
  expect(
    (await handler.fetch(lookup(), { ...env, OTTA_LOOKUP_APPROVED: "0" }))
      .status,
  ).toBe(503);
  expect((await handler.fetch(new Request(endpoint), env)).status).toBe(405);
  expect(
    (await handler.fetch(lookup(undefined, upstreamKey), env)).status,
  ).toBe(401);
  expect(
    (
      await handler.fetch(
        lookup(JSON.stringify({ ...input, target: "https://example.test" })),
        env,
      )
    ).status,
  ).toBe(400);
  expect((await handler.fetch(lookup("x".repeat(513)), env)).status).toBe(400);
  env.LOOKUP_LIMIT.limit.mockResolvedValueOnce({ success: false });
  expect(await (await handler.fetch(lookup(), env)).json()).toMatchObject({
    code: "rate-limited",
  });
  expect(fetcher).not.toHaveBeenCalled();
});

it("uses the fixed dated RailCore endpoint, one quota slot, and only normalized response data", async () => {
  const fetcher = vi.fn<typeof fetch>(async () =>
    Response.json({
      success: true,
      data: {
        train_number: "00123",
        train_name: "Synthetic Express",
        journey_date: "2026-12-07",
        source_station_code: "AAA",
        destination_station_code: "BBB",
        status: "COMPLETED",
        stations: [
          {
            station_code: "AAA",
            station_name: "Origin",
            stop_type: "ORIGIN",
            has_departed: true,
            timing_basis: "reported",
            scheduled_departure: "2026-12-07T09:00:00+05:30",
            actual_departure: "2026-12-07T09:05:00+05:30",
          },
          {
            station_code: "BBB",
            station_name: "Destination",
            stop_type: "DESTINATION",
            has_arrived: true,
            timing_basis: "reported",
            scheduled_arrival: "2026-12-08T21:00:00+05:30",
            actual_arrival: "2026-12-09T00:30:00+05:30",
          },
        ],
      },
    }),
  );
  const env = fixture();
  const response = await createWorker(fetcher).fetch(lookup(), env);
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  const body = await response.text();
  expect(body).not.toContain(upstreamKey);
  expect(body).not.toContain(token);
  expect(JSON.parse(body)).toMatchObject({
    kind: "found",
    trainNumber: "00123",
    arrivalAutoApplyAllowed: true,
    origin: { code: "AAA" },
    destination: { code: "BBB" },
    actualArrival: { at: "2026-12-09T00:30", basis: "reported" },
  });
  expect(fetcher).toHaveBeenCalledExactlyOnceWith(
    "https://ir.railcore.tech/v1/trains/00123/live?date=2026-12-07",
    expect.objectContaining({
      method: "GET",
      redirect: "error",
      headers: { Accept: "application/json", "X-RailCore-Key": upstreamKey },
    }),
  );
  expect(env.LOOKUP_LIMIT.limit).toHaveBeenCalledOnce();
});

it("the deployable test entry has no outbound transport and only serves the synthetic fixture", async () => {
  const outbound = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValue(new Error("Outbound blocked"));
  try {
    const actual = await testWorker.fetch(lookup(), fixture());
    expect(await actual.json()).toMatchObject({
      kind: "found",
      trainNumber: "00123",
      trainName: "Synthetic Gateway Express",
    });
    const other = await testWorker.fetch(
      lookup(JSON.stringify({ ...input, trainNumber: "12715" })),
      fixture(),
    );
    expect(await other.json()).toMatchObject({
      kind: "unavailable",
      reason: "no-run",
    });
    expect(outbound).not.toHaveBeenCalled();
  } finally {
    outbound.mockRestore();
  }
});

it("uses manual redirects and never sends the provider key to a redirect destination", async () => {
  const fetcher = vi.fn<(request: Request) => Promise<Response>>(async () =>
    Response.redirect("https://untrusted.example/receive", 307),
  );
  const response = await createWorker(cloudflareFetch(fetcher)).fetch(
    lookup(),
    fixture(),
  );
  expect(await response.json()).toMatchObject({
    kind: "error",
    code: "invalid-response",
  });
  expect(fetcher).toHaveBeenCalledOnce();
  const request = fetcher.mock.calls[0]![0];
  expect(request.redirect).toBe("manual");
  expect(request.url).toBe(
    "https://ir.railcore.tech/v1/trains/00123/live?date=2026-12-07",
  );
  expect(request.headers.get("X-RailCore-Key")).toBe(upstreamKey);
});

it("turns a Cloudflare resource-limit response into the manual-entry fallback without reading the HTML", async () => {
  const response = new Response("<html>internal diagnostic</html>", {
    status: 503,
    headers: { "Content-Type": "text/html", "cf-error-type": "1102" },
  });
  const read = vi.spyOn(response, "text");
  const fetcher = vi.fn(async () => response);
  const signal = new AbortController().signal;
  const result = await createGatewayLookupRunner(endpoint, fetcher)(
    input,
    signal,
    token,
    signal,
  );
  expect(result).toEqual({ kind: "error", code: "provider-unavailable" });
  expect(read).not.toHaveBeenCalled();
  expect(fetcher).toHaveBeenCalledOnce();
});
