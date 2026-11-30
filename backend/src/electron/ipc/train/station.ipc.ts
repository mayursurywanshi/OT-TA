import { z } from "zod";
import {
  lookupPage,
  lookupQuery,
} from "../../../../../shared/validations/train/common.js";
import {
  createStationBody,
  stationParams,
  stationResponse,
  updateStationBody,
} from "../../../../../shared/validations/train/station.js";
import type { createStationService } from "../../../modules/train/station/station.service.js";
import { requestHandler } from "../common/handler.js";

export function stationHandlers(
  service: ReturnType<typeof createStationService>,
) {
  const id = stationParams.shape.id;
  return {
    "station:create": requestHandler(
      z.tuple([createStationBody]),
      stationResponse,
      service.create,
    ),
    "station:list": requestHandler(
      z.tuple([lookupQuery.default({ page: 1, limit: 20 })]),
      lookupPage(stationResponse),
      service.list,
    ),
    "station:get": requestHandler(z.tuple([id]), stationResponse, service.get),
    "station:update": requestHandler(
      z.tuple([id, updateStationBody]),
      stationResponse,
      service.update,
    ),
    "station:delete": requestHandler(z.tuple([id]), z.null(), (code) => {
      service.delete(code);
      return null;
    }),
  };
}
