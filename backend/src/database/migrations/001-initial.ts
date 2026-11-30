// Local civil dates and timestamps use fixed-width ISO text, without a timezone.
// Audit timestamps are UTC and assigned by SQLite on insert.
const dateCheck = (field: string) => `date(${field}, '+0 days') IS ${field}`;
const localTime = (field: string) => `${field} TEXT CHECK (
  ${field} IS NULL OR (
    length(${field}) = 16 AND strftime('%Y-%m-%dT%H:%M', ${field}, '+0 minutes') IS ${field}
    AND substr(${field}, 12, 2) BETWEEN '00' AND '23'
  ))`;
const minutes = (field: string) => `${field} INTEGER CHECK (${field} >= 0)`;
const timestamps = `
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`;

const timingFields = [
  "scheduled_departure_at",
  "scheduled_arrival_at",
  "actual_departure_at",
  "actual_arrival_at",
  "recorded_departure_at",
  "recorded_arrival_at",
  "calculated_sign_on_at",
  "calculated_sign_off_at",
  "manual_sign_on_at",
  "manual_sign_off_at",
];

const withinRegister = (table: string, column: string) =>
  ["INSERT", "UPDATE"]
    .map(
      (operation) => `
CREATE TRIGGER ${table}_period_${operation.toLowerCase()}
BEFORE ${operation} ON ${table}
WHEN NOT EXISTS (
  SELECT 1 FROM ot_registers
  WHERE id = NEW.register_id AND NEW.${column} BETWEEN period_from AND period_to
)
BEGIN
  SELECT RAISE(ABORT, 'Duty date outside the register period');
END;`,
    )
    .join("\n");

export const initialMigration = {
  version: 1,
  name: "initial-ot-schema",
  sql: `
CREATE TABLE ot_registers (
  id INTEGER PRIMARY KEY,
  period_from TEXT NOT NULL CHECK (${dateCheck("period_from")}),
  period_to TEXT NOT NULL GENERATED ALWAYS AS (date(period_from, '+13 days')) STORED,
  register_month INTEGER CHECK (register_month BETWEEN 1 AND 12),
  register_year INTEGER CHECK (register_year BETWEEN 1 AND 9999),
  employee_name TEXT,
  designation TEXT,
  pf_number TEXT,
  account_or_ticket_number TEXT,
  headquarters TEXT,
  shed_or_yard TEXT,
  ${timestamps}
) STRICT;

CREATE TABLE stations (
  code TEXT PRIMARY KEY NOT NULL CHECK (length(trim(code)) > 0),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  ${timestamps}
) STRICT;

CREATE TABLE trains (
  number TEXT PRIMARY KEY NOT NULL CHECK (length(trim(number)) > 0),
  name TEXT,
  from_station_code TEXT REFERENCES stations(code) ON DELETE SET NULL,
  to_station_code TEXT REFERENCES stations(code) ON DELETE SET NULL,
  source TEXT,
  retrieved_at TEXT,
  ${timestamps}
) STRICT;

CREATE TABLE ot_duty_entries (
  id INTEGER PRIMARY KEY,
  register_id INTEGER NOT NULL REFERENCES ot_registers(id) ON DELETE CASCADE,
  entry_order INTEGER NOT NULL CHECK (entry_order >= 0),
  duty_type TEXT NOT NULL CHECK (duty_type IN ('TRAIN_DUTY','MAINTENANCE','IN_ROUTE','TR','LAP','OTHER')),
  description TEXT,
  duty_date TEXT NOT NULL CHECK (${dateCheck("duty_date")}),
  journey_date TEXT CHECK (${dateCheck("journey_date")}),
  train_number TEXT,
  train_name TEXT,
  from_station_code TEXT,
  from_station_name TEXT,
  to_station_code TEXT,
  to_station_name TEXT,
  ${timingFields.map(localTime).join(",\n  ")},
  departure_delay_minutes INTEGER,
  arrival_delay_minutes INTEGER,
  train_source TEXT,
  train_retrieved_at TEXT,
  ${timestamps},
  UNIQUE (register_id, entry_order),
  UNIQUE (register_id, id)
) STRICT;

CREATE TABLE ot_duty_rows (
  id INTEGER PRIMARY KEY,
  register_id INTEGER NOT NULL,
  duty_entry_id INTEGER NOT NULL,
  duty_date TEXT NOT NULL CHECK (${dateCheck("duty_date")}),
  row_order INTEGER NOT NULL CHECK (row_order >= 0),
  ${minutes("running_minutes")},
  ${minutes("calculated_duty_minutes")},
  ${minutes("manual_duty_minutes")},
  ${minutes("progressive_override_minutes")},
  late_memo INTEGER NOT NULL DEFAULT 0 CHECK (late_memo IN (0, 1)),
  ${minutes("out_station_rest_minutes")},
  ${minutes("home_station_rest_minutes")},
  ${minutes("periodic_rest_minutes")},
  night_in_bed INTEGER CHECK (night_in_bed IN (0, 1)),
  periodic_rest_note TEXT,
  ${timestamps},
  FOREIGN KEY (register_id, duty_entry_id) REFERENCES ot_duty_entries(register_id, id) ON DELETE CASCADE,
  UNIQUE (register_id, duty_date, row_order),
  UNIQUE (duty_entry_id, duty_date)
) STRICT;

CREATE INDEX ot_registers_period_idx ON ot_registers(period_from, id);
CREATE INDEX trains_from_station_idx ON trains(from_station_code);
CREATE INDEX trains_to_station_idx ON trains(to_station_code);

${withinRegister("ot_duty_entries", "duty_date")}
${withinRegister("ot_duty_rows", "duty_date")}

CREATE TRIGGER ot_registers_period_update
BEFORE UPDATE OF period_from ON ot_registers
WHEN EXISTS (
  SELECT 1 FROM ot_duty_entries WHERE register_id = OLD.id
    AND duty_date NOT BETWEEN NEW.period_from AND date(NEW.period_from, '+13 days')
  UNION ALL
  SELECT 1 FROM ot_duty_rows WHERE register_id = OLD.id
    AND duty_date NOT BETWEEN NEW.period_from AND date(NEW.period_from, '+13 days')
)
BEGIN
  SELECT RAISE(ABORT, 'Register period excludes an existing duty date');
END;
`,
} as const;
