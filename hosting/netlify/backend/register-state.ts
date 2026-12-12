import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import { initializeDatabase } from "../../../backend/src/database/connection.js";

export interface DatabaseClient {
  query(
    sql: string,
    values?: unknown[],
  ): Promise<{ rows: Record<string, unknown>[] }>;
}

export interface DatabasePool extends DatabaseClient {
  connect(): Promise<DatabaseClient & { release(discard?: boolean): void }>;
}

// PostgreSQL is authoritative. SQLite is a per-request, in-memory execution
// adapter for the existing synchronous services, constraints and calculations.
const tables = [
  "ot_registers",
  "stations",
  "trains",
  "ot_duty_entries",
  "ot_duty_rows",
  "ot_duty_row_sequence",
] as const;
type Snapshot = { schema: string; tables: SQLInputValue[][][] };

function schemaVersion(db: DatabaseSync) {
  return db
    .prepare("SELECT checksum FROM schema_migrations ORDER BY version")
    .all()
    .map(({ checksum }) => checksum)
    .join(":");
}

function attributes(db: DatabaseSync, table: string) {
  return db
    .prepare(
      "SELECT name FROM pragma_table_xinfo(?) WHERE hidden = 0 ORDER BY cid",
    )
    .all(table)
    .map(({ name }) => `"${String(name).replaceAll('"', '""')}"`)
    .join(", ");
}

function capture(db: DatabaseSync): Snapshot {
  return {
    schema: schemaVersion(db),
    tables: tables.map((table) =>
      db
        .prepare(`SELECT ${attributes(db, table)} FROM ${table} ORDER BY rowid`)
        .all()
        .map((row) => Object.values(row)),
    ),
  };
}

function hydrate(db: DatabaseSync, value: unknown) {
  if (value === null) return;
  const snapshot = value as Snapshot;
  if (
    snapshot.schema !== schemaVersion(db) ||
    snapshot.tables?.length !== tables.length
  )
    throw Error("Hosted register storage requires a compatible snapshot.");
  db.exec("DELETE FROM ot_duty_row_sequence");
  tables.forEach((table, index) => {
    const fields = attributes(db, table);
    const positions = fields
      .split(", ")
      .map(() => "?")
      .join(", ");
    const insert = db.prepare(
      `INSERT INTO ${table} (${fields}) VALUES (${positions})`,
    );
    for (const row of snapshot.tables[index]!) insert.run(...row);
  });
}

export async function hostedTransaction<T>(
  pool: DatabasePool,
  operation: (client: DatabaseClient) => Promise<T>,
) {
  const client = await pool.connect();
  let discard = false;
  try {
    await client.query("BEGIN");
    const result = await operation(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      discard = true;
    }
    throw error;
  } finally {
    client.release(discard);
  }
}

export async function withRegisterState<T>(
  pool: DatabasePool,
  write: boolean,
  operation: (
    db: DatabaseSync,
    client: DatabaseClient,
  ) => Promise<{ value: T; persist?: boolean }>,
) {
  async function work(client: DatabaseClient) {
    const {
      rows: [row],
    } = await client.query(
      "SELECT snapshot FROM otta_hosted.register_state WHERE singleton" +
        (write ? " FOR UPDATE" : ""),
    );
    if (!row) throw Error("Hosted register storage is not initialized.");
    const db = initializeDatabase(":memory:");
    try {
      hydrate(db, row.snapshot);
      const result = await operation(db, client);
      if (write && result.persist) {
        if (db.prepare("PRAGMA foreign_key_check").get())
          throw Error("Hosted register integrity check failed.");
        await client.query(
          "UPDATE otta_hosted.register_state SET snapshot = $1::jsonb, revision = revision + 1 WHERE singleton",
          [JSON.stringify(capture(db))],
        );
      }
      return result.value;
    } finally {
      db.close();
    }
  }

  return write ? hostedTransaction(pool, work) : work(pool);
}
