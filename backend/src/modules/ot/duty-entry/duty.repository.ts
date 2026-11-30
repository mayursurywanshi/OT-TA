import type { DatabaseSync, SQLInputValue, SQLOutputValue } from "node:sqlite";
import type {
  CalendarDutyRow,
  DutyEntry,
  DutyType,
} from "../../../../../shared/types/ot/duty-entry.js";
import type {
  DutyHeader,
  DutyList,
  DutyRowInput,
} from "../../../../../shared/validations/ot/duty-entry.js";

type Row = Record<string, SQLOutputValue>;

const headerColumns = {
  dutyType: "duty_type",
  dutyDate: "duty_date",
  journeyDate: "journey_date",
  description: "description",
  trainNumber: "train_number",
  trainName: "train_name",
  fromStationCode: "from_station_code",
  fromStationName: "from_station_name",
  toStationCode: "to_station_code",
  toStationName: "to_station_name",
  trainSource: "train_source",
  trainRetrievedAt: "train_retrieved_at",
  scheduledDepartureAt: "scheduled_departure_at",
  scheduledArrivalAt: "scheduled_arrival_at",
  actualDepartureAt: "actual_departure_at",
  actualArrivalAt: "actual_arrival_at",
  manualSignOnAt: "manual_sign_on_at",
  manualSignOffAt: "manual_sign_off_at",
} as const satisfies Record<keyof DutyHeader, string>;
const rowColumns = {
  dutyDate: "duty_date",
  manualDutyMinutes: "manual_duty_minutes",
  progressiveOverrideMinutes: "progressive_override_minutes",
  outStationRestMinutes: "out_station_rest_minutes",
  homeStationRestMinutes: "home_station_rest_minutes",
  periodicRestMinutes: "periodic_rest_minutes",
  nightInBed: "night_in_bed",
  periodicRestNote: "periodic_rest_note",
} as const satisfies Record<keyof DutyRowInput, string>;

function bind<T extends object>(input: T, columns: Record<string, string>) {
  const fields: [string, SQLInputValue][] = [];
  for (const [key, column] of Object.entries(columns)) {
    const value: unknown = input[key as keyof T];
    if (value !== undefined)
      fields.push([
        column,
        typeof value === "boolean" ? Number(value) : (value as SQLInputValue),
      ]);
  }
  return fields;
}

export function mapDuty(row: Row): DutyEntry {
  const str = (column: string) => row[column] as string | null;
  return {
    id: row.id as number,
    registerId: row.register_id as number,
    order: row.entry_order as number,
    type: row.duty_type as DutyType,
    dutyDate: row.duty_date as string,
    description: str("description"),
    journeyDate: str("journey_date"),
    train: {
      number: str("train_number"),
      name: str("train_name"),
      from: { code: str("from_station_code"), name: str("from_station_name") },
      to: { code: str("to_station_code"), name: str("to_station_name") },
      source: str("train_source"),
      retrievedAt: str("train_retrieved_at"),
    },
    timings: {
      scheduledDepartureAt: str("scheduled_departure_at"),
      scheduledArrivalAt: str("scheduled_arrival_at"),
      actualDepartureAt: str("actual_departure_at"),
      actualArrivalAt: str("actual_arrival_at"),
      recordedDepartureAt: str("recorded_departure_at"),
      recordedArrivalAt: str("recorded_arrival_at"),
      calculatedSignOnAt: str("calculated_sign_on_at"),
      calculatedSignOffAt: str("calculated_sign_off_at"),
      departureDelayMinutes: row.departure_delay_minutes as number | null,
      arrivalDelayMinutes: row.arrival_delay_minutes as number | null,
    },
    overrides: {
      signOnAt: str("manual_sign_on_at"),
      signOffAt: str("manual_sign_off_at"),
    },
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

function mapRow(row: Row): CalendarDutyRow {
  const number = (column: string) => row[column] as number | null;
  return {
    id: row.id as number,
    registerId: row.register_id as number,
    dutyEntryId: row.duty_entry_id as number,
    dutyDate: row.duty_date as string,
    order: row.row_order as number,
    runningMinutes: number("running_minutes"),
    calculatedDutyMinutes: number("calculated_duty_minutes"),
    lateMemo: row.late_memo === 1,
    overrides: {
      dutyMinutes: number("manual_duty_minutes"),
      progressiveMinutes: number("progressive_override_minutes"),
    },
    rest: {
      outStationMinutes: number("out_station_rest_minutes"),
      homeStationMinutes: number("home_station_rest_minutes"),
      periodicMinutes: number("periodic_rest_minutes"),
      nightInBed: row.night_in_bed === null ? null : row.night_in_bed === 1,
      periodicNote: row.periodic_rest_note as string | null,
    },
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

const resetHeader = [
  "recorded_departure_at",
  "recorded_arrival_at",
  "calculated_sign_on_at",
  "calculated_sign_off_at",
  "departure_delay_minutes",
  "arrival_delay_minutes",
] as const;

export function createDutyRepository(database: DatabaseSync) {
  // Table names and field names come solely from the fixed internal maps above.
  function insert(
    table: "ot_duty_entries" | "ot_duty_rows",
    fields: [string, SQLInputValue][],
  ) {
    const result = database
      .prepare(
        `INSERT INTO ${table} (${fields.map(([name]) => name).join(",")})
      VALUES (${fields.map(() => "?").join(",")}) RETURNING id`,
      )
      .get(...fields.map(([, value]) => value));
    return result?.id as number;
  }
  function update(
    table: "ot_duty_entries" | "ot_duty_rows",
    id: number,
    fields: [string, SQLInputValue][],
  ) {
    database
      .prepare(
        `UPDATE ${table} SET ${fields.map(([name]) => name + " = ?").join(",")} WHERE id = ?`,
      )
      .run(...fields.map(([, value]) => value), id);
  }
  const nextRowOrder = (register: number, date: string) =>
    database
      .prepare(
        "SELECT coalesce(max(row_order), -1) + 1 AS next FROM ot_duty_rows WHERE register_id = ? AND duty_date = ?",
      )
      .get(register, date)?.next as number;
  return {
    register(id: number) {
      const candidate = database
        .prepare("SELECT period_from, period_to FROM ot_registers WHERE id = ?")
        .get(id);
      return (
        candidate && {
          from: candidate.period_from as string,
          to: candidate.period_to as string,
        }
      );
    },
    get(id: number) {
      const candidate = database
        .prepare("SELECT * FROM ot_duty_entries WHERE id = ?")
        .get(id);
      return candidate && mapDuty(candidate);
    },
    rows(id: number) {
      return database
        .prepare(
          "SELECT * FROM ot_duty_rows WHERE duty_entry_id = ? ORDER BY duty_date, row_order, id",
        )
        .all(id)
        .map(mapRow);
    },
    list(id: number, { date, dutyType }: DutyList) {
      const entries = database
        .prepare(
          `SELECT * FROM ot_duty_entries AS e WHERE register_id = ?
        AND (? IS NULL OR duty_type = ?)
        AND (? IS NULL OR duty_date = ? OR EXISTS (
          SELECT 1 FROM ot_duty_rows WHERE duty_entry_id = e.id AND duty_date = ?
        )) ORDER BY duty_date, entry_order, id`,
        )
        .all(
          id,
          dutyType ?? null,
          dutyType ?? null,
          date ?? null,
          date ?? null,
          date ?? null,
        );
      const byEntry = new Map<number, CalendarDutyRow[]>();
      for (const row of database
        .prepare(
          "SELECT * FROM ot_duty_rows WHERE register_id = ? ORDER BY duty_date, row_order, id",
        )
        .all(id)
        .map(mapRow)) {
        const rows = byEntry.get(row.dutyEntryId);
        if (rows) rows.push(row);
        else byEntry.set(row.dutyEntryId, [row]);
      }
      return entries.map((entry) => ({
        ...mapDuty(entry),
        rows: byEntry.get(entry.id as number) ?? [],
      }));
    },
    insert(register: number, input: DutyHeader) {
      const order = database
        .prepare(
          "SELECT coalesce(max(entry_order), -1) + 1 AS next FROM ot_duty_entries WHERE register_id = ?",
        )
        .get(register)?.next as number;
      return insert("ot_duty_entries", [
        ["register_id", register],
        ["entry_order", order],
        ...bind(input, headerColumns),
      ]);
    },
    update(
      id: number,
      patch: Partial<DutyHeader>,
      timestamp: string,
      invalidate: boolean,
    ) {
      const fields = bind(patch, headerColumns);
      if (invalidate) for (const key of resetHeader) fields.push([key, null]);
      update("ot_duty_entries", id, [...fields, ["updated_at", timestamp]]);
    },
    nextRowId() {
      return database
        .prepare("SELECT coalesce(max(id), 0) + 1 AS next FROM ot_duty_rows")
        .get()?.next as number;
    },
    insertRow(
      register: number,
      entry: number,
      input: DutyRowInput,
      zeroDuty: boolean,
      id?: number,
    ) {
      insert("ot_duty_rows", [
        ["id", id ?? null],
        ["register_id", register],
        ["duty_entry_id", entry],
        ["row_order", nextRowOrder(register, input.dutyDate)],
        ["calculated_duty_minutes", zeroDuty ? 0 : null],
        ...bind(input, rowColumns),
      ]);
    },
    updateRow(
      current: CalendarDutyRow,
      patch: Partial<DutyRowInput>,
      timestamp: string,
    ) {
      const fields = bind(patch, rowColumns);
      if (patch.dutyDate && patch.dutyDate !== current.dutyDate) {
        fields.push([
          "row_order",
          nextRowOrder(current.registerId, patch.dutyDate),
        ]);
      }
      update("ot_duty_rows", current.id, [
        ...fields,
        ["updated_at", timestamp],
      ]);
    },
    invalidateRows(id: number, zeroDuty: boolean, timestamp: string) {
      database
        .prepare(
          `UPDATE ot_duty_rows SET running_minutes = NULL, calculated_duty_minutes = ?,
        late_memo = 0, updated_at = ? WHERE duty_entry_id = ?
        AND (running_minutes IS NOT NULL OR calculated_duty_minutes IS NOT ? OR late_memo <> 0)`,
        )
        .run(zeroDuty ? 0 : null, timestamp, id, zeroDuty ? 0 : null);
    },
    deleteRow(id: number) {
      database.prepare("DELETE FROM ot_duty_rows WHERE id = ?").run(id);
    },
    delete(id: number) {
      database.prepare("DELETE FROM ot_duty_entries WHERE id = ?").run(id);
    },
  };
}
