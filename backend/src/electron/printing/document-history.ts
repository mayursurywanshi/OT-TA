import type { Stats } from "node:fs";
import { createHash } from "node:crypto";
import { constants, lstatSync, readdirSync, realpathSync } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type {
  DocumentFilters,
  DocumentIntegrity,
  DocumentReview,
  PrintedDocument,
} from "../../../../shared/types/ipc/printed-documents.js";
import type {
  PrintSnapshot,
  SavedPdf,
} from "../../../../shared/types/ipc/printing.js";
import { matchesGeneratedPdf } from "./offline-pdf.js";

type StoredDocument = Omit<PrintedDocument, "integrity"> & {
  relativePath: string;
  sha256: string;
};
const fields = `id, register_id AS registerId, period_from AS 'from', period_to AS 'to',
  filename, relative_path AS relativePath, generated_at AS generatedAt, page_count AS pages,
  size_bytes AS bytes, sha256`;
const isCode = (error: unknown, code: string) =>
  error instanceof Error && "code" in error && error.code === code;
const pdfName =
  /^OT_\d{4}-\d{2}-\d{2}_to_\d{4}-\d{2}-\d{2}_R\d{3,16}(?:_\d{3,16})?\.pdf$/;
const tempName = /^\.otta-pdf-[a-f0-9-]{36}\.tmp$/;
const snapshotHash = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");
const comparable = (value: string) =>
  process.platform === "win32" ? value.toLowerCase() : value;
function sameIdentity(a: Stats, b: Stats) {
  return a.dev === b.dev && a.ino === b.ino && a.birthtimeMs === b.birthtimeMs;
}

function resolveDirectory(root: string, folder = "printed-documents/OT") {
  const rootStat = lstatSync(root);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink())
    throw Error("Storage unavailable.");
  const resolved = realpathSync(root);
  const directory = join(resolved, folder);
  const directories =
    folder === "Saved Register"
      ? [directory]
      : [join(resolved, "printed-documents"), directory];
  const stats = directories.map((path) => {
    const stat = lstatSync(path);
    if (
      !stat.isDirectory() ||
      stat.isSymbolicLink() ||
      stat.dev !== rootStat.dev ||
      comparable(realpathSync(path)) !== comparable(path)
    )
      throw Error("Storage unavailable.");
    return stat;
  });
  return {
    directory,
    unchanged: () =>
      sameIdentity(rootStat, lstatSync(root)) &&
      comparable(realpathSync(root)) === comparable(resolved) &&
      directories.every((path, i) => {
        const stat = lstatSync(path);
        return (
          !stat.isSymbolicLink() &&
          sameIdentity(stat, stats[i]!) &&
          comparable(realpathSync(path)) === comparable(path)
        );
      }),
  };
}

export async function verifySavedDocument(
  root: string,
  record: StoredDocument,
  registerRoot = root,
): Promise<{ integrity: DocumentIntegrity; bytes?: Buffer }> {
  if (!pdfName.test(record.filename)) return { integrity: "unsafe" };
  const saved = record.relativePath === `Saved Register/${record.filename}`;
  if (
    !saved &&
    record.relativePath !== `printed-documents/OT/${record.filename}`
  )
    return { integrity: "unsafe" };
  let storage;
  try {
    storage = saved
      ? resolveDirectory(registerRoot, "Saved Register")
      : resolveDirectory(root);
  } catch {
    return { integrity: "unavailable" };
  }
  const path = join(storage.directory, record.filename);
  try {
    const original = lstatSync(path);
    if (
      !original.isFile() ||
      original.isSymbolicLink() ||
      comparable(realpathSync(path)) !== comparable(path)
    )
      return { integrity: "unsafe" };
    if (original.size < record.bytes) return { integrity: "incomplete" };
    if (original.size !== record.bytes) return { integrity: "modified" };
    const file = await open(
      path,
      constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0),
    );
    try {
      const opened = await file.stat();
      if (
        !opened.isFile() ||
        !sameIdentity(opened, original) ||
        !storage.unchanged()
      )
        return { integrity: "unsafe" };
      const bytes = Buffer.allocUnsafe(record.bytes);
      let length = 0;
      while (length < bytes.length) {
        const { bytesRead } = await file.read(
          bytes,
          length,
          bytes.length - length,
          length,
        );
        if (!bytesRead) return { integrity: "incomplete" };
        length += bytesRead;
      }
      if (!storage.unchanged() || !sameIdentity(original, lstatSync(path)))
        return { integrity: "unsafe" };
      if ((await file.stat()).size !== record.bytes)
        return { integrity: "modified" };
      if (
        snapshotHash(bytes) !== record.sha256 ||
        !matchesGeneratedPdf(bytes, record.pages)
      )
        return { integrity: "modified" };
      return { integrity: "verified", bytes };
    } finally {
      await file.close();
    }
  } catch (error) {
    try {
      if (storage.unchanged() && isCode(error, "ENOENT"))
        return { integrity: "missing" };
      if (isCode(error, "ELOOP")) return { integrity: "unsafe" };
    } catch {
      /* Storage may have been removed. */
    }
    return { integrity: "unavailable" };
  }
}

export function createDocumentHistory(
  database: DatabaseSync,
  root: string,
  registerRoot = root,
) {
  const get = database.prepare(
    `SELECT ${fields} FROM printed_documents WHERE id = ?`,
  );
  return {
    indexedNames: () =>
      database
        .prepare("SELECT filename FROM printed_documents")
        .all()
        .map(({ filename }) => String(filename)),
    record(
      record: PrintSnapshot["record"],
      file: SavedPdf,
      certificate: {
        pages: number;
        bytes: number;
        sha256: string;
        fingerprint: string;
      },
    ) {
      database
        .prepare(
          `INSERT INTO printed_documents
        (register_id, period_from, period_to, filename, relative_path,
         generated_at, page_count, size_bytes, sha256, snapshot_fingerprint)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          record.id,
          record.period.from,
          record.period.to,
          file.filename,
          file.relativePath,
          new Date().toISOString(),
          certificate.pages,
          certificate.bytes,
          certificate.sha256,
          certificate.fingerprint,
        );
    },
    async list(filters: DocumentFilters) {
      const search = filters.search?.toLowerCase() ?? "";
      const args = [
        search,
        search,
        search,
        search,
        filters.from ?? "",
        filters.from ?? "",
        filters.to ?? "",
        filters.to ?? "",
      ] as const;
      const predicate = `WHERE (instr(lower(filename), ?) OR instr(period_from, ?) OR
        instr(period_to, ?) OR instr(CAST(register_id AS TEXT), ?))
        AND (? = '' OR period_to >= ?) AND (? = '' OR period_from <= ?)`;
      const total = Number(
        database
          .prepare(`SELECT count(*) AS n FROM printed_documents ${predicate}`)
          .get(...args)?.n,
      );
      const pages = Math.max(1, Math.ceil(total / 25));
      const rows = database
        .prepare(
          `SELECT ${fields} FROM printed_documents ${predicate}
        ORDER BY generated_at DESC, id DESC LIMIT 25 OFFSET ?`,
        )
        .all(
          ...args,
          (Math.min(filters.page ?? 1, pages) - 1) * 25,
        ) as unknown as StoredDocument[];
      const items = [];
      for (const { relativePath, sha256, ...item } of rows) {
        const { integrity } = await verifySavedDocument(
          root,
          {
            ...item,
            relativePath,
            sha256,
          },
          registerRoot,
        );
        items.push({ ...item, integrity });
      }
      return { items, pages };
    },
    async verify(
      id: number,
    ): Promise<{ integrity: DocumentIntegrity; bytes?: Buffer }> {
      const record = get.get(id) as StoredDocument | undefined;
      return record
        ? verifySavedDocument(root, record, registerRoot)
        : { integrity: "missing" as const };
    },
    review(): DocumentReview {
      try {
        const known = new Set(
          database
            .prepare("SELECT relative_path FROM printed_documents")
            .all()
            .map((row) => String(row.relative_path).toLowerCase()),
        );
        const files: DocumentReview["files"] = [];
        for (const [base, folder] of [
          [root, "printed-documents/OT"],
          [registerRoot, "Saved Register"],
        ] as const) {
          try {
            const { directory } = resolveDirectory(base, folder);
            for (const entry of readdirSync(directory, {
              withFileTypes: true,
            })) {
              if (!pdfName.test(entry.name) && !tempName.test(entry.name))
                continue;
              if (known.has(`${folder}/${entry.name}`.toLowerCase())) continue;
              files.push({
                filename: entry.name,
                state: !entry.isFile()
                  ? "unsafe"
                  : tempName.test(entry.name)
                    ? "abandoned"
                    : "unindexed",
              });
            }
          } catch (error) {
            if (!isCode(error, "ENOENT")) throw error;
          }
        }
        return { storage: "available", files };
      } catch (error) {
        return {
          storage:
            isCode(error, "ENOENT") && rootIsAvailable()
              ? "available"
              : "unavailable",
          files: [],
        };
      }
    },
  };
  function rootIsAvailable() {
    try {
      const value = lstatSync(root);
      return value.isDirectory() && !value.isSymbolicLink();
    } catch {
      return false;
    }
  }
}
