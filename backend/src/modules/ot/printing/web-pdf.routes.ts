import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { FastifyInstance } from "fastify";
import { storePortablePdf } from "../../../electron/printing/pdf-storage.js";
import { generateWebPdf, localChrome } from "./web-pdf-browser.js";
import { webPrintSnapshot } from "./web-print-snapshot.js";

export function registerWebPdfRoute(
  server: FastifyInstance,
  workspace: string,
  port: number,
  database: DatabaseSync,
) {
  const origin = `http://127.0.0.1:${port}`;
  let busy = false;
  const idFor = (id: string) =>
    /^[1-9]\d{0,15}$/.test(id) && Number.isSafeInteger(Number(id))
      ? Number(id)
      : undefined;

  server.get<{ Params: { id: string } }>(
    "/api/ot/registers/:id/web-print-snapshot",
    (request, reply) => {
      reply
        .header("Cache-Control", "no-store")
        .header("Cross-Origin-Resource-Policy", "same-origin");
      if (
        ["cross-site", "same-site"].includes(
          request.headers["sec-fetch-site"] ?? "",
        )
      )
        return reply.code(403).send();
      const id = idFor(request.params.id);
      if (!id) return reply.code(400).send();
      return webPrintSnapshot(database, id);
    },
  );

  server.post<{ Params: { id: string }; Body: { fingerprint?: unknown } }>(
    "/api/ot/registers/:id/web-pdf",
    { bodyLimit: 256 },
    async (request, reply) => {
      reply.header("Cache-Control", "no-store");
      if (
        request.headers.origin !== origin &&
        request.headers.origin !== `http://localhost:${port}`
      )
        return reply.code(403).send();
      const id = idFor(request.params.id);
      const expected = request.body?.fingerprint;
      if (
        !id ||
        typeof expected !== "string" ||
        !/^[0-9a-f]{64}$/.test(expected)
      )
        return reply.code(400).send();
      const { snapshot, fingerprint } = webPrintSnapshot(database, id);
      if (fingerprint !== expected) return reply.code(412).send();
      const chrome = localChrome();
      if (!chrome) return reply.code(503).send();
      if (busy) return reply.code(409).send();

      const controller = new AbortController();
      const cancel = () => controller.abort();
      reply.raw.once("close", cancel);
      busy = true;
      try {
        const { pdf, pages } = await generateWebPdf(
          chrome,
          `${origin}/?otta-print=${id}&snapshot=${fingerprint}`,
          controller.signal,
        );
        const current = () =>
          webPrintSnapshot(database, id).fingerprint === fingerprint;
        const file = await storePortablePdf(
          workspace,
          snapshot.record,
          pdf,
          async () => current(),
          controller.signal,
          "Saved Register",
          database
            .prepare("SELECT filename FROM printed_documents")
            .all()
            .map(({ filename }) => String(filename)),
        );
        if (!file) {
          if (!controller.signal.aborted) return reply.code(412).send();
          return;
        }
        const { from, to } = snapshot.record.period;
        try {
          database
            .prepare(
              `INSERT INTO printed_documents
            (register_id, period_from, period_to, filename, relative_path,
            generated_at, page_count, size_bytes, sha256, snapshot_fingerprint)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            )
            .run(
              id,
              from,
              to,
              file.filename,
              file.relativePath,
              new Date().toISOString(),
              pages,
              pdf.length,
              createHash("sha256").update(pdf).digest("hex"),
              fingerprint,
            );
        } catch {
          reply.header("X-OTTA-History", "unindexed");
        }
        return reply
          .type("application/pdf")
          .header(
            "Content-Disposition",
            `attachment; filename="${file.filename}"`,
          )
          .send(pdf);
      } catch {
        if (!controller.signal.aborted) {
          const stale = (() => {
            try {
              return webPrintSnapshot(database, id).fingerprint !== fingerprint;
            } catch {
              return true;
            }
          })();
          return reply.code(stale ? 412 : 422).send();
        }
      } finally {
        reply.raw.off("close", cancel);
        busy = false;
      }
    },
  );
}
