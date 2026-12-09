import type { ZodType } from "zod";
import type { DatabaseSync } from "node:sqlite";
import Fastify, { LogController, type FastifyServerFactory } from "fastify";
import type { Environment } from "./config/environment.js";
import { registerHealthRoute } from "./routes/health.js";

import { registerDutyRoutes } from "./modules/ot/duty-entry/duty.routes.js";
import { createDutyService } from "./modules/ot/duty-entry/duty.service.js";
import { RegisterError } from "./modules/ot/common/ot.errors.js";
import { registerOtRoutes } from "./modules/ot/register/register.routes.js";
import { createRegisterService } from "./modules/ot/register/register.service.js";

import { LookupError } from "./modules/train/common/lookup.errors.js";
import { registerStationRoutes } from "./modules/train/station/station.routes.js";
import { createStationService } from "./modules/train/station/station.service.js";
import { registerTrainRoutes } from "./modules/train/train/train.routes.js";
import { createTrainService } from "./modules/train/train/train.service.js";

export function createApp(
  config: Environment,
  database?: { connection: DatabaseSync; owned?: boolean },
  serverFactory?: FastifyServerFactory,
) {
  const server = Fastify({
    logger: config.NODE_ENV !== "test",
    ...(serverFactory && { serverFactory }),
    logController: new LogController({ disableRequestLogging: true }),
  });

  server.setNotFoundHandler((_request, reply) =>
    reply
      .code(404)
      .send({ error: { code: "NOT_FOUND", message: "Route not found." } }),
  );

  server.setErrorHandler((error, _request, reply) => {
    if (error instanceof RegisterError || error instanceof LookupError) {
      return reply.code(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          ...(error instanceof RegisterError && error.issues
            ? { issues: error.issues }
            : {}),
        },
      });
    }
    const status =
      typeof error === "object" && error !== null && "statusCode" in error
        ? error.statusCode
        : undefined;
    if (
      typeof status === "number" &&
      Number.isInteger(status) &&
      status >= 400 &&
      status < 500
    ) {
      return reply.code(status).send({
        error: {
          code: "REQUEST_ERROR",
          message: "The request could not be processed.",
        },
      });
    }
    server.log.error("Unhandled application error");
    return reply.code(500).send({
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected error occurred.",
      },
    });
  });

  registerHealthRoute(server, config);
  if (database) {
    if (database.owned) {
      server.addHook("onClose", async () => database.connection.close());
    }
    const service = createRegisterService(database.connection);
    server.register(async (scope) => {
      scope.setValidatorCompiler(({ schema }) => (data: unknown) => {
        const result = (schema as ZodType).safeParse(data);
        return result.success
          ? { value: result.data }
          : { error: new Error("Invalid request.") };
      });
      await registerOtRoutes(scope, service);
      await registerDutyRoutes(scope, createDutyService(database.connection));
      registerTrainRoutes(scope, createTrainService(database.connection));
      registerStationRoutes(scope, createStationService(database.connection));
    });
  }
  return server;
}
