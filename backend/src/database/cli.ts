import { initializeDatabase, openDatabase } from "./connection.js";
import { developmentDatabasePath } from "./location.js";
import { databaseHealth, safeDatabaseError } from "./migrations.js";

try {
  const command = process.argv[2];
  if (
    process.argv.length !== 3 ||
    !["init", "migrate", "status"].includes(command ?? "")
  ) {
    throw new Error("Invalid database command.");
  }
  const readOnly = command === "status";
  const path = developmentDatabasePath(process.cwd(), !readOnly);
  const database = readOnly
    ? openDatabase(path, true)
    : initializeDatabase(path);
  try {
    const status = databaseHealth(database);
    console.log(
      `Development database healthy. Schema ${status.version}/${status.latestVersion}.`,
    );
  } finally {
    database.close();
  }
} catch (error) {
  console.error(
    safeDatabaseError(
      error,
      "Development database unavailable. Run db:init for a new database.",
    ).message,
  );
  process.exitCode = 1;
}
