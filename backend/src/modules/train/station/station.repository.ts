import type { DatabaseSync } from "node:sqlite";
import type { StationLookup } from "../../../../../shared/types/train/station.js";
import type { CreateStation } from "../../../../../shared/validations/train/station.js";
import {
  createLookupRepository,
  type LookupRow,
} from "../common/lookup.repository.js";

function mapStation(row: LookupRow): StationLookup {
  return {
    stationCode: row.code as string,
    stationName: row.name as string,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

export function createStationRepository(db: DatabaseSync) {
  const repo = createLookupRepository(
    db,
    { table: "stations", key: "code" },
    mapStation,
  );
  return {
    ...repo,
    insert(input: CreateStation) {
      return repo.write(
        "INSERT INTO stations (code, name) VALUES (?, ?) RETURNING *",
        input.stationCode,
        input.stationName,
      );
    },
    update(id: string, name: string, timestamp: string) {
      return repo.write(
        "UPDATE stations SET name = ?, updated_at = ? WHERE code = ? RETURNING *",
        name,
        timestamp,
        id,
      );
    },
  };
}
