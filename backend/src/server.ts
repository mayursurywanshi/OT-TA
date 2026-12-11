import { once } from "node:events";
import { lstatSync, realpathSync } from "node:fs";
import { createServer, type RequestListener } from "node:http";
import { isAbsolute } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { createApp } from "./app.js";
import { loadEnvironment } from "./config/environment.js";
import { initializeDatabase } from "./database/connection.js";
import { developmentDatabasePath } from "./database/location.js";
import { registerWebDocumentRoutes } from "./modules/ot/printing/web-documents.routes.js";
import { registerWebPdfRoute } from "./modules/ot/printing/web-pdf.routes.js";
import { registerWebLookupRoutes } from "./modules/train/online-lookup/web-lookup.routes.js";
import { safeDatabaseError } from "./database/migrations.js";

// Only an explicit launch-time choice may authorize native storage. Loading
// general application defaults from .env must not select a database.
const nativeWorkspace = process.env.OTTA_NATIVE_WORKSPACE;
let config;
let databaseRoot: string;
try {
  config = loadEnvironment();
  const launchRoot = realpathSync(process.cwd());
  if (config.LISTEN_HOST === "0.0.0.0") {
    databaseRoot = launchRoot;
  } else {
    if (
      !nativeWorkspace ||
      !isAbsolute(nativeWorkspace) ||
      !lstatSync(nativeWorkspace, { throwIfNoEntry: false })?.isDirectory()
    ) {
      throw new Error(
        "Set OTTA_NATIVE_WORKSPACE to an existing absolute disposable directory before starting the native backend.",
      );
    }
    databaseRoot = realpathSync(nativeWorkspace);
    if (databaseRoot === launchRoot) {
      throw new Error(
        "OTTA_NATIVE_WORKSPACE must be separate from the launch directory.",
      );
    }
  }
} catch (error) {
  console.error(
    error instanceof Error ? error.message : "Unable to load configuration.",
  );
  process.exit(1);
}

// Bind the actual HTTP listener before touching the selected database.
// Requests cannot reach application handlers until database and routes are ready.
let dispatch: RequestListener | undefined;
const listener = createServer((request, response) => {
  if (dispatch) return dispatch(request, response);
  response.writeHead(503, { Connection: "close" }).end();
});
try {
  const listening = once(listener, "listening");
  listener.listen(config.BACKEND_PORT, config.LISTEN_HOST);
  await listening;
} catch {
  console.error(
    `Backend could not listen on ${config.LISTEN_HOST}:${config.BACKEND_PORT}.`,
  );
  process.exit(1);
}

let database: DatabaseSync | undefined;
let server: ReturnType<typeof createApp> | undefined;
let stopping: Promise<void> | undefined;
function stop() {
  return (stopping ??= (async () => {
    try {
      await new Promise<void>((resolve, reject) =>
        listener.close((error) => (error ? reject(error) : resolve())),
      );
    } finally {
      try {
        await server?.close();
      } finally {
        database?.close();
      }
    }
  })());
}

try {
  database = initializeDatabase(developmentDatabasePath(databaseRoot, true));
  let handler: RequestListener | undefined;
  server = createApp(config, { connection: database }, (handle) => {
    handler = handle;
    return listener;
  });
  if (config.LISTEN_HOST === "127.0.0.1" && config.NODE_ENV === "development") {
    registerWebLookupRoutes(server, databaseRoot, config.FRONTEND_PORT);
    registerWebPdfRoute(server, databaseRoot, config.FRONTEND_PORT, database);
    registerWebDocumentRoutes(server, databaseRoot, database);
  }
  await server.ready();
  dispatch = handler;
  server.log.info("Backend listening and database ready.");
} catch (error) {
  console.error(
    safeDatabaseError(error, "Unable to initialize the development database.")
      .message,
  );
  await stop().catch(() => console.error("Backend shutdown failed."));
  process.exitCode = 1;
}

function stopOnSignal() {
  void stop().catch(() => {
    console.error("Backend shutdown failed.");
    process.exitCode = 1;
  });
}
process.once("SIGINT", stopOnSignal);
process.once("SIGTERM", stopOnSignal);
