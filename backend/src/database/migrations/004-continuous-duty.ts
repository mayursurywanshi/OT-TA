import type { Migration } from "../migrations.js";

export const continuousDutyMigration: Migration = {
  version: 4,
  name: "continuous-duty",
  sql: `
    ALTER TABLE ot_duty_entries ADD COLUMN continuous_duty_id TEXT;
    ALTER TABLE ot_duty_entries ADD COLUMN continuous_complete INTEGER
      CHECK (continuous_complete IN (0, 1));
    CREATE INDEX ot_duty_continuous_group ON ot_duty_entries(continuous_duty_id);
  `,
};
