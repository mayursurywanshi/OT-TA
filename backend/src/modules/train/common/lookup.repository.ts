import type { DatabaseSync, SQLInputValue, SQLOutputValue } from "node:sqlite";
import type { LookupQuery } from "../../../../../shared/validations/train/common.js";
import { transaction } from "../../../database/migrations.js";

export type LookupRow = Record<string, SQLOutputValue>;
type LookupTable =
  { table: "trains"; key: "number" } | { table: "stations"; key: "code" };

export function createLookupRepository<T>(
  db: DatabaseSync,
  { table, key }: LookupTable,
  map: (row: LookupRow) => T,
) {
  // Table and column names come from internal constants; request values are bound.
  registerLookupSearch(db);
  const match =
    table === "stations" ? `${key} = ? COLLATE NOCASE` : `${key} = ?`;
  return {
    get(id: string) {
      const row = db
        .prepare(
          `SELECT * FROM ${table} WHERE ${match}
        ORDER BY ${key} = ? DESC, ${key} LIMIT 1`,
        )
        .get(id, id);
      return row && map(row);
    },
    list({ search, page, limit }: LookupQuery) {
      // instr treats % and _ literally. JS Unicode lowercase also handles non-ASCII names.
      const term = search?.toLowerCase() || null;
      const where = `WHERE $term IS NULL OR instr(otta_lookup_lower(${key}), $term) > 0
        OR instr(otta_lookup_lower(name), $term) > 0`;
      return transaction(db, () => {
        const total = Number(
          db
            .prepare(`SELECT count(*) AS n FROM ${table} ${where}`)
            .get({ $term: term })?.n,
        );
        const items = db
          .prepare(
            `SELECT * FROM ${table} ${where} ORDER BY ${key} COLLATE NOCASE, ${key}
          LIMIT $limit OFFSET $offset`,
          )
          .all({ $term: term, $limit: limit, $offset: (page - 1) * limit })
          .map(map);
        return {
          items,
          pagination: {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
          },
        };
      });
    },
    write(sql: string, ...values: SQLInputValue[]) {
      const record = db.prepare(sql).get(...values);
      if (!record) throw new Error("Lookup write returned no row.");
      return map(record);
    },
    delete(id: string) {
      db.prepare(`DELETE FROM ${table} WHERE ${key} = ?`).run(id);
    },
  };
}

function registerLookupSearch(db: DatabaseSync) {
  db.function("otta_lookup_lower", { deterministic: true }, (value) =>
    typeof value === "string" ? value.toLowerCase() : null,
  );
}
