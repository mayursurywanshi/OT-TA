import assert from "node:assert/strict";
import { test } from "node:test";
import { handleHostedApi } from "../backend/api.js";
import { createHostedTrainLookup } from "../backend/train-lookup.js";
import { personalGatewayOrigin } from "../../../backend/src/electron/ipc/train/online-lookup.credential.js";
import { gatewayPath } from "../../../shared/validations/train/online-lookup.js";

const origin = "https://hosted-test.example.invalid";
const user = { email: "sole-user@example.invalid" };
const site = { origin, email: user.email };
const token = "otta-gateway-" + "a".repeat(43);
const input = {
  trainNumber: "00042",
  originServiceDate: "2026-12-03",
  requestId: "synthetic",
};
const enabled = { enabled: "true", origin: personalGatewayOrigin, token };

const train = {
  ...{
    trainNumber: input.trainNumber,
    originServiceDate: input.originServiceDate,
  },
  kind: "found",
  trainName: "Synthetic Express",
  origin: { role: "origin", code: "AAA", name: "Synthetic origin" },
  destination: {
    role: "destination",
    code: "BBB",
    name: "Synthetic destination",
  },
  scheduledDeparture: { at: "2026-12-03T09:30", basis: "dated-schedule" },
  actualDeparture: { at: "2026-12-03T09:35", basis: "reported" },
  scheduledArrival: { at: "2026-12-05T10:20", basis: "dated-schedule" },
  actualArrival: { at: "2026-12-05T10:36", basis: "reported" },
  status: "completed",
  actualCompleteness: "complete",
  provider: "railcore",
  retrievedAt: "2026-12-05T07:00:00Z",
  arrivalBoundaryReviewRequired: false,
  arrivalDateReviewRequired: false,
  arrivalAutoApplyAllowed: true,
  arrivalDelay: null,
};

const deps = (trainLookup: ReturnType<typeof createHostedTrainLookup>) => ({
  trainLookup,
  pool(): never {
    throw Error("Train lookup must not touch PostgreSQL.");
  },
  blobs(): never {
    throw Error("Train lookup must not touch Blobs.");
  },
});
const lookup = (
  body = JSON.stringify(input),
  requestOrigin = origin,
  signal?: AbortSignal,
) =>
  new Request(origin + gatewayPath, {
    method: "POST",
    body,
    headers: { Origin: requestOrigin, "Content-Type": "application/json" },
    signal,
  });

test("requires Netlify identity and same-origin access before reading the gateway settings", async () => {
  const handler = createHostedTrainLookup(() => {
    throw Error("Unexpected config read.");
  });
  assert.equal(
    (await handleHostedApi(lookup(), undefined, site, deps(handler))).status,
    403,
  );
  assert.equal(
    (
      await handleHostedApi(
        lookup(),
        { email: "other@example.invalid" },
        site,
        deps(handler),
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await handleHostedApi(
        lookup(undefined, "https://other.example.invalid"),
        user,
        site,
        deps(handler),
      )
    ).status,
    403,
  );
});

test("fails closed for disabled, invalid or non-production gateway configuration", async () => {
  for (const config of [
    { ...enabled, enabled: "false" },
    { ...enabled, origin: "https://otta-railcore-test.ot-ta.workers.dev" },
    { ...enabled, token: "invalid" },
  ]) {
    const dependency = deps(
      createHostedTrainLookup(
        () => config,
        async () => {
          assert.fail("Unexpected outbound request.");
        },
      ),
    );
    const capability = await handleHostedApi(
      new Request(origin + gatewayPath + "/capability"),
      user,
      site,
      dependency,
    );
    assert.deepEqual(await capability.json(), {
      available: false,
      configured: false,
    });
    assert.deepEqual(
      await (await handleHostedApi(lookup(), user, site, dependency)).json(),
      { kind: "error", code: "disabled" },
    );
  }
});

test("forwards only the chosen dynamic train and date using server-only credentials", async () => {
  let calls = 0;
  const dependency = deps(
    createHostedTrainLookup(
      () => enabled,
      async (url, options) => {
        calls++;
        assert.equal(url, personalGatewayOrigin + gatewayPath);
        assert.equal(options?.method, "POST");
        assert.equal(options?.redirect, "error");
        assert.equal(
          new Headers(options?.headers).get("Authorization"),
          "Bearer " + token,
        );
        const selected = JSON.parse(String(options?.body));
        assert.deepEqual(
          selected,
          calls === 1
            ? input
            : {
                ...input,
                trainNumber: "00099",
                originServiceDate: "2026-12-04",
              },
        );
        return Response.json({
          ...train,
          trainNumber: selected.trainNumber,
          originServiceDate: selected.originServiceDate,
          ...(calls === 2
            ? {
                actualArrival: null,
                actualCompleteness: "partial",
                arrivalAutoApplyAllowed: false,
              }
            : {}),
        });
      },
    ),
  );
  const capability = await handleHostedApi(
    new Request(origin + gatewayPath + "/capability"),
    user,
    site,
    dependency,
  );
  assert.deepEqual(await capability.json(), {
    available: true,
    configured: true,
  });
  assert.equal(capability.headers.get("Cache-Control"), "private, no-store");
  const complete = await handleHostedApi(lookup(), user, site, dependency);
  const body = await complete.text();
  assert.equal(body.includes(token), false);
  assert.deepEqual(JSON.parse(body).actualArrival, train.actualArrival);
  assert.equal(complete.headers.has("Authorization"), false);
  const partial = await handleHostedApi(
    lookup(
      JSON.stringify({
        ...input,
        trainNumber: "00099",
        originServiceDate: "2026-12-04",
      }),
    ),
    user,
    site,
    dependency,
  );
  assert.equal((await partial.json()).actualArrival, null);
  assert.equal(calls, 2);
});

test("rejects malformed requests, wrong runs and echoed secrets and preserves sanitized errors", async () => {
  const config = (reply: Response) =>
    deps(
      createHostedTrainLookup(
        () => enabled,
        async () => reply,
      ),
    );
  const never = deps(
    createHostedTrainLookup(
      () => enabled,
      async () => {
        assert.fail("Unexpected outbound request.");
      },
    ),
  );
  assert.equal(
    (await handleHostedApi(lookup("{"), user, site, never)).status,
    400,
  );
  assert.equal(
    (await handleHostedApi(lookup(" ".repeat(513)), user, site, never)).status,
    413,
  );
  for (const result of [
    { ...train, trainName: token },
    { ...train, trainNumber: "00099" },
    { ...train, originServiceDate: "2026-12-04" },
  ]) {
    assert.deepEqual(
      await (
        await handleHostedApi(
          lookup(),
          user,
          site,
          config(Response.json(result)),
        )
      ).json(),
      { kind: "error", code: "invalid-response" },
    );
  }
  const limit = new Response("synthetic upstream error", {
    status: 503,
    headers: { "cf-error-type": "1102" },
  });
  assert.deepEqual(
    await (await handleHostedApi(lookup(), user, site, config(limit))).json(),
    {
      kind: "error",
      code: "provider-unavailable",
    },
  );
});

test("cancels a pending lookup and rejects a competing request", async () => {
  let entered!: () => void;
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const dependency = deps(
    createHostedTrainLookup(
      () => enabled,
      async (_url, options) => {
        entered();
        return new Promise<Response>((_resolve, reject) => {
          options?.signal?.addEventListener(
            "abort",
            () => reject(Error("Synthetic abort")),
            { once: true },
          );
        });
      },
    ),
  );
  const abort = new AbortController();
  const pending = handleHostedApi(
    lookup(undefined, origin, abort.signal),
    user,
    site,
    dependency,
  );
  await started;
  assert.deepEqual(
    await (await handleHostedApi(lookup(), user, site, dependency)).json(),
    { kind: "error", code: "busy" },
  );
  abort.abort();
  assert.deepEqual(await (await pending).json(), {
    kind: "error",
    code: "cancelled",
  });
});
