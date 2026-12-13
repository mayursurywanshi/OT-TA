import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  initializeDatabase,
  openDatabase,
} from "../../src/database/connection.js";
import { databaseIn, nativeDatabasePath } from "../../src/database/location.js";
import {
  databaseHealth,
  migrate,
  transaction,
} from "../../src/database/migrations.js";
import { dutyCalculationMigration } from "../../src/database/migrations/002-duty-calculation.js";
import { manualTrainRecordMigration } from "../../src/database/migrations/005-manual-train-record.js";
import { continuousDutyMigration } from "../../src/database/migrations/004-continuous-duty.js";
import { initialMigration } from "../../src/database/migrations/001-initial.js";
import { printedDocumentsMigration } from "../../src/database/migrations/003-printed-documents.js";
import { openDesktopDatabase } from "../../src/electron/database.js";
import { resolveStorage } from "../../src/electron/storage.js";

describe("SQLite database foundation", () => {
  let database: ReturnType<typeof initializeDatabase>;

  beforeEach(() => {
    database = initializeDatabase(":memory:");
  });

  afterEach(() => {
    database.close();
  });

  it("initializes and safely repeats migrations", () => {
    expect(databaseHealth(database)).toEqual({ version: 5, latestVersion: 5 });
    expect(database.prepare("PRAGMA foreign_keys").get()?.foreign_keys).toBe(1);
    expect(database.prepare("PRAGMA temp_store").get()?.temp_store).toBe(2);
    expect(migrate(database)).toBe(5);
    expect(
      database.prepare("SELECT count(*) AS n FROM schema_migrations").get()?.n,
    ).toBe(5);
  });

  it("rejects a known migration version with a mismatched checksum", () => {
    database.exec(
      "INSERT INTO ot_registers(period_from) VALUES ('2026-12-25')",
    );
    database.exec(
      "UPDATE schema_migrations SET checksum = hex(zeroblob(32)) WHERE version = 1",
    );
    expect(() => migrate(database)).toThrow("newer or incompatible");
    expect(() => databaseHealth(database)).toThrow("newer or incompatible");
    expect(
      database.prepare("SELECT period_from FROM ot_registers").get()
        ?.period_from,
    ).toBe("2026-12-25");
  });

  it("rolls back every migration in a failed pending batch", () => {
    const fresh = openDatabase(":memory:");
    try {
      expect(() =>
        migrate(fresh, [
          initialMigration,
          {
            version: 2,
            name: "invalid",
            sql: "CREATE TABLE synthetic (id INTEGER); INVALID SQL;",
          },
        ]),
      ).toThrow("Database migration failed.");
      expect(
        fresh
          .prepare("SELECT name FROM sqlite_schema WHERE type = 'table'")
          .all(),
      ).toEqual([]);
      expect(migrate(fresh)).toBe(5);
    } finally {
      fresh.close();
    }
  });

  it("preserves committed records when an upgrade fails", () => {
    database.exec(
      "INSERT INTO ot_registers(period_from) VALUES ('2026-12-25')",
    );
    expect(() =>
      migrate(database, [
        initialMigration,
        dutyCalculationMigration,
        printedDocumentsMigration,
        continuousDutyMigration,
        manualTrainRecordMigration,
        {
          version: 6,
          name: "invalid-upgrade",
          sql: "DELETE FROM ot_registers; INVALID SQL;",
        },
      ]),
    ).toThrow("Database migration failed.");
    expect(
      database.prepare("SELECT period_from FROM ot_registers").get()
        ?.period_from,
    ).toBe("2026-12-25");
    expect(databaseHealth(database).version).toBe(5);
  });

  it("does not migrate a newer or unrecognized database", () => {
    database.exec(
      "INSERT INTO schema_migrations(version, name, checksum) VALUES (6, 'future', hex(zeroblob(32)))",
    );
    expect(() => migrate(database)).toThrow("newer or incompatible");
    const foreign = openDatabase(":memory:");
    try {
      foreign.exec("CREATE TABLE unrelated (id INTEGER)");
      expect(() => migrate(foreign)).toThrow("no recognized migration history");
      expect(
        foreign.prepare("SELECT name FROM sqlite_schema").get()?.name,
      ).toBe("unrelated");
    } finally {
      foreign.close();
    }
  });

  it("preserves drafts and leading zeros across month and year boundaries", () => {
    database.exec(`
      INSERT INTO ot_registers(id, period_from, pf_number, account_or_ticket_number)
      VALUES (1, '2026-12-25', '0000123', '00004-A'), (2, '2026-06-25', NULL, NULL);
    `);
    expect(
      database
        .prepare(
          "SELECT period_to, pf_number, account_or_ticket_number, employee_name FROM ot_registers WHERE id = 1",
        )
        .get(),
    ).toEqual({
      period_to: "2027-01-07",
      pf_number: "0000123",
      account_or_ticket_number: "00004-A",
      employee_name: null,
    });
    expect(
      database.prepare("SELECT period_to FROM ot_registers WHERE id = 2").get()
        ?.period_to,
    ).toBe("2026-07-08");
    expect(() =>
      database.exec(
        "INSERT INTO ot_registers(period_from) VALUES ('2026-02-30')",
      ),
    ).toThrow();
  });

  it("stores overnight snapshots, same-date entries, ordered daily rows, rest, and overrides", () => {
    database.exec(`
      INSERT INTO ot_registers(id, period_from) VALUES (1, '2026-12-25');
      INSERT INTO ot_duty_entries(
        id, register_id, entry_order, duty_type, duty_date, journey_date, train_number,
        scheduled_departure_at, scheduled_arrival_at, actual_arrival_at, manual_sign_off_at
      ) VALUES (1, 1, 0, 'TRAIN_DUTY', '2026-12-31', '2026-12-31', '00001',
                '2026-12-31T23:30', '2027-01-01T04:00', NULL, '2027-01-01T05:30');
      INSERT INTO ot_duty_entries(id, register_id, entry_order, duty_type, duty_date)
        VALUES (2, 1, 1, 'TR', '2026-12-31');
      INSERT INTO ot_duty_rows(register_id, duty_entry_id, duty_date, row_order,
        running_minutes, calculated_duty_minutes, manual_duty_minutes, progressive_override_minutes,
        late_memo, night_in_bed)
        VALUES (1, 1, '2026-12-31', 0, 30, 30, NULL, NULL, 0, NULL),
               (1, 2, '2026-12-31', 1, NULL, 0, NULL, NULL, 0, NULL),
               (1, 1, '2027-01-01', 0, NULL, 275, 300, 0, 1, 1);
      INSERT INTO trains(number, name) VALUES ('00001', 'Synthetic schedule');
      UPDATE trains SET name = 'Updated cache' WHERE number = '00001';
    `);
    expect(
      database
        .prepare(
          "SELECT train_number, train_name, actual_arrival_at, manual_sign_off_at FROM ot_duty_entries WHERE id=1",
        )
        .get(),
    ).toEqual({
      train_number: "00001",
      train_name: null,
      actual_arrival_at: null,
      manual_sign_off_at: "2027-01-01T05:30",
    });
    expect(
      database
        .prepare(
          `SELECT row_order, running_minutes, calculated_duty_minutes,
      manual_duty_minutes, progressive_override_minutes, late_memo, night_in_bed, periodic_rest_minutes
      FROM ot_duty_rows ORDER BY duty_date, row_order`,
        )
        .all(),
    ).toEqual([
      {
        row_order: 0,
        running_minutes: 30,
        calculated_duty_minutes: 30,
        manual_duty_minutes: null,
        progressive_override_minutes: null,
        late_memo: 0,
        night_in_bed: null,
        periodic_rest_minutes: null,
      },
      {
        row_order: 1,
        running_minutes: null,
        calculated_duty_minutes: 0,
        manual_duty_minutes: null,
        progressive_override_minutes: null,
        late_memo: 0,
        night_in_bed: null,
        periodic_rest_minutes: null,
      },
      {
        row_order: 0,
        running_minutes: null,
        calculated_duty_minutes: 275,
        manual_duty_minutes: 300,
        progressive_override_minutes: 0,
        late_memo: 1,
        night_in_bed: 1,
        periodic_rest_minutes: null,
      },
    ]);
    expect(() =>
      database.exec(
        "UPDATE ot_registers SET period_from='2027-01-01' WHERE id=1",
      ),
    ).toThrow();
    expect(() =>
      database.exec(
        "UPDATE ot_duty_entries SET scheduled_arrival_at='2027-01-01T24:00' WHERE id=1",
      ),
    ).toThrow();
    expect(() =>
      database.exec(
        "UPDATE ot_duty_rows SET duty_date='2027-01-08' WHERE duty_entry_id=1",
      ),
    ).toThrow();
  });

  it("enforces composite foreign keys and cascades register deletion", () => {
    database.exec(`
      INSERT INTO ot_registers(id, period_from) VALUES (1, '2026-12-25'), (2, '2026-12-25');
      INSERT INTO ot_duty_entries(id, register_id, entry_order, duty_type, duty_date)
      VALUES (1, 1, 0, 'OTHER', '2026-12-30');
    `);
    expect(() =>
      database.exec(`INSERT INTO ot_duty_rows(register_id, duty_entry_id, duty_date, row_order)
      VALUES (2, 1, '2026-12-30', 0)`),
    ).toThrow("FOREIGN KEY");
    database.exec(`INSERT INTO ot_duty_rows(register_id, duty_entry_id, duty_date, row_order)
      VALUES (1, 1, '2026-12-30', 0);
      DELETE FROM ot_registers WHERE id=1;`);
    expect(database.prepare("SELECT id FROM ot_duty_rows").all()).toEqual([]);
    expect(database.prepare("SELECT id FROM ot_duty_entries").all()).toEqual(
      [],
    );
  });

  it("rolls back a failed transaction", () => {
    expect(() =>
      transaction(database, () => {
        database.exec(
          "INSERT INTO ot_registers(period_from) VALUES ('2026-12-25')",
        );
        throw new Error("Synthetic failure");
      }),
    ).toThrow("Synthetic failure");
    expect(database.prepare("SELECT id FROM ot_registers").all()).toEqual([]);
    expect(database.isTransaction).toBe(false);
  });
});

describe("isolated database files", () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "otta-database-"));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("persists records and verifies rollback journaling after reopening", () => {
    const file = databaseIn(root);
    const first = initializeDatabase(file);
    try {
      expect(first.prepare("PRAGMA journal_mode").get()?.journal_mode).toBe(
        "delete",
      );
      expect(first.prepare("PRAGMA synchronous").get()?.synchronous).toBe(3);
      first.exec("INSERT INTO ot_registers(period_from) VALUES ('2026-12-25')");
    } finally {
      first.close();
    }
    const reopened = initializeDatabase(file);
    try {
      expect(
        reopened.prepare("SELECT period_from FROM ot_registers").get()
          ?.period_from,
      ).toBe("2026-12-25");
      expect(databaseHealth(reopened).version).toBe(5);
      expect(existsSync(file + "-wal")).toBe(false);
    } finally {
      reopened.close();
    }
  });

  it("reports a locked writer without replacing the existing database", () => {
    const file = databaseIn(root);
    const first = initializeDatabase(file);
    const competing = openDatabase(file);
    try {
      competing.exec("PRAGMA busy_timeout = 0");
      transaction(first, () => {
        first.exec(
          "INSERT INTO ot_registers(period_from) VALUES ('2026-12-25')",
        );
        expect(() => migrate(competing)).toThrow("Database is busy");
      });
      expect(
        competing.prepare("SELECT count(*) AS n FROM ot_registers").get()?.n,
      ).toBe(1);
    } finally {
      competing.close();
      first.close();
    }
  });

  it("uses separate locations for desktop, native and test files", () => {
    const storage = resolveStorage({
      platform: process.platform,
      packaged: false,
      applicationPath: root,
      executablePath: "",
    });
    const desktop = openDesktopDatabase(storage, false);
    try {
      expect(existsSync(databaseIn(storage.data))).toBe(true);
      expect(databaseIn(storage.data)).not.toEqual(
        nativeDatabasePath(root, true),
      );
      expect(existsSync(databaseIn(root))).toBe(false);
    } finally {
      desktop.close();
    }
  });

  it("rejects an unavailable portable directory without creating it", () => {
    const missing = join(root, "missing");
    const storage = resolveStorage({
      platform: process.platform,
      packaged: true,
      applicationPath: "",
      executablePath: "",
      portableDirectory: missing,
    });
    expect(() => openDesktopDatabase(storage, true)).toThrow(
      "application storage",
    );
    expect(existsSync(missing)).toBe(false);
  });

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "rejects unwritable portable storage",
    () => {
      const storage = resolveStorage({
        platform: process.platform,
        packaged: true,
        applicationPath: "",
        executablePath: "",
        portableDirectory: root,
      });
      chmodSync(root, 0o500);
      try {
        expect(() => openDesktopDatabase(storage, true)).toThrow(
          "application storage",
        );
      } finally {
        chmodSync(root, 0o700);
      }
    },
  );

  it.skipIf(process.platform === "win32")(
    "rejects a redirected database file",
    () => {
      const target = join(root, "redirect");
      mkdirSync(target);
      symlinkSync(join(target, "ot-ta.db"), join(root, "ot-ta.db"));
      expect(() => databaseIn(root)).toThrow("Unsafe database file");
    },
  );
});
