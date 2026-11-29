import { application } from "../../../shared/constants/application.js";
import { healthResponseSchema } from "../../../shared/validations/health.js";

export function getHealth(
  name: string = application.name,
  version: string = application.version,
) {
  return healthResponseSchema.parse({
    status: "ok",
    application: name,
    version,
  });
}
