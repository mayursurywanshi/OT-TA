import { z } from "zod";
import {
  lookupPage,
  lookupQuery,
} from "../../../../../shared/validations/train/common.js";
import {
  createTrainBody,
  trainParams,
  trainResponse,
  updateTrainBody,
} from "../../../../../shared/validations/train/train.js";
import type { createTrainService } from "../../../modules/train/train/train.service.js";
import { requestHandler } from "../common/handler.js";

export function trainHandlers(service: ReturnType<typeof createTrainService>) {
  const id = trainParams.shape.id;
  return {
    "train:create": requestHandler(
      z.tuple([createTrainBody]),
      trainResponse,
      service.create,
    ),
    "train:list": requestHandler(
      z.tuple([lookupQuery.default({ page: 1, limit: 20 })]),
      lookupPage(trainResponse),
      service.list,
    ),
    "train:get": requestHandler(z.tuple([id]), trainResponse, service.get),
    "train:update": requestHandler(
      z.tuple([id, updateTrainBody]),
      trainResponse,
      service.update,
    ),
    "train:delete": requestHandler(z.tuple([id]), z.null(), (number) => {
      service.delete(number);
      return null;
    }),
  };
}
