import { createHash, timingSafeEqual } from "node:crypto";
import type { FastifyInstance } from "fastify";
import {
  gatewayPath,
  gatewayTokenPattern,
  trainLookupRequest,
  trainLookupResult,
} from "../../../../../shared/validations/train/online-lookup.js";
import { lookupServiceDeadlineMs } from "./lookup-service.js";
import { lookupError, type TrainLookupProvider } from "./provider.js";

export function registerPrivateTrainLookup(
  app: FastifyInstance,
  provider: TrainLookupProvider,
  tokenHash: Buffer,
  railCoreKey: string,
) {
  if (tokenHash.length !== 32) throw new Error("Invalid gateway token digest.");
  let pending = false;
  app.post(
    gatewayPath,
    {
      bodyLimit: 512,
      onRequest: async (request, reply) => {
        reply.header("Cache-Control", "no-store");
        const authorization = request.headers.authorization;
        const token = authorization?.startsWith("Bearer ")
          ? authorization.slice(7)
          : "";
        if (
          !gatewayTokenPattern.test(token) ||
          !timingSafeEqual(
            createHash("sha256").update(token).digest(),
            tokenHash,
          )
        )
          return reply.code(401).send(lookupError("authentication"));
        if (request.raw.url !== gatewayPath)
          return reply.code(400).send(lookupError("invalid-request"));
      },
    },
    async (request, reply) => {
      const input = trainLookupRequest.safeParse(request.body);
      if (!input.success)
        return reply.code(400).send(lookupError("invalid-request"));
      if (pending) return reply.code(429).send(lookupError("busy"));
      pending = true;
      const disconnected = new AbortController();
      const cancel = () => disconnected.abort();
      reply.raw.once("close", cancel);
      const deadline = AbortSignal.timeout(lookupServiceDeadlineMs + 1_000);
      const signal = AbortSignal.any([disconnected.signal, deadline]);
      try {
        const result = trainLookupResult.safeParse(
          await provider.lookup(input.data, signal),
        );
        if (disconnected.signal.aborted) return reply;
        if (deadline.aborted)
          return reply.code(504).send(lookupError("timeout"));
        if (
          !result.success ||
          JSON.stringify(result.data).includes(railCoreKey) ||
          (result.data.kind === "found" &&
            (result.data.trainNumber !== input.data.trainNumber ||
              result.data.originServiceDate !== input.data.originServiceDate))
        )
          return reply.send(lookupError("invalid-response"));
        return reply.send(result.data);
      } catch {
        if (disconnected.signal.aborted) return reply;
        if (deadline.aborted)
          return reply.code(504).send(lookupError("timeout"));
        return reply.send(lookupError("provider-unavailable"));
      } finally {
        pending = false;
        reply.raw.removeListener("close", cancel);
      }
    },
  );
}
