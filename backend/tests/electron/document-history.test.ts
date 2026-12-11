import { createHash } from "node:crypto";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openDatabase } from "../../src/database/connection.js";
import { migrate } from "../../src/database/migrations.js";
import { initialMigration } from "../../src/database/migrations/001-initial.js";
import { dutyCalculationMigration } from "../../src/database/migrations/002-duty-calculation.js";
import { createDocumentHistory } from "../../src/electron/printing/document-history.js";
import { dispatchDocuments } from "../../src/electron/printing/documents-ipc.js";
import { createRegisterService } from "../../src/modules/ot/register/register.service.js";

function syntheticPdf() {
  const head =
    "%PDF-1.4\n1 0 obj\n<</Type /Page\n/MediaBox [0 0 841.92 594.96]>>\nendobj\n";
  return Buffer.from(
    head + `xref\n0 1\n0000000000 65535 f\nstartxref\n${head.length}\n%%EOF\n`,
  );
}
const bytes = syntheticPdf();
const certificate = {
  pages: 1,
  bytes: bytes.length,
  sha256: createHash("sha256").update(bytes).digest("hex"),
  fingerprint: "a".repeat(64),
};
const filename = "OT_2026-12-01_to_2026-12-14_R001.pdf";
const relativePath = "printed-documents/OT/" + filename;
let root: string;
let directory: string;
let database: ReturnType<typeof openDatabase>;
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "otta-document-test-")));
  directory = join(root, "printed-documents", "OT");
  mkdirSync(directory, { recursive: true });
  database = openDatabase(":memory:");
});
afterEach(() => {
  database.close();
  rmSync(root, { recursive: true, force: true });
});
function seed() {
  migrate(database);
  const registers = createRegisterService(database);
  const record = registers.create({
    periodFrom: "2026-12-01",
    employeeName: "Synthetic",
  });
  const history = createDocumentHistory(database, root);
  writeFileSync(join(directory, filename), bytes);
  history.record(record, { filename, relativePath }, certificate);
  return { registers, history, record };
}
it("adds migration 3 to an existing database, preserves records, and is repeatable", () => {
  migrate(database, [initialMigration, dutyCalculationMigration]);
  const registers = createRegisterService(database);
  const record = registers.create({
    periodFrom: "2026-12-01",
    employeeName: "Synthetic",
  });
  expect(migrate(database)).toBe(4);
  expect(migrate(database)).toBe(4);
  expect(registers.get(record.id)).toEqual(record);
  expect(
    database.prepare("SELECT count(*) AS count FROM printed_documents").get()
      ?.count,
  ).toBe(0);
});

it("rolls back an additive migration failure without altering existing registers", () => {
  migrate(database, [initialMigration, dutyCalculationMigration]);
  const registers = createRegisterService(database);
  const record = registers.create({ periodFrom: "2026-12-01" });
  expect(() =>
    migrate(database, [
      initialMigration,
      dutyCalculationMigration,
      {
        version: 3,
        name: "invalid",
        sql: "CREATE TABLE synthetic_failure(id INTEGER); INVALID-SQL;",
      },
    ]),
  ).toThrow();
  expect(
    database
      .prepare(
        "SELECT name FROM sqlite_schema WHERE name = 'synthetic_failure'",
      )
      .get(),
  ).toBeUndefined();
  expect(registers.get(record.id)).toEqual(record);
  expect(migrate(database)).toBe(4);
});

it("preserves and lists metadata after register edit and deletion, with uniqueness and filters", async () => {
  const { history, registers, record } = seed();
  expect(() =>
    history.record(record, { filename, relativePath }, certificate),
  ).toThrow();
  expect(readFileSync(join(directory, filename))).toEqual(bytes);
  const second = filename.replace(".pdf", "_002.pdf");
  writeFileSync(join(directory, second), bytes);
  history.record(
    record,
    { filename: second, relativePath: "printed-documents/OT/" + second },
    certificate,
  );
  const baseline = await history.list({});
  expect(baseline.items.map((item) => item.filename)).toEqual([
    second,
    filename,
  ]);
  expect((await history.list({ search: "_002.pdf" })).items).toHaveLength(1);
  expect((await history.list({ search: "2026-12-14" })).items).toHaveLength(2);
  expect((await history.list({ from: "2026-12-15" })).items).toHaveLength(0);
  registers.update(record.id, {
    periodFrom: "2026-12-02",
    employeeName: "Synthetic Changed",
  });
  registers.delete(record.id, true);
  expect(await history.list({})).toEqual(baseline);
  expect(readFileSync(join(directory, filename))).toEqual(bytes);
});

it.each([
  "missing",
  "modified",
  "incomplete",
  "unsafe",
  "unavailable",
] as const)("blocks access to %s indexed files", async (status) => {
  const { history } = seed();
  const path = join(directory, filename);
  if (status === "missing") unlinkSync(path);
  if (status === "modified")
    writeFileSync(path, Buffer.alloc(bytes.length, 65));
  if (status === "incomplete") writeFileSync(path, bytes.subarray(0, 25));
  if (status === "unsafe") {
    unlinkSync(path);
    symlinkSync(join(root, "elsewhere"), path);
  }
  if (status === "unavailable") renameSync(directory, join(root, "moved"));
  expect(await history.verify(1)).toEqual({ integrity: status });
  const view = vi.fn();
  expect(
    await dispatchDocuments(true, "view", [1], history, view),
  ).toMatchObject({ ok: false });
  expect(
    await dispatchDocuments(true, "reprint", [1], history, view),
  ).toMatchObject({ ok: false, error: { code: "DOCUMENT_INTEGRITY" } });
  expect(view).not.toHaveBeenCalled();
});

it("uses a verified byte snapshot and rejects arbitrary paths and unauthorized IPC", async () => {
  const { history } = seed();
  const view = vi.fn(async (verified: Buffer) => {
    writeFileSync(join(directory, filename), "replacement");
    expect(verified).toEqual(bytes);
  });
  expect(
    await dispatchDocuments(false, "view", [1], history, view),
  ).toMatchObject({ ok: false });
  expect(
    await dispatchDocuments(true, "view", [relativePath], history, view),
  ).toMatchObject({ ok: false });
  expect(
    await dispatchDocuments(true, "list", [{ path: directory }], history, view),
  ).toMatchObject({ ok: false });
  expect(await dispatchDocuments(true, "view", [1], history, view)).toEqual({
    ok: true,
    data: null,
  });
  expect(view).toHaveBeenCalledOnce();
  expect(
    await dispatchDocuments(true, "view", [1], history, view),
  ).toMatchObject({ ok: false });
});

it("keeps native reprinting unavailable for verified PDFs and rejects untrusted or unindexed requests", async () => {
  const { history } = seed();
  writeFileSync(join(directory, filename.replace(".pdf", "_002.pdf")), bytes);
  const view = vi.fn();
  for (const [trusted, id, code] of [
    [false, 1, "REQUEST_ERROR"],
    [true, relativePath, "REQUEST_ERROR"],
    [true, 2, "DOCUMENT_INTEGRITY"],
    [true, 1, "DOCUMENT_REPRINT_UNAVAILABLE"],
  ] as const) {
    expect(
      await dispatchDocuments(trusted, "reprint", [id], history, view),
    ).toMatchObject({ ok: false, error: { code } });
  }
  expect(view).not.toHaveBeenCalled();
});

it("reviews unindexed output and abandoned staging with no recovery writes", () => {
  const { history } = seed();
  const unindexed = filename.replace(".pdf", "_002.pdf");
  const temp = ".otta-pdf-00000000-0000-0000-0000-000000000000.tmp";
  writeFileSync(join(directory, unindexed), bytes);
  writeFileSync(join(directory, temp), "synthetic");
  expect(history.review()).toEqual({
    storage: "available",
    files: expect.arrayContaining([
      { filename: unindexed, state: "unindexed" },
      { filename: temp, state: "abandoned" },
    ]),
  });
  expect(
    database.prepare("SELECT count(*) AS n FROM printed_documents").get()?.n,
  ).toBe(1);
  expect(readFileSync(join(directory, unindexed))).toEqual(bytes);
});

it("verifies historical documents after relocating the same portable contents", async () => {
  seed();
  const relocated = join(root, "relocated");
  mkdirSync(relocated);
  renameSync(
    join(root, "printed-documents"),
    join(relocated, "printed-documents"),
  );
  expect(await createDocumentHistory(database, relocated).verify(1)).toEqual({
    integrity: "verified",
    bytes,
  });
});
