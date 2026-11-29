import { createApp } from "./app.js";
import { loadEnvironment } from "./config/environment.js";

let config;
try {
  config = loadEnvironment();
} catch (error) {
  console.error(
    error instanceof Error ? error.message : "Unable to load configuration.",
  );
  process.exit(1);
}

const server = createApp(config);

async function stop() {
  try {
    await server.close();
  } catch {
    console.error("Backend shutdown failed.");
    process.exitCode = 1;
  }
}

process.once("SIGINT", () => void stop());
process.once("SIGTERM", () => void stop());

try {
  await server.listen({ host: config.LISTEN_HOST, port: config.BACKEND_PORT });
} catch {
  console.error(
    `Backend could not listen on ${config.LISTEN_HOST}:${config.BACKEND_PORT}.`,
  );
  await stop();
  process.exitCode = 1;
}
