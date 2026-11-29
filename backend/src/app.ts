import Fastify, { LogController } from "fastify";
import type { Environment } from "./config/environment.js";
import { registerHealthRoute } from "./routes/health.js";

export function createApp(config: Environment) {
  const server = Fastify({
    logger: config.NODE_ENV !== "test",
    logController: new LogController({ disableRequestLogging: true }),
  });

  server.setNotFoundHandler((_request, reply) =>
    reply
      .code(404)
      .send({ error: { code: "NOT_FOUND", message: "Route not found." } }),
  );

  server.setErrorHandler((error, _request, reply) => {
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
  return server;
}
