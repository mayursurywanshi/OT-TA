import { trainResponse } from "../../../../../shared/validations/train/train.js";
import { createLookupApi } from "../common/lookup-api.js";

export const trainApi = createLookupApi(
  "/api/trains",
  trainResponse,
  (bridge) => bridge.train,
);
