import { Buffer } from "node:buffer";
import { createApp } from "../../../backend/src/app.js";
import { parseEnvironment } from "../../../backend/src/config/environment.js";
import { webPrintSnapshot } from "../../../backend/src/modules/ot/printing/web-print-snapshot.js";
import { gatewayPath } from "../../../shared/validations/train/online-lookup.js";
import { registerHostedDocuments, type PdfStore } from "./documents.js";
import { hostedPdfOutput, type HostedRenderer } from "./pdf-output.js";
import {
  disabledHostedTrainLookup,
  type HostedTrainLookup,
} from "./train-lookup.js";
import { withRegisterState, type DatabasePool } from "./register-state.js";

const json = (status: number, code: string, message: string) =>
  Response.json(
    { error: { code, message } },
    { status, headers: { "Cache-Control": "private, no-store" } },
  );

export async function handleHostedApi(
  request: Request,
  user: { email?: string } | undefined,
  settings: { origin?: string; email?: string },
  dependencies: {
    pool: () => DatabasePool;
    blobs: () => PdfStore;
    renderPdf?: HostedRenderer;
    trainLookup?: HostedTrainLookup;
  },
) {
  const url = new URL(request.url);
  if (
    url.protocol !== "https:" ||
    url.origin !== settings.origin ||
    !settings.email ||
    user?.email !== settings.email
  )
    return json(403, "FORBIDDEN", "Access denied.");
  if (!/^\/api(?:\/|$)/.test(url.pathname))
    return json(404, "NOT_FOUND", "Route not found.");

  const method = request.method;
  if (!["GET", "HEAD", "POST", "PATCH", "DELETE"].includes(method))
    return json(405, "REQUEST_ERROR", "Method not allowed.");
  const write = method !== "GET" && method !== "HEAD";
  if (write && request.headers.get("Origin") !== settings.origin)
    return json(403, "FORBIDDEN", "Access denied.");
  if (
    ["cross-site", "same-site"].includes(
      request.headers.get("sec-fetch-site") ?? "",
    )
  )
    return json(403, "FORBIDDEN", "Access denied.");

  const contentType = request.headers.get("content-type");
  if (
    request.body &&
    contentType?.split(";")[0]?.trim().toLowerCase() !== "application/json"
  )
    return json(415, "REQUEST_ERROR", "Expected JSON.");
  if ([gatewayPath, gatewayPath + "/capability"].includes(url.pathname))
    return (dependencies.trainLookup ?? disabledHostedTrainLookup)(request);

  try {
    const body = request.body
      ? Buffer.from(await request.arrayBuffer())
      : undefined;
    if (body && body.length > 256_000)
      return json(413, "REQUEST_ERROR", "Request exceeds the supported size.");
    const pool = dependencies.pool();
    const pdfRoute = /^\/api\/ot\/registers\/([1-9]\d*)\/web-pdf$/.exec(
      url.pathname,
    );
    if (method === "POST" && pdfRoute) {
      const response = await hostedPdfOutput(
        Number(pdfRoute[1]),
        body,
        pool,
        dependencies.blobs,
        dependencies.renderPdf,
        request.signal,
      );
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    }
    return await withRegisterState(pool, write, async (database) => {
      const app = createApp(parseEnvironment({ NODE_ENV: "test" }), {
        connection: database,
      });
      registerHostedDocuments(app, pool, dependencies.blobs);
      app.get<{ Params: { id: string } }>(
        "/api/ot/registers/:id/web-print-snapshot",
        (input, reply) => {
          const id = Number(input.params.id);
          if (!/^[1-9]\d*$/.test(input.params.id) || !Number.isSafeInteger(id))
            return reply.code(400).send();
          return webPrintSnapshot(database, id);
        },
      );
      try {
        const response = await app.inject({
          method: method as "GET" | "HEAD" | "POST" | "PATCH" | "DELETE",
          url: url.pathname + url.search,
          headers: contentType ? { "content-type": contentType } : {},
          ...(body && { payload: body }),
        });
        const headers = new Headers({
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
          "Cross-Origin-Resource-Policy": "same-origin",
        });
        for (const name of [
          "content-type",
          "content-disposition",
          "location",
        ]) {
          const value = response.headers[name];
          if (typeof value === "string") headers.set(name, value);
        }
        return {
          value: new Response(
            method === "HEAD" || [204, 304].includes(response.statusCode)
              ? null
              : new Uint8Array(response.rawPayload),
            { status: response.statusCode, headers },
          ),
          persist: response.statusCode < 400 && write,
        };
      } finally {
        await app.close();
      }
    });
  } catch {
    return json(503, "HOSTED_UNAVAILABLE", "Hosted storage is unavailable.");
  }
}
