import { createHash, randomUUID } from "node:crypto";
import { RegisterError } from "../../../backend/src/modules/ot/common/ot.errors.js";
import { z } from "zod";
import type { FastifyInstance } from "fastify";
import { pdfFilename } from "../../../backend/src/electron/printing/pdf-storage.js";
import { webPrintSnapshot } from "../../../backend/src/modules/ot/printing/web-print-snapshot.js";
import { withRegisterState, type DatabasePool } from "./register-state.js";

export interface PdfStore {
  set(
    id: string,
    value: ArrayBuffer,
    options: { onlyIfNew: true },
  ): Promise<{ modified: boolean }>;
  get(
    id: string,
    options: { type: "arrayBuffer" },
  ): Promise<ArrayBuffer | null>;
}

const maxPdf = 4_500_000;
const digest = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");
const validPdf = (bytes: Buffer) =>
  bytes.length >= 100 &&
  bytes.length <= maxPdf &&
  bytes.toString("latin1", 0, 5) === "%PDF-" &&
  /%%EOF\s*$/.test(bytes.subarray(-256).toString("latin1"));

export class PreviewChanged extends Error {
  constructor() {
    super("Preview changed.");
  }
}

function checkedSnapshot(
  db: Parameters<typeof webPrintSnapshot>[0],
  id: number,
  fingerprint: string,
) {
  try {
    const snapshot = webPrintSnapshot(db, id);
    if (snapshot.fingerprint !== fingerprint) throw new PreviewChanged();
    return snapshot;
  } catch (error) {
    if (error instanceof RegisterError && error.statusCode === 404)
      throw new PreviewChanged();
    throw error;
  }
}

// Reserved documents stay invisible until their bytes have been stored and the
// original snapshot is rechecked. There is deliberately no browser upload route.
export async function storeGeneratedPdf(
  pool: DatabasePool,
  store: PdfStore,
  registerId: number,
  fingerprint: string,
  bytes: Uint8Array,
  pages: number,
) {
  const pdf = Buffer.from(bytes);
  if (!validPdf(pdf) || !Number.isSafeInteger(pages) || pages <= 0)
    throw Error("Invalid generated PDF.");

  const documentId = randomUUID();
  const filename = await withRegisterState(pool, true, async (db, client) => {
    const current = checkedSnapshot(db, registerId, fingerprint);
    const { record } = current.snapshot;
    const { from, to } = record.period;
    const {
      rows: [copy],
    } = await client.query(
      `SELECT (COALESCE(MAX(copy_number), 0) + 1)::int AS number
         FROM otta_hosted.documents
        WHERE register_id = $1 AND period_from = $2 AND period_to = $3`,
      [registerId, from, to],
    );
    const copyNumber = Number(copy?.number);
    const name = pdfFilename(record, copyNumber);
    await client.query(
      `INSERT INTO otta_hosted.documents
        (id, register_id, period_from, period_to, copy_number, filename, page_count, size_bytes, sha256, snapshot_fingerprint)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        documentId,
        registerId,
        from,
        to,
        copyNumber,
        name,
        pages,
        pdf.length,
        digest(pdf),
        fingerprint,
      ],
    );
    return { value: name };
  });

  const { modified } = await store.set(
    documentId,
    Uint8Array.from(pdf).buffer,
    { onlyIfNew: true },
  );
  if (!modified) throw Error("Hosted PDF key already exists.");

  await withRegisterState(pool, true, async (db, client) => {
    checkedSnapshot(db, registerId, fingerprint);
    await client.query(
      "UPDATE otta_hosted.documents SET ready = true WHERE id = $1",
      [documentId],
    );
    return { value: undefined };
  });
  return { id: documentId, filename };
}

const fields = `id, filename, register_id AS "registerId",
  period_from::text AS "from", period_to::text AS "to",
  generated_at AS "generatedAt", page_count AS pages, size_bytes AS bytes, sha256`;
const filters = z.strictObject({
  search: z.string().trim().max(100).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
});
const docId = z.uuid();

async function readPdf(store: PdfStore, doc: Record<string, unknown>) {
  const stored = await store.get(String(doc.id), { type: "arrayBuffer" });
  if (!stored) return { integrity: "missing" };
  if (stored.byteLength !== doc.bytes || stored.byteLength > maxPdf)
    return { integrity: "modified" };
  const pdf = Buffer.from(stored);
  if (!validPdf(pdf) || digest(pdf) !== doc.sha256)
    return { integrity: "modified" };
  return { integrity: "verified", pdf };
}

export function registerHostedDocuments(
  app: FastifyInstance,
  pool: DatabasePool,
  getStore: () => PdfStore,
) {
  const endpoint = "/api/ot/web-documents";
  app.get(endpoint, async (request, reply) => {
    const parsed = filters.safeParse(request.query);
    if (
      !parsed.success ||
      (parsed.data.from && parsed.data.to && parsed.data.from > parsed.data.to)
    )
      return reply.code(400).send();
    const { from, to, search, page } = parsed.data;
    const values = [from ?? null, to ?? null, search ?? ""];
    const criteria = `FROM otta_hosted.documents
       WHERE ready AND ($1::date IS NULL OR period_to >= $1)
         AND ($2::date IS NULL OR period_from <= $2)
         AND strpos(lower(concat_ws(' ', filename, register_id, period_from, period_to)), lower($3::text)) > 0`;
    const {
      rows: [count],
    } = await pool.query("SELECT count(*) AS count " + criteria, values);
    const pages = Math.max(1, Math.ceil(Number(count?.count ?? 0) / 25));
    const { rows } = await pool.query(
      `SELECT ${fields} ${criteria} ORDER BY generated_at DESC, id LIMIT 25 OFFSET $4`,
      [...values, (Math.min(page, pages) - 1) * 25],
    );
    const items = [];
    const store = getStore();
    for (const { sha256, ...item } of rows) {
      const checked = await readPdf(store, { ...item, sha256 }).catch(() => ({
        integrity: "unavailable",
      }));
      items.push({ ...item, integrity: checked.integrity, legacy: false });
    }
    return { items, pages };
  });

  app.get(endpoint + "/review", async () => {
    const { rows } = await pool.query(
      "SELECT filename FROM otta_hosted.documents WHERE NOT ready ORDER BY generated_at LIMIT 100",
    );
    return {
      storage: "available",
      files: rows.map(({ filename }) => ({ filename, state: "unindexed" })),
    };
  });

  app.get<{ Params: { id: string }; Querystring: { download?: string } }>(
    endpoint + "/:id",
    async (request, reply) => {
      const id = docId.safeParse(request.params.id);
      if (!id.success) return reply.code(404).send();
      const {
        rows: [document],
      } = await pool.query(
        `SELECT ${fields} FROM otta_hosted.documents WHERE id = $1 AND ready`,
        [id.data],
      );
      if (!document) return reply.code(404).send();
      const { pdf } = await readPdf(getStore(), document);
      if (!pdf) return reply.code(404).send();
      return reply
        .type("application/pdf")
        .header(
          "Content-Disposition",
          `${request.query.download === "1" ? "attachment" : "inline"}; filename="${document.filename}"`,
        )
        .send(pdf);
    },
  );
}
