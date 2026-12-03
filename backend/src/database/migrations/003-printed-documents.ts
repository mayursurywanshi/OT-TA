import type { Migration } from "../migrations.js";

export const printedDocumentsMigration: Migration = {
  version: 3,
  name: "printed-documents",
  sql: `
CREATE TABLE printed_documents (
  id INTEGER PRIMARY KEY,
  register_id INTEGER NOT NULL CHECK (register_id > 0),
  period_from TEXT NOT NULL CHECK (length(period_from) = 10 AND date(period_from) IS period_from),
  period_to TEXT NOT NULL CHECK (length(period_to) = 10 AND date(period_to, '-13 days') IS period_from),
  filename TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK (length(filename) <= 100 AND filename GLOB 'OT_*.pdf' AND instr(filename, '/') = 0 AND instr(filename, char(92)) = 0),
  relative_path TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK (relative_path = 'printed-documents/OT/' || filename),
  generated_at TEXT NOT NULL CHECK (length(generated_at) = 24 AND julianday(generated_at) IS NOT NULL),
  page_count INTEGER NOT NULL CHECK (page_count > 0),
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
  sha256 TEXT NOT NULL CHECK (length(sha256) = 64 AND sha256 NOT GLOB '*[^0-9a-f]*'),
  snapshot_fingerprint TEXT NOT NULL CHECK (length(snapshot_fingerprint) = 64 AND snapshot_fingerprint NOT GLOB '*[^0-9a-f]*')
) STRICT;
CREATE INDEX printed_documents_period ON printed_documents (period_from, period_to);
CREATE INDEX printed_documents_register ON printed_documents (register_id);
CREATE INDEX printed_documents_newest ON printed_documents (generated_at DESC, id DESC);
`,
};
