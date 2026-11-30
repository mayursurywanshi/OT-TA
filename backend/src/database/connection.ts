import { DatabaseSync } from "node:sqlite";
import { DatabaseError, migrate, safeDatabaseError } from "./migrations.js";

export function openDatabase(filename: string, readOnly = false) {
  let database: DatabaseSync | undefined;
  try {
    database = new DatabaseSync(filename, {
      readOnly,
      enableForeignKeyConstraints: true,
      enableDoubleQuotedStringLiterals: false,
      allowExtension: false,
    });
    database.exec(
      "PRAGMA busy_timeout = 3000; PRAGMA trusted_schema = OFF; PRAGMA temp_store = MEMORY;",
    );
    if (!readOnly) {
      const journal = database
        .prepare("PRAGMA journal_mode")
        .get()?.journal_mode;
      database.exec("PRAGMA synchronous = EXTRA;");
      if (
        journal !== (filename === ":memory:" ? "memory" : "delete") ||
        database.prepare("PRAGMA synchronous").get()?.synchronous !== 3
      ) {
        throw new DatabaseError(
          "Database requires the default DELETE rollback journal mode.",
        );
      }
    }
    if (database.prepare("PRAGMA foreign_keys").get()?.foreign_keys !== 1) {
      throw new Error("SQLite foreign keys unavailable.");
    }
    return database;
  } catch (error) {
    database?.close();
    throw safeDatabaseError(
      error,
      "Unable to open or configure local database.",
    );
  }
}

export function initializeDatabase(filename: string) {
  const database = openDatabase(filename);
  try {
    migrate(database);
    return database;
  } catch (error) {
    database.close();
    throw error;
  }
}
