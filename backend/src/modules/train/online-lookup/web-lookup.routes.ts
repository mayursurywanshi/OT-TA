import {
  constants,
  openSync,
  fstatSync,
  lstatSync,
  readSync,
  closeSync,
} from "node:fs";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import {
  gatewayPath,
  gatewayTokenPattern,
  trainLookupRequest,
} from "../../../../../shared/validations/train/online-lookup.js";
import {
  createGatewayLookupRunner,
  hostedLookupEndpoint,
} from "../../../electron/ipc/train/gateway-client.js";
import { personalGatewayOrigin } from "../../../electron/ipc/train/online-lookup.credential.js";
import { lookupError } from "./provider.js";

function readWebToken(workspace: string) {
  let file: number | undefined;
  try {
    const path = join(workspace, "web-lookup.key");
    const entry = lstatSync(path);
    if (!entry.isFile()) return;
    file = openSync(
      path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    const stat = fstatSync(file);
    if (
      !stat.isFile() ||
      stat.nlink !== 1 ||
      stat.dev !== entry.dev ||
      stat.ino !== entry.ino ||
      stat.size > 128 ||
      (process.platform !== "win32" && (stat.mode & 0o077) !== 0)
    )
      return;
    const bytes = Buffer.alloc(129);
    const size = readSync(file, bytes);
    if (size > 128) return;
    const token = bytes.toString("utf8", 0, size).trim();
    return gatewayTokenPattern.test(token) ? token : undefined;
  } catch {
    // Missing and unsafe configuration both leave manual entry available.
    return;
  } finally {
    if (file !== undefined) closeSync(file);
  }
}

export function registerWebLookupRoutes(
  server: FastifyInstance,
  workspace: string,
  port: number,
) {
  const token = readWebToken(workspace);
  const endpoint = hostedLookupEndpoint(personalGatewayOrigin);
  const run =
    token && endpoint ? createGatewayLookupRunner(endpoint, fetch) : undefined;
  const origins = new Set([
    `http://127.0.0.1:${port}`,
    `http://localhost:${port}`,
  ]);
  let busy = false;

  server.get(gatewayPath + "/capability", (_request, reply) => {
    reply.header("Cache-Control", "no-store");
    return { available: Boolean(run), configured: Boolean(run) };
  });

  server.post(gatewayPath, { bodyLimit: 512 }, async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    if (!origins.has(request.headers.origin ?? "")) {
      return reply.code(403).send(lookupError("permission"));
    }
    const parsed = trainLookupRequest.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send(lookupError("invalid-request"));
    }
    if (!run || !token) return lookupError("disabled");
    if (busy) return lookupError("busy");

    const controller = new AbortController();
    const close = () => controller.abort();
    reply.raw.once("close", close);
    busy = true;
    try {
      const result = await run(
        parsed.data,
        controller.signal,
        token,
        controller.signal,
      );
      if (
        (result.kind === "found" &&
          (result.trainNumber !== parsed.data.trainNumber ||
            result.originServiceDate !== parsed.data.originServiceDate)) ||
        JSON.stringify(result).includes(token)
      )
        return lookupError("invalid-response");
      return result;
    } finally {
      busy = false;
      reply.raw.off("close", close);
    }
  });
}
