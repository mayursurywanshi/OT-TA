import type { Migration } from "../migrations.js";
import { printedDocumentsMigration } from "./003-printed-documents.js";

export const manualTrainRecordMigration: Migration = {
  version: 5,
  name: "manual-train-record",
  sql: `
    ALTER TABLE ot_duty_entries ADD COLUMN manual_departure_at TEXT;
    ALTER TABLE ot_duty_entries ADD COLUMN manual_late_memo INTEGER
      CHECK (manual_late_memo IN (0, 1));
    ALTER TABLE printed_documents RENAME TO legacy_printed_documents;
    DROP INDEX printed_documents_period;
    DROP INDEX printed_documents_register;
    DROP INDEX printed_documents_newest;
    ${printedDocumentsMigration.sql.replace(
      "relative_path = 'printed-documents/OT/' || filename",
      "relative_path IN ('printed-documents/OT/' || filename, 'Saved Register/' || filename)",
    )}
    INSERT INTO printed_documents SELECT * FROM legacy_printed_documents;
    DROP TABLE legacy_printed_documents;
  `,
};
