import type { DatabaseSync } from "node:sqlite";
import type { TrainLookup } from "../../../../../shared/types/train/train.js";
import {
  createLookupRepository,
  type LookupRow,
} from "../common/lookup.repository.js";

function mapTrain(row: LookupRow): TrainLookup {
  return {
    trainNumber: row.number as string,
    trainName: row.name as string | null,
    fromStationCode: row.from_station_code as string | null,
    toStationCode: row.to_station_code as string | null,
    source: row.source as string | null,
    retrievedAt: row.retrieved_at as string | null,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

export type TrainFields = Omit<TrainLookup, "createdAt" | "updatedAt">;

export function createTrainRepository(db: DatabaseSync) {
  const repo = createLookupRepository(
    db,
    { table: "trains", key: "number" },
    mapTrain,
  );
  return {
    ...repo,
    insert(record: TrainFields) {
      return repo.write(
        `INSERT INTO trains (number, name, from_station_code, to_station_code, source, retrieved_at)
        VALUES (?, ?, ?, ?, ?, ?) RETURNING *`,
        record.trainNumber,
        record.trainName,
        record.fromStationCode,
        record.toStationCode,
        record.source,
        record.retrievedAt,
      );
    },
    update(record: TrainFields, timestamp: string) {
      return repo.write(
        `UPDATE trains SET name = ?, from_station_code = ?, to_station_code = ?, source = ?,
        retrieved_at = ?, updated_at = ? WHERE number = ? RETURNING *`,
        record.trainName,
        record.fromStationCode,
        record.toStationCode,
        record.source,
        record.retrievedAt,
        timestamp,
        record.trainNumber,
      );
    },
  };
}
