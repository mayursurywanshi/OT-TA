import { stationResponse } from "../../../../../shared/validations/train/station.js";
import { createLookupApi } from "../common/lookup-api.js";

export const stationApi = createLookupApi(
  "/api/stations",
  stationResponse,
  (bridge) => bridge.station,
);
