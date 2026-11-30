import type { DatabaseSync } from "node:sqlite";
import type { DutyEntry } from "../../../../../shared/types/ot/duty-entry.js";
import type {
  CreateDuty,
  DutyHeader,
  DutyList,
  UpdateDuty,
} from "../../../../../shared/validations/ot/duty-entry.js";
import { transaction } from "../../../database/migrations.js";
import { createDutyRepository } from "./duty.repository.js";
import { RegisterError, registerOperation } from "../common/ot.errors.js";

function writableHeader(entry: DutyEntry): DutyHeader {
  return {
    dutyType: entry.type,
    dutyDate: entry.dutyDate,
    journeyDate: entry.journeyDate,
    description: entry.description,
    trainNumber: entry.train.number,
    trainName: entry.train.name,
    fromStationCode: entry.train.from.code,
    fromStationName: entry.train.from.name,
    toStationCode: entry.train.to.code,
    toStationName: entry.train.to.name,
    trainSource: entry.train.source,
    trainRetrievedAt: entry.train.retrievedAt,
    scheduledDepartureAt: entry.timings.scheduledDepartureAt,
    scheduledArrivalAt: entry.timings.scheduledArrivalAt,
    actualDepartureAt: entry.timings.actualDepartureAt,
    actualArrivalAt: entry.timings.actualArrivalAt,
    manualSignOnAt: entry.overrides.signOnAt,
    manualSignOffAt: entry.overrides.signOffAt,
  };
}

const trainFields = [
  "journeyDate",
  "trainNumber",
  "trainName",
  "fromStationCode",
  "fromStationName",
  "toStationCode",
  "toStationName",
  "trainSource",
  "trainRetrievedAt",
  "scheduledDepartureAt",
  "scheduledArrivalAt",
  "actualDepartureAt",
  "actualArrivalAt",
] as const satisfies readonly (keyof DutyHeader)[];
const calculationInputs = [
  "dutyType",
  "dutyDate",
  "journeyDate",
  "trainNumber",
  "fromStationCode",
  "toStationCode",
  "scheduledDepartureAt",
  "scheduledArrivalAt",
  "actualDepartureAt",
  "actualArrivalAt",
  "manualSignOnAt",
  "manualSignOffAt",
] as const satisfies readonly (keyof DutyHeader)[];

function isZeroDuty(type: DutyHeader["dutyType"]) {
  return type === "TR" || type === "LAP";
}

function validate(
  header: DutyHeader,
  rows: readonly { dutyDate: string; manualDutyMinutes?: number | null }[],
  period: { from: string; to: string },
) {
  for (const date of [header.dutyDate, ...rows.map((row) => row.dutyDate)]) {
    if (date < period.from || date > period.to)
      throw new RegisterError("DUTY_DATE_OUTSIDE_PERIOD");
  }
  if (new Set(rows.map((row) => row.dutyDate)).size !== rows.length) {
    throw new RegisterError("DUTY_ROW_DATE_CONFLICT");
  }
  if (
    header.dutyType !== "TRAIN_DUTY" &&
    header.dutyType !== "IN_ROUTE" &&
    trainFields.some((key) => header[key] != null)
  ) {
    throw new RegisterError("DUTY_TYPE_FIELDS");
  }
  if (
    isZeroDuty(header.dutyType) &&
    (header.manualSignOnAt ||
      header.manualSignOffAt ||
      rows.some((row) => (row.manualDutyMinutes ?? 0) > 0))
  ) {
    throw new RegisterError("DUTY_TYPE_FIELDS");
  }
  for (const [start, end] of [
    [header.scheduledDepartureAt, header.scheduledArrivalAt],
    [header.actualDepartureAt, header.actualArrivalAt],
    [header.manualSignOnAt, header.manualSignOffAt],
  ]) {
    if (start && end && start > end)
      throw new RegisterError("DUTY_TIME_SEQUENCE");
  }
}

export function createDutyService(database: DatabaseSync) {
  const repo = createDutyRepository(database);
  const operation = <T>(work: () => T) =>
    registerOperation(work, "DUTY_CONSTRAINT");
  function requireRegister(id: number) {
    const register = repo.register(id);
    if (!register) throw new RegisterError("REGISTER_NOT_FOUND");
    return register;
  }
  function requireEntry(id: number) {
    const entry = repo.get(id);
    if (!entry) throw new RegisterError("DUTY_ENTRY_NOT_FOUND");
    return entry;
  }
  const detail = (id: number) => ({ ...requireEntry(id), rows: repo.rows(id) });
  return {
    create: (register: number, { rows = [], ...header }: CreateDuty) =>
      operation(() =>
        transaction(database, () => {
          validate(header, rows, requireRegister(register));
          const id = repo.insert(register, header);
          for (const row of rows)
            repo.insertRow(register, id, row, isZeroDuty(header.dutyType));
          return detail(id);
        }),
      ),
    get: (id: number) =>
      operation(() => transaction(database, () => detail(id))),
    list: (register: number, query: DutyList) =>
      operation(() =>
        transaction(database, () => {
          requireRegister(register);
          return { items: repo.list(register, query) };
        }),
      ),
    update: (id: number, { rows, ...patch }: UpdateDuty) =>
      operation(() =>
        transaction(database, () => {
          const entry = requireEntry(id);
          const current = writableHeader(entry);
          const merged = { ...current, ...patch };
          const existing = repo.rows(id);
          const byId = new Map(existing.map((row) => [row.id, row]));
          const changes = rows?.update ?? [];
          const removal = rows?.remove ?? [];
          const additions = rows?.add ?? [];
          const touched = [...removal, ...changes.map((row) => row.id)];
          if (
            new Set(touched).size !== touched.length ||
            touched.some((rowId) => !byId.has(rowId))
          ) {
            throw new RegisterError("DUTY_ROW_ASSOCIATION");
          }
          const changesById = new Map(changes.map((row) => [row.id, row]));
          const removed = new Set(removal);
          const finalRows = existing
            .filter((row) => !removed.has(row.id))
            .map((row) => {
              return {
                dutyDate: row.dutyDate,
                manualDutyMinutes: row.overrides.dutyMinutes,
                ...changesById.get(row.id),
              };
            });
          validate(
            merged,
            [...finalRows, ...additions],
            requireRegister(entry.registerId),
          );
          const timestamp = new Date(
            Math.max(Date.now(), Date.parse(entry.updatedAt) + 1),
          ).toISOString();
          const invalidate = calculationInputs.some(
            (key) => (current[key] ?? null) !== (merged[key] ?? null),
          );
          const rowDatesChanged =
            removal.length ||
            additions.length ||
            changes.some(
              (row) =>
                row.dutyDate !== undefined &&
                row.dutyDate !== byId.get(row.id)?.dutyDate,
            );
          // Preserve the distinction between removed rows and newly added rows in this patch.
          const firstNewId = additions.length ? repo.nextRowId() : 0;
          repo.update(id, patch, timestamp, invalidate);
          for (const rowId of removal) repo.deleteRow(rowId);
          for (const row of changes) {
            const existingRow = byId.get(row.id);
            if (!existingRow) throw new RegisterError("DUTY_ROW_ASSOCIATION");
            repo.updateRow(existingRow, row, timestamp);
          }
          const zero = isZeroDuty(merged.dutyType);
          for (const [index, row] of additions.entries()) {
            repo.insertRow(entry.registerId, id, row, zero, firstNewId + index);
          }
          if (invalidate || rowDatesChanged)
            repo.invalidateRows(id, zero, timestamp);
          return detail(id);
        }),
      ),
    delete: (id: number) =>
      operation(() =>
        transaction(database, () => {
          requireEntry(id);
          repo.delete(id);
        }),
      ),
  };
}
