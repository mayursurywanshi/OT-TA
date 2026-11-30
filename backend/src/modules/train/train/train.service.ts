import type { DatabaseSync } from "node:sqlite";
import type {
  CreateTrain,
  UpdateTrain,
} from "../../../../../shared/validations/train/train.js";
import type { LookupQuery } from "../../../../../shared/validations/train/common.js";
import { transaction } from "../../../database/migrations.js";
import { LookupError, lookupOperation } from "../common/lookup.errors.js";
import { createStationRepository } from "../station/station.repository.js";
import { createTrainRepository } from "./train.repository.js";

export function createTrainService(db: DatabaseSync) {
  const repo = createTrainRepository(db);
  const stations = createStationRepository(db);
  function requireTrain(id: string) {
    const row = repo.get(id);
    if (!row) throw new LookupError("TRAIN_NOT_FOUND");
    return row;
  }
  function stationReference(id: string | null) {
    if (id === null) return null;
    const station = stations.get(id);
    if (!station) throw new LookupError("TRAIN_STATION_NOT_FOUND");
    return station.stationCode;
  }
  return {
    create: (input: CreateTrain) =>
      lookupOperation(() =>
        transaction(db, () => {
          if (repo.get(input.trainNumber))
            throw new LookupError("TRAIN_ALREADY_EXISTS");
          return repo.insert({
            trainNumber: input.trainNumber,
            trainName: input.trainName ?? null,
            fromStationCode: stationReference(input.fromStationCode ?? null),
            toStationCode: stationReference(input.toStationCode ?? null),
            source: input.source ?? null,
            retrievedAt: input.retrievedAt ?? null,
          });
        }),
      ),
    get: (id: string) => lookupOperation(() => requireTrain(id)),
    list: (query: LookupQuery) => lookupOperation(() => repo.list(query)),
    update: (id: string, patch: UpdateTrain) =>
      lookupOperation(() =>
        transaction(db, () => {
          const current = requireTrain(id);
          const merged = { ...current, ...patch };
          return repo.update(
            {
              ...merged,
              fromStationCode: stationReference(merged.fromStationCode),
              toStationCode: stationReference(merged.toStationCode),
            },
            new Date(
              Math.max(Date.now(), Date.parse(current.updatedAt) + 1),
            ).toISOString(),
          );
        }),
      ),
    delete: (id: string) =>
      lookupOperation(() =>
        transaction(db, () => repo.delete(requireTrain(id).trainNumber)),
      ),
  };
}
