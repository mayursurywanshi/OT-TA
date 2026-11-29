import type { FastifyInstance } from "fastify";
import type { Environment } from "../config/environment.js";
import { getHealth } from "../services/health.js";

export function registerHealthRoute(
  server: FastifyInstance,
  config: Environment,
) {
  server.get("/api/health", () =>
    getHealth(config.APP_NAME, config.APP_VERSION),
  );
}
