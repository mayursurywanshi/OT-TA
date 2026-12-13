import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { initialMigration } from "./migrations/001-initial.js";

import { dutyCalculationMigration } from "./migrations/002-duty-calculation.js";

import { printedDocumentsMigration } from "./migrations/003-printed-documents.js";

export interface Migration {
  version: number;
  name: string;
  sql: string;
}

import { continuousDutyMigration } from "./migrations/004-continuous-duty.js";

import { manualTrainRecordMigration } from "./migrations/005-manual-train-record.js";

const migrations: readonly Migration[] = [
  initialMigration,
  dutyCalculationMigration,
  printedDocumentsMigration,
  continuousDutyMigration,
  manualTrainRecordMigration,
];

export class DatabaseError extends Error {}

export function safeDatabaseError(error: unknown, message: string) {
  if (error instanceof DatabaseError) return error;
  const code =
    error instanceof Error && "errcode" in error ? error.errcode : undefined;
  if (typeof code === "number" && [5, 6].includes(code & 255)) {
    return new DatabaseError(
      "Database is busy. Close the other operation and retry.",
    );
  }
  return new DatabaseError(message);
}

export function transaction<T>(
  database: DatabaseSync,
  work: () => T,
  mode: "write" | "read" = "write",
): T {
  database.exec(mode === "read" ? "BEGIN" : "BEGIN IMMEDIATE");
  try {
    const result = work();
    database.exec("COMMIT");
    return result;
  } catch (error) {
    if (database.isTransaction) {
      try {
        database.exec("ROLLBACK");
      } catch {
        throw new DatabaseError(
          "Database rollback failed. Close this connection.",
        );
      }
    }
    throw error;
  }
}

const checksum = (migration: Migration) =>
  createHash("sha256").update(migration.sql).digest("hex");

function trackedVersion(database: DatabaseSync, ordered: readonly Migration[]) {
  const rows = database
    .prepare(
      "SELECT version, name, checksum FROM schema_migrations ORDER BY version",
    )
    .all();
  for (const [index, row] of rows.entries()) {
    const expected = ordered[index];
    if (
      !expected ||
      row.version !== expected.version ||
      row.name !== expected.name ||
      row.checksum !== checksum(expected)
    ) {
      throw new DatabaseError(
        "Database migration history is newer or incompatible.",
      );
    }
  }
  return rows.length;
}

export function migrate(
  database: DatabaseSync,
  ordered: readonly Migration[] = migrations,
) {
  try {
    if (ordered.some((migration, index) => migration.version !== index + 1)) {
      throw new DatabaseError(
        "Database migration versions must be consecutive.",
      );
    }
    return transaction(database, () => {
      const ledger = database
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name = 'schema_migrations' AND type = 'table'",
        )
        .get();
      if (!ledger) {
        const existing = database
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*' LIMIT 1",
          )
          .get();
        if (existing)
          throw new DatabaseError(
            "Existing database has no recognized migration history.",
          );
        database.exec(`
          CREATE TABLE schema_migrations (
            version INTEGER PRIMARY KEY CHECK (version > 0),
            name TEXT NOT NULL UNIQUE,
            checksum TEXT NOT NULL CHECK (length(checksum) = 64),
            applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
          ) STRICT;
        `);
      }

      const previous = trackedVersion(database, ordered);
      const record = database.prepare(
        "INSERT INTO schema_migrations (version, name, checksum) VALUES (?, ?, ?)",
      );
      for (const migration of ordered.slice(previous)) {
        database.exec(migration.sql);
        record.run(migration.version, migration.name, checksum(migration));
      }
      if (database.prepare("PRAGMA foreign_key_check").get()) {
        throw new DatabaseError("Database foreign key verification failed.");
      }
      return ordered.length;
    });
  } catch (error) {
    throw safeDatabaseError(
      error,
      "Database migration failed. Existing data was not reset.",
    );
  }
}

export function databaseHealth(database: DatabaseSync) {
  try {
    const version = trackedVersion(database, migrations);
    const { integrity_check: integrity } =
      database.prepare("PRAGMA integrity_check(1)").get() ?? {};
    const foreignKeys = database
      .prepare("PRAGMA foreign_keys")
      .get()?.foreign_keys;
    if (
      integrity !== "ok" ||
      foreignKeys !== 1 ||
      database.prepare("PRAGMA foreign_key_check").get()
    ) {
      throw new DatabaseError("Database health verification failed.");
    }
    return { version, latestVersion: migrations.length };
  } catch (error) {
    throw safeDatabaseError(
      error,
      "Database status is unavailable. Initialize the development database first.",
    );
  }
}
