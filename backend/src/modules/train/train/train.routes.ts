import type { FastifyInstance } from "fastify";
import {
  createTrainBody,
  updateTrainBody,
  trainParams,
  trainResponse,
} from "../../../../../shared/validations/train/train.js";
import { registerLookupRoutes } from "../common/lookup.routes.js";
import type { createTrainService } from "./train.service.js";

export function registerTrainRoutes(
  app: FastifyInstance,
  service: ReturnType<typeof createTrainService>,
) {
  registerLookupRoutes(
    app,
    "/api/trains",
    {
      create: createTrainBody,
      update: updateTrainBody,
      params: trainParams,
      response: trainResponse,
    },
    service,
    (record) => record.trainNumber,
  );
}
