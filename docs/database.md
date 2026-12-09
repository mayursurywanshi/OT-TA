# OT database foundation

SQLite runs in the backend through built-in `node:sqlite`. The renderer has no database connection or filesystem path. The current Fastify and Electron health checks remain independent of SQLite. The [register REST service](ot-register-api.md) uses an isolated connection owned by the Fastify development server. The [Electron IPC handlers](electron-ipc.md) reuse the transport-independent services. The main process owns a separate desktop connection and closes it at quit. Smoke runs use disposable storage.

## Relationships and field reference

A register owns many ordered duty entries. A duty entry owns one row per represented calendar date. A register can contain multiple entries and rows on the same date. The date and position order the physical rows. Cached trains can point to stations. A duty entry keeps its own train, station and timing snapshots, so a manual entry needs no cache record and changes to the cache leave historical entries intact.

All tables are SQLite `STRICT`. `INTEGER` is used for IDs, positions, flags and whole minutes. Calendar dates use railway-local `YYYY-MM-DD`. Duty timings use railway-local `YYYY-MM-DDTHH:mm` without a timezone offset. Audit timestamps are UTC. Unless a group is explicitly marked required, its fields are nullable.

| Table                                 | Fields and types                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `schema_migrations`                   | Required `version INTEGER` primary key, `name TEXT` unique, `checksum TEXT` length 64, `applied_at TEXT` default UTC.                                                                                                                                                                                                                                                                                                                                                                                                  |
| `ot_registers`                        | Required `id INTEGER` primary key, `period_from TEXT`, generated required `period_to TEXT` (13 calendar days after start). Optional `register_month INTEGER` (1–12), `register_year INTEGER` (1–9999), and `employee_name`, `designation`, `pf_number`, `account_or_ticket_number`, `headquarters`, `shed_or_yard` (all TEXT).                                                                                                                                                                                         |
| `stations`                            | Required `code TEXT` primary key and `name TEXT`, both nonblank.                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `trains`                              | Required `number TEXT` primary key and nonblank. Optional `name`, `source`, `retrieved_at` (TEXT), and `from_station_code`, `to_station_code` (TEXT foreign keys to `stations.code`, cleared on station deletion).                                                                                                                                                                                                                                                                                                     |
| `ot_duty_entries`                     | Required `id INTEGER` primary key, `register_id INTEGER` foreign key to `ot_registers.id`, `entry_order INTEGER` (nonnegative), `duty_type TEXT`, and `duty_date TEXT`. Optional `description`, `journey_date`, `train_number`, `train_name`, `from_station_code`, `from_station_name`, `to_station_code`, `to_station_name`, `train_source`, `train_retrieved_at` (all TEXT). Optional `departure_delay_minutes`, `arrival_delay_minutes` (signed INTEGER).                                                           |
| `ot_duty_entries` timing continuation | Optional TEXT fields `scheduled_departure_at`, `scheduled_arrival_at`, `actual_departure_at`, `actual_arrival_at`, `recorded_departure_at`, `recorded_arrival_at`, `calculated_sign_on_at`, `calculated_sign_off_at`, `manual_sign_on_at`, `manual_sign_off_at`.                                                                                                                                                                                                                                                       |
| `ot_duty_rows`                        | Required `id INTEGER` primary key, `register_id INTEGER` and `duty_entry_id INTEGER` (composite foreign key to the entry), `duty_date TEXT`, `row_order INTEGER` (nonnegative), and `late_memo INTEGER` (0 or 1, default 0). Optional `running_minutes`, `calculated_duty_minutes`, `manual_duty_minutes`, `progressive_override_minutes`, `out_station_rest_minutes`, `home_station_rest_minutes`, `periodic_rest_minutes` (all nonnegative INTEGER), `night_in_bed INTEGER` (0 or 1), and `periodic_rest_note TEXT`. |

All business tables have required `created_at TEXT` and `updated_at TEXT`, defaulted to UTC at insertion. Future update statements must set `updated_at` in the same transaction. The employee fields belong to each editable register. Identifier fields retain leading zeros. Drafts can omit the employee details, reporting month and year, and optional duty values. Draft finalization and business validation will belong in services.

Duty types are `TRAIN_DUTY`, `MAINTENANCE`, `IN_ROUTE`, `TR`, `LAP`, and `OTHER`. Entry positions are unique within a register. Row positions are unique within a register and date. A duty entry can have at most one row for a given calendar date. The composite relationship prevents a row from pointing to an entry in a different register. Register and entry deletes cascade to their child records. Triggers enforce that entry and row duty dates remain inside their register, including when the period is edited. Journey timestamps may span midnight or cross the register boundary. Explicit indexes cover register period and train station lookups. Unique constraints also index entry order and dated row lookups. There is no fixed row limit.

Persist source snapshots, recorded times, calculated signing times, per-day calculated values, and manual corrections independently. Effective duty uses the manual value when present. Progressive totals are derived in date and row order, with a manual override establishing a new baseline, including zero for a reset. Aggregate entry and register totals are derived from relevant rows. Calculation-affecting service transactions update the entry, regenerate affected rows, preserve explicit overrides where still applicable, and update audit timestamps together. Rerun progressive derivation for later rows after edits or deletes. Unknown values stay null rather than becoming zero.

## Connection, migrations and storage

The database infrastructure remains in `backend/src/database/` and its isolated tests are in `backend/tests/database/`. OT feature code uses this infrastructure through its repositories.

Migration 1, `backend/src/database/migrations/001-initial.ts`, creates the OT schema and its indexes and triggers. The migration runner creates the ledger as part of the same transaction. It validates migration order, names, and SHA-256 hashes. Pending migrations run as one `BEGIN IMMEDIATE` transaction. Repeated runs preserve data, and a failed batch rolls back. An unrelated, modified, or newer ledger fails closed. Do not edit an applied migration. Add the next consecutive version for future changes, including separate TA tables.

Disk connections require SQLite's default `DELETE` rollback journal mode, with `synchronous=EXTRA` so SQLite also syncs the directory after removing the rollback journal where supported. This avoids routinely retained WAL and SHM files. It trades write throughput for a simple removable-storage setup. An existing database in another journal mode is rejected without converting it automatically. SQLite foreign keys are enabled and checked. Temporary SQLite tables and sort data stay in memory to avoid SQLite spill files on the host. Writers wait up to three seconds for busy locks, then fail with a retryable message. Status opens the database read-only and checks the migration ledger, SQLite integrity and foreign keys. The database still depends on the USB device, filesystem, and OS honoring writes. Close the application before safely ejecting the drive. Keep the database and any journal together. Never unplug while the application is open.

| Context                            | Path or strategy                                                                                                                                                                                               |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Native development server          | `.runtime/native-db/ot-ta.db` under the existing absolute directory selected in the launch environment through `OTTA_NATIVE_WORKSPACE`. The workspace must be separate from the launch directory.              |
| Native desktop development factory | Project-relative `.runtime/desktop/data/ot-ta.db`.                                                                                                                                                             |
| Portable Windows desktop factory   | `data/ot-ta.db` under the existing approved portable root. The root comes from the launcher or the unpacked executable directory. The factory fails on invalid or unwritable storage and has no host fallback. |
| Docker development commands        | Container-owned `/tmp/ot-ta-docker-data/ot-ta.db`. The image mounts no private records. A disposable container discards this database.                                                                         |
| Automated tests                    | Memory databases and disposable temporary directories for file and migration behavior.                                                                                                                         |

The explicit database CLI commands use the working directory in native mode. Run `npm run db:init` to create and initialize the isolated development database, `npm run db:migrate` to apply pending migrations, `npm run db:status` for read-only verification, and `npm run test:database` for focused automated tests. To run database tests in Docker, use `npm run docker:test` or `docker compose -p ot-ta --env-file .env.example -f docker-compose.yml run --rm --no-deps -T app npm run test:database`. No reset command is provided.

Database files, rollback journals, WAL and SHM sidecars, private local configuration, records, and print outputs stay outside Git, Docker contexts and Windows packaging inputs. Use synthetic data in tests. Do not place real names, P.F. numbers, account numbers or duty information in tracked configuration, fixtures or logs. Electron Builder and its package verifier allow the required compiled database modules. Application databases and their sidecars stay outside the package.

## Future OT screens and original register

Use the official blue Indian Railways logo from an authorized official source at the top-left. Use the branding as a design reference without implying endorsement. The home screen has a personalized welcome from private local configuration and OT and TA cards. TA is reserved for Phase 2. The six OT screens are Dashboard, New OT Register, OT Duty Register, Saved OT Registers, Print Preview, and Printed Documents.

Use direct row and column entry on the duty register. Limit the date dropdown to the selected 14-day period and allow multiple rows on a date. Keep cells unmerged and retain all vertical borders. Show horizontal lines on both sides of the descriptions for Maintenance Duty, TR, LAP and In Route. Use English headings and a 24-hour clock. There are 14 physical columns:

| Original number | Heading                                                        |
| --------------- | -------------------------------------------------------------- |
| Additional      | Date                                                           |
| 1               | Train No.                                                      |
| 2               | Station From                                                   |
| 3               | Station To                                                     |
| 4               | Actual time of departure                                       |
| 5               | Actual time of Arrival                                         |
| 6               | Time of signing on                                             |
| 7               | Time of signing off                                            |
| 8               | Duty Hours from departure to arrival                           |
| 9               | Duty Hours from signing on to signing off                      |
| 10              | Progressive hours of duty                                      |
| 11              | Out station rest                                               |
| 12              | Home station rest                                              |
| 13              | Periodic rests (Actual hours and night in Bed to be indicated) |

Column 8 remains optional and keeps its original heading. On an applicable arrival-day row it may display Late Memo. The flag is independent of the numeric duration. Rest fields are manual and can remain blank.

## Calculation rules

- For scheduled arrival 09:00, actual 09:15 keeps recorded 09:00. Actual 09:16 records 09:16, and actual 10:30 records 10:30. The arrival delay must be strictly greater than 15 minutes for Late Memo and for actual arrival to replace scheduled arrival. Early arrival currently keeps the scheduled time. Missing actual timing stays unknown. Recorded departure uses actual departure.
- Default signing on is 60 minutes before recorded departure. Default signing off is 60 minutes after recorded arrival. Staff can override either value.
- Maintenance signing on is manual, and signing off defaults to eight hours later. Maintenance duration is eight hours, including midnight crossing.
- TR and LAP are manually selected, with zero duty minutes and no progressive increase. TR eligibility is outside this scope.
- A full calendar day in transit contributes 1,440 minutes and retains the train number. Other duties can have free-text descriptions and manual timings.
- Calculations belong in the backend and must support overnight and multi-day duties, multiple journeys per day, corrected duty minutes, and progressive adjustments. Display time of day as HH:MM, and allow durations above 24 hours.
- The final OT eligibility formula remains pending. Payment, salary, login, a separate employee master, backup, restore, and encryption are outside this scope.

See the [register REST API contract](ot-register-api.md) for register CRUD and manual Postman cases.

The [duty REST API](ot-duty-api.md) runs the shared calculation engine for source edits. Rows reference their entry’s train and timing snapshot. Cross-register transfers remain outside this integration.

The [train API](train-api.md) uses the existing text train-number key and the [station API](station-api.md) uses the existing text station-code key. Station deletion clears matching optional cached train links through the original foreign key. Historical duty snapshots have independent values. Lookup management uses migration 1.

## Migration 2 calculation metadata

Migration 2 adds the following objects. Existing values and IDs are preserved, and historical classifications start unknown.

| Addition                                  | Purpose                                                                                                                              |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `ot_registers.calculation_managed`        | Starts at 0. The first successful calculation-affecting operation activates the register read model.                                 |
| `ot_duty_entries.in_route_classification` | Stores the explicit classification. The default is `unknown`.                                                                        |
| `ot_duty_rows.late_memo_state`            | Stores `required`, `not-required` or `unknown`. The legacy Boolean remains available.                                                |
| `ot_duty_rows.generated`                  | Distinguishes system-generated dates from manually created rows. Existing rows are treated as manual.                                |
| `ot_duty_row_sequence`                    | Allocates permanent row IDs above the legacy maximum and all IDs allocated since the migration. It advances in the duty transaction. |

Existing timing and row columns store calculated output from a completed plan. Effective values, row projections and progressive minutes are derived. Safe incomplete drafts retain source and manual fields. Reading a register never activates its calculations or changes its records.
