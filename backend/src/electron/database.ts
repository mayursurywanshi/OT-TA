import { lstatSync, mkdirSync } from "node:fs";
import { initializeDatabase } from "../database/connection.js";
import { databaseIn } from "../database/location.js";
import { DatabaseError, safeDatabaseError } from "../database/migrations.js";
import { prepareStorage, type resolveStorage } from "./storage.js";

// The Electron main process owns and closes this connection.
export function openDesktopDatabase(
  storage: ReturnType<typeof resolveStorage>,
  packaged: boolean,
  storagePrepared = false,
) {
  try {
    if (!storagePrepared) prepareStorage(storage, packaged);
    try {
      mkdirSync(storage.data, { mode: 0o700 });
    } catch (error) {
      if (!(
        error instanceof Error &&
        "code" in error &&
        error.code === "EEXIST"
      ))
        throw error;
    }
    const entry = lstatSync(storage.data);
    if (!entry.isDirectory() || entry.isSymbolicLink()) {
      throw new DatabaseError("Unsafe desktop data directory.");
    }
    return initializeDatabase(databaseIn(storage.data));
  } catch (error) {
    throw safeDatabaseError(
      error,
      "Unable to initialize the database in the application storage.",
    );
  }
}
