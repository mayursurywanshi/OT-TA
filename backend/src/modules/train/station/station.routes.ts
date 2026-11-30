import type { FastifyInstance } from "fastify";
import {
  createStationBody,
  updateStationBody,
  stationParams,
  stationResponse,
} from "../../../../../shared/validations/train/station.js";
import { registerLookupRoutes } from "../common/lookup.routes.js";
import type { createStationService } from "./station.service.js";

export function registerStationRoutes(
  app: FastifyInstance,
  service: ReturnType<typeof createStationService>,
) {
  registerLookupRoutes(
    app,
    "/api/stations",
    {
      create: createStationBody,
      update: updateStationBody,
      params: stationParams,
      response: stationResponse,
    },
    service,
    (record) => record.stationCode,
  );
}
