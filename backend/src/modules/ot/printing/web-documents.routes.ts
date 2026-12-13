import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, readdir, realpath } from "node:fs/promises";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type {
  DocumentIntegrity,
  DocumentReview,
  PrintedDocument,
} from "../../../../../shared/types/ipc/printed-documents.js";

const endpoint = "/api/ot/web-documents";
const legacyName =
  /^OT-Register-([1-9]\d{0,15})-[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}\.pdf$/;
const indexedName =
  /^OT_\d{4}-\d{2}-\d{2}_to_\d{4}-\d{2}-\d{2}_R\d{3,16}(?:_\d{3,16})?\.pdf$/;
const temporaryName = /^\.otta-pdf-[a-f0-9-]{36}\.tmp$/;
const maxPdfSize = 12_000_000;
const pageSize = 25;
const filters = z.strictObject({
  search: z.string().trim().max(100).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  page: z.coerce.number().int().min(1).max(Number.MAX_SAFE_INTEGER).optional(),
});
type Indexed = Omit<PrintedDocument, "id" | "integrity"> & {
  sha256: string;
  relativePath: string;
};
type ListingItem = {
  id: string;
  filename: string;
  registerId: number;
  generatedAt: string;
  bytes: number;
  from: string | null;
  to: string | null;
  pages: number | null;
  integrity: DocumentIntegrity;
  legacy: boolean;
};

async function statIfPresent(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT")
      return;
    throw error;
  }
}

export function registerWebDocumentRoutes(
  server: FastifyInstance,
  workspace: string,
  database: DatabaseSync,
) {
  const legacyDirectory = join(workspace, "printed-documents");
  const indexedDirectory = join(legacyDirectory, "OT");
  const fields = `filename, relative_path AS relativePath, register_id AS registerId, period_from AS 'from',
    period_to AS 'to', generated_at AS generatedAt, page_count AS pages, size_bytes AS bytes, sha256`;
  const all = database.prepare(`SELECT ${fields} FROM printed_documents`);
  const find = database.prepare(
    `SELECT ${fields} FROM printed_documents WHERE filename = ?`,
  );

  async function safeDirectory(directory: string) {
    const info = await statIfPresent(directory);
    if (!info) return false;
    if (!info.isDirectory() || (await realpath(directory)) !== directory)
      throw Error("Unsafe web document directory.");
    return true;
  }

  async function readDocument(
    filename: string,
    index?: Indexed,
  ): Promise<{ integrity: DocumentIntegrity; pdf?: Buffer }> {
    const savedDirectory = join(workspace, "Saved Register");
    const saved = index?.relativePath === `Saved Register/${filename}`;
    if (
      index &&
      !saved &&
      index.relativePath !== `printed-documents/OT/${filename}`
    )
      return { integrity: "unsafe" };
    const directory = index
      ? saved
        ? savedDirectory
        : indexedDirectory
      : legacyDirectory;
    if (!(index ? indexedName : legacyName).test(filename))
      return { integrity: "unsafe" };
    try {
      if (!(await safeDirectory(directory))) return { integrity: "missing" };
      const path = join(directory, filename);
      const entry = await statIfPresent(path);
      if (!entry) return { integrity: "missing" };
      if (
        !entry.isFile() ||
        entry.nlink !== 1 ||
        (await realpath(path)) !== path
      )
        return { integrity: "unsafe" };
      if (entry.size < (index?.bytes ?? 100))
        return { integrity: "incomplete" };
      if (entry.size > maxPdfSize || (index && entry.size !== index.bytes))
        return { integrity: "modified" };
      const file = await open(
        path,
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
      try {
        const stat = await file.stat();
        if (
          !stat.isFile() ||
          stat.nlink !== 1 ||
          stat.dev !== entry.dev ||
          stat.ino !== entry.ino ||
          stat.size !== entry.size
        )
          return { integrity: "unsafe" };
        const pdf = Buffer.alloc(stat.size);
        let offset = 0;
        while (offset < pdf.length) {
          const { bytesRead } = await file.read(
            pdf,
            offset,
            pdf.length - offset,
            offset,
          );
          if (!bytesRead) return { integrity: "incomplete" };
          offset += bytesRead;
        }
        const after = await statIfPresent(path);
        if (
          !after ||
          after.ino !== entry.ino ||
          after.dev !== entry.dev ||
          after.nlink !== 1 ||
          (await realpath(path)) !== path
        )
          return { integrity: "unsafe" };
        if (
          after.size !== entry.size ||
          pdf.toString("latin1", 0, 5) !== "%PDF-" ||
          !/%%EOF\s*$/.test(pdf.subarray(-256).toString("latin1")) ||
          (index &&
            createHash("sha256").update(pdf).digest("hex") !== index.sha256)
        )
          return { integrity: "modified" };
        return { integrity: "verified", pdf };
      } finally {
        await file.close();
      }
    } catch {
      return { integrity: "unavailable" };
    }
  }

  server.register(async (scope) => {
    scope.addHook("onRequest", async (request, reply) => {
      reply.header("Cache-Control", "no-store");
      reply.header("Cross-Origin-Resource-Policy", "same-origin");
      reply.header("X-Content-Type-Options", "nosniff");
      if (
        ["cross-site", "same-site"].includes(
          request.headers["sec-fetch-site"] ?? "",
        )
      )
        return reply.code(403).send();
    });

    scope.get(endpoint, async (request, reply) => {
      const parsed = filters.safeParse(request.query);
      if (
        !parsed.success ||
        (parsed.data.from &&
          parsed.data.to &&
          parsed.data.from > parsed.data.to)
      )
        return reply.code(400).send();
      const { search, from, to, page = 1 } = parsed.data;
      const indexed = new Map(
        (all.all() as unknown as Indexed[]).map((record) => [
          record.filename,
          record,
        ]),
      );
      const list: ListingItem[] = [...indexed.values()].map(
        ({ filename, registerId, generatedAt, bytes, from, to, pages }) => ({
          filename,
          registerId,
          generatedAt,
          bytes,
          from,
          to,
          pages,
          id: filename,
          integrity: "unavailable",
          legacy: false,
        }),
      );
      if (!from && !to && (await safeDirectory(legacyDirectory))) {
        for (const filename of await readdir(legacyDirectory)) {
          const match = legacyName.exec(filename);
          if (!match) continue;
          const stat = await statIfPresent(join(legacyDirectory, filename));
          if (!stat?.isFile() || stat.nlink !== 1) continue;
          list.push({
            id: filename,
            filename,
            registerId: Number(match[1]),
            generatedAt: stat.mtime.toISOString(),
            bytes: stat.size,
            from: null,
            to: null,
            pages: null,
            legacy: true,
            integrity: "unavailable",
          });
        }
      }
      const matches = list
        .filter(
          (item) =>
            (!search ||
              `${item.filename} ${item.from ?? ""} ${item.to ?? ""} ${item.registerId}`
                .toLowerCase()
                .includes(search.toLowerCase())) &&
            (!from || (item.to && item.to >= from)) &&
            (!to || (item.from && item.from <= to)),
        )
        .sort(
          (a, b) =>
            b.generatedAt.localeCompare(a.generatedAt) ||
            a.filename.localeCompare(b.filename),
        );
      const pages = Math.max(1, Math.ceil(matches.length / pageSize));
      const offset = (Math.min(page, pages) - 1) * pageSize;
      const items = await Promise.all(
        matches.slice(offset, offset + pageSize).map(async (item) => ({
          ...item,
          integrity: (
            await readDocument(item.filename, indexed.get(item.filename))
          ).integrity,
        })),
      );
      return { items, pages };
    });

    scope.get(endpoint + "/review", async (): Promise<DocumentReview> => {
      try {
        if (!(await safeDirectory(indexedDirectory)))
          return { storage: "available", files: [] };
        const files: DocumentReview["files"] = [];
        for (const entry of await readdir(indexedDirectory, {
          withFileTypes: true,
        })) {
          const temporary = temporaryName.test(entry.name);
          if (
            (!temporary && !indexedName.test(entry.name)) ||
            find.get(entry.name)
          )
            continue;
          const info = await statIfPresent(join(indexedDirectory, entry.name));
          if (!info) continue;
          files.push({
            filename: entry.name,
            state:
              !info.isFile() || info.nlink !== 1
                ? "unsafe"
                : temporary
                  ? "abandoned"
                  : "unindexed",
          });
        }
        return { storage: "available", files };
      } catch {
        return { storage: "unavailable", files: [] };
      }
    });

    scope.get<{
      Params: { filename: string };
      Querystring: { download?: string };
    }>(endpoint + "/:filename", async (request, reply) => {
      const { filename } = request.params;
      const index = indexedName.test(filename)
        ? (find.get(filename) as Indexed | undefined)
        : undefined;
      const { pdf } = await readDocument(filename, index);
      if (!pdf) return reply.code(404).send();
      return reply
        .type("application/pdf")
        .header(
          "Content-Disposition",
          `${request.query.download === "1" ? "attachment" : "inline"}; filename="${filename}"`,
        )
        .send(pdf);
    });
  });
}
