import type { DatabaseSync } from "node:sqlite";
import type {
  CreateStation,
  UpdateStation,
} from "../../../../../shared/validations/train/station.js";
import type { LookupQuery } from "../../../../../shared/validations/train/common.js";
import { transaction } from "../../../database/migrations.js";
import { LookupError, lookupOperation } from "../common/lookup.errors.js";
import { createStationRepository } from "./station.repository.js";

export function createStationService(db: DatabaseSync) {
  const repo = createStationRepository(db);
  function requireStation(id: string) {
    const row = repo.get(id);
    if (!row) throw new LookupError("STATION_NOT_FOUND");
    return row;
  }
  return {
    create: (input: CreateStation) =>
      lookupOperation(() =>
        transaction(db, () => {
          const stationCode = input.stationCode.trim().toUpperCase();
          if (repo.get(stationCode))
            throw new LookupError("STATION_ALREADY_EXISTS");
          return repo.insert({ ...input, stationCode });
        }),
      ),
    get: (id: string) => lookupOperation(() => requireStation(id)),
    list: (query: LookupQuery) => lookupOperation(() => repo.list(query)),
    update: (id: string, patch: UpdateStation) =>
      lookupOperation(() =>
        transaction(db, () => {
          const current = requireStation(id);
          return repo.update(
            current.stationCode,
            patch.stationName ?? current.stationName,
            new Date(
              Math.max(Date.now(), Date.parse(current.updatedAt) + 1),
            ).toISOString(),
          );
        }),
      ),
    delete: (id: string) =>
      lookupOperation(() =>
        transaction(db, () => repo.delete(requireStation(id).stationCode)),
      ),
  };
}
