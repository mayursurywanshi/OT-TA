import { createHash } from "node:crypto";
import Fastify from "fastify";
import { expect, it, vi } from "vitest";
import {
  createGatewayLookupRunner,
  privateLookupEndpoint,
} from "../../src/electron/ipc/train/gateway-client.js";
import { registerPrivateTrainLookup } from "../../src/modules/train/online-lookup/private-gateway.js";

const token = "otta-gateway-" + "a".repeat(43);
const key = "synthetic_provider_key_only";
const input = {
  requestId: "test-request",
  trainNumber: "00123",
  originServiceDate: "2026-12-08",
};
const path = "/api/ot/train-lookup";
const endpoint = "https://192.168.1.23:8443" + path;
const status = { kind: "unavailable", reason: "no-historical-data" } as const;

it("accepts only an explicit private HTTPS origin", () => {
  expect(privateLookupEndpoint("https://192.168.1.23:8443")).toBe(endpoint);
  for (const origin of [
    undefined,
    "http://192.168.1.23",
    "https://192.168.1.23/path",
    "https://user:secret@192.168.1.23",
    "https://192.168.1.23?key=synthetic",
    "https://8.8.8.8",
    "https://example.com",
  ])
    expect(privateLookupEndpoint(origin)).toBeUndefined();
});

it("accepts only authenticated, bounded train requests with the fixed route", async () => {
  const app = Fastify({ logger: false });
  const lookup = vi.fn(async () => status);
  registerPrivateTrainLookup(
    app,
    { lookup },
    createHash("sha256").update(token).digest(),
    key,
  );
  try {
    const send = (url: string, payload: object, bearer?: string) =>
      app.inject({
        method: "POST",
        url,
        payload,
        headers: bearer ? { authorization: "Bearer " + bearer } : {},
      });
    expect((await send(path, input)).statusCode).toBe(401);
    expect((await send(path, input, key)).statusCode).toBe(401);
    expect(
      (await send(path + "?url=https://example.com", input, token)).statusCode,
    ).toBe(400);
    expect(
      (await send(path, { ...input, url: "https://example.com" }, token))
        .statusCode,
    ).toBe(400);
    expect(
      (await send(path, { ...input, requestId: "a".repeat(600) }, token))
        .statusCode,
    ).toBe(413);
    expect(lookup).not.toHaveBeenCalled();
    const result = await send(path, input, token);
    expect(result.json()).toEqual(status);
    expect(result.headers["cache-control"]).toBe("no-store");
    expect(result.body).not.toContain(key);
    expect(lookup).toHaveBeenCalledOnce();
    expect(lookup.mock.calls).toHaveLength(1);
  } finally {
    await app.close();
  }
});

it("sends the session token only to the fixed gateway and rejects a provider key or oversized response", async () => {
  const transport = vi.fn<typeof fetch>(async () => Response.json(status));
  const run = createGatewayLookupRunner(endpoint, transport);
  const signal = new AbortController().signal;
  expect(await run(input, signal, key, signal)).toMatchObject({
    code: "credential-unavailable",
  });
  expect(transport).not.toHaveBeenCalled();
  expect(await run(input, signal, token, signal)).toEqual(status);
  expect(transport).toHaveBeenCalledWith(
    endpoint,
    expect.objectContaining({
      redirect: "error",
      credentials: "omit",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
      },
    }),
  );
  transport.mockResolvedValueOnce(
    new Response("a".repeat(20_000), {
      headers: { "Content-Type": "application/json" },
    }),
  );
  expect(await run(input, signal, token, signal)).toMatchObject({
    code: "invalid-response",
  });
});

it.each([
  ["ERR_CONNECTION_REFUSED", "offline", "refused"],
  ["ERR_NAME_NOT_RESOLVED", "offline", "dns"],
  ["ERR_TUNNEL_CONNECTION_FAILED", "offline", "proxy"],
  ["ERR_CERT_AUTHORITY_INVALID", "offline", "tls"],
  ["ERR_CONNECTION_TIMED_OUT", "timeout", "timeout"],
  ["ERR_FAILED", "offline", "connection"],
])(
  "redacts Chromium %s into a fixed gateway diagnostic",
  async (error, code, reason) => {
    const transport = vi.fn<typeof fetch>(async () => {
      throw new Error(`net::${error} synthetic-password https://example.test/`);
    });
    const signal = new AbortController().signal;
    expect(
      await createGatewayLookupRunner(endpoint, transport)(
        input,
        signal,
        token,
        signal,
      ),
    ).toEqual({
      kind: "error",
      code,
      diagnostic: { hop: "gateway", reason },
    });
  },
);

it.each([
  [401, "authentication", "authentication"],
  [407, "offline", "proxy"],
  [504, "timeout", "timeout"],
  [502, "provider-unavailable", "http"],
])(
  "keeps gateway HTTP %s separate from provider results",
  async (statusCode, code, reason) => {
    const transport = vi.fn<typeof fetch>(
      async () =>
        new Response("synthetic-private-error", { status: statusCode }),
    );
    const signal = new AbortController().signal;
    expect(
      await createGatewayLookupRunner(endpoint, transport)(
        input,
        signal,
        token,
        signal,
      ),
    ).toEqual({
      kind: "error",
      code,
      diagnostic: {
        hop: "gateway",
        reason,
        ...(reason === "http" && { httpStatus: statusCode }),
      },
    });
  },
);

it("preserves provider authentication separately and treats a broken response stream as invalid", async () => {
  const transport = vi.fn<typeof fetch>(async () =>
    Response.json({ kind: "error", code: "authentication" }),
  );
  const signal = new AbortController().signal;
  const run = createGatewayLookupRunner(endpoint, transport);
  expect(await run(input, signal, token, signal)).toEqual({
    kind: "error",
    code: "authentication",
    diagnostic: { hop: "railcore", reason: "authentication" },
  });
  transport.mockResolvedValueOnce(
    new Response(
      new ReadableStream({
        start(controller) {
          controller.error(new Error("synthetic-private-details"));
        },
      }),
      { headers: { "content-type": "application/json" } },
    ),
  );
  expect(await run(input, signal, token, signal)).toEqual({
    kind: "error",
    code: "invalid-response",
    diagnostic: { hop: "gateway", reason: "response" },
  });
});
