import type { Migration } from "../migrations.js";

export const dutyCalculationMigration: Migration = {
  version: 2,
  name: "duty-calculation",
  sql: `
    ALTER TABLE ot_registers ADD COLUMN calculation_managed INTEGER NOT NULL DEFAULT 0
      CHECK (calculation_managed IN (0, 1));
    ALTER TABLE ot_duty_entries ADD COLUMN in_route_classification TEXT NOT NULL DEFAULT 'unknown'
      CHECK (in_route_classification IN ('full-transit-day', 'partial-day', 'unknown'));
    ALTER TABLE ot_duty_rows ADD COLUMN late_memo_state TEXT NOT NULL DEFAULT 'unknown'
      CHECK (late_memo_state IN ('required', 'not-required', 'unknown'));
    ALTER TABLE ot_duty_rows ADD COLUMN generated INTEGER NOT NULL DEFAULT 0
      CHECK (generated IN (0, 1));

    CREATE TABLE ot_duty_row_sequence (
      singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
      last_id INTEGER NOT NULL CHECK (last_id >= 0)
    ) STRICT;
    INSERT INTO ot_duty_row_sequence SELECT 1, coalesce(max(id), 0) FROM ot_duty_rows;
  `,
};
