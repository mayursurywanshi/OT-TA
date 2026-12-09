import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import console from "node:console";
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  closeSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, normalize } from "node:path";
import process from "node:process";
import { databaseIn } from "../../dist/desktop/backend/src/database/location.js";
import { transaction } from "../../dist/desktop/backend/src/database/migrations.js";
import { openDesktopDatabase } from "../../dist/desktop/backend/src/electron/database.js";
import { storePortablePdf } from "../../dist/desktop/backend/src/electron/printing/pdf-storage.js";
import { resolveStorage } from "../../dist/desktop/backend/src/electron/storage.js";

const [usbRoot] = process.argv.slice(2);
assert(usbRoot && isAbsolute(usbRoot), "Supply an absolute USB test path.");
assert(
  !process.env.PORTABLE_EXECUTABLE_DIR,
  "Clear the portable root override.",
);
const usb = mkdtempSync(join(usbRoot, "otta-storage-"));
const local = mkdtempSync(join(tmpdir(), "otta-isolation-"));
const storageAt = (root) =>
  resolveStorage({
    platform: process.platform,
    packaged: true,
    applicationPath: "",
    executablePath: join(root, "OT-TA.exe"),
  });
const linkage = process.platform === "win32" ? "junction" : "dir";
const record = { id: 1, period: { from: "2026-12-01", to: "2026-12-14" } };
const fixture = Buffer.from("OT-TA synthetic storage fixture");

async function interruptSyntheticWriter(file) {
  const writer = spawn(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `import { DatabaseSync } from "node:sqlite";
    const database = new DatabaseSync(process.argv[1]);
    database.exec("PRAGMA synchronous = EXTRA; PRAGMA cache_size = 8; PRAGMA cache_spill = ON;");
    database.exec("BEGIN IMMEDIATE; UPDATE recovery_probe SET payload = zeroblob(4096); INSERT INTO ot_registers(period_from) VALUES ('2026-12-15');");
    process.send("uncommitted");
    setInterval(() => {}, 1000);`,
      file,
    ],
    { stdio: ["ignore", "ignore", "inherit", "ipc"], windowsHide: true },
  );
  // Collect closure before killing the child, including on assertion failure.
  const closed = once(writer, "close");
  try {
    const ready = await Promise.race([
      once(writer, "message", {
        signal: globalThis.AbortSignal.timeout(15_000),
      }).then(([message]) => message),
      closed.then(() => {
        throw new Error(
          "Synthetic writer exited before the uncommitted checkpoint.",
        );
      }),
    ]);
    assert.equal(ready, "uncommitted");
    const journal = file + "-journal";
    assert(
      statSync(journal).size > 512,
      "Expected a populated rollback journal.",
    );
    const fd = openSync(journal, "r");
    try {
      const header = Buffer.alloc(8);
      assert.equal(readSync(fd, header), 8);
      assert.equal(
        header.toString("hex"),
        "d9d505f920a163d7",
        "Expected a hot rollback journal.",
      );
    } finally {
      closeSync(fd);
    }
    assert(writer.kill("SIGKILL"), "Unable to terminate the synthetic writer.");
    const [code, signal] = await closed;
    assert.equal(code, null);
    assert.equal(signal, "SIGKILL");
  } finally {
    if (writer.exitCode === null && writer.signalCode === null) {
      writer.kill("SIGKILL");
      await closed;
    }
  }
}

try {
  const first = join(usb, "Portable test A");
  const second = join(usb, "Portable test B");
  mkdirSync(first);
  const original = storageAt(first);
  const initial = openDesktopDatabase(original, true);
  let ledger;
  try {
    ledger = initial
      .prepare(
        "SELECT version, checksum FROM schema_migrations ORDER BY version",
      )
      .all();
    initial.exec("INSERT INTO ot_registers(period_from) VALUES ('2026-12-01')");
    initial.exec(`CREATE TABLE recovery_probe(payload BLOB NOT NULL);
      WITH RECURSIVE rows(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM rows WHERE n<64)
      INSERT INTO recovery_probe SELECT CAST(printf('%04096d', 1) AS BLOB) FROM rows;`);
    const abort = new Error("Synthetic rollback");
    assert.throws(
      () =>
        transaction(initial, () => {
          initial.exec(
            "INSERT INTO ot_registers(period_from) VALUES ('2026-12-15')",
          );
          throw abort;
        }),
      (error) => error === abort,
    );
  } finally {
    initial.close();
  }
  const pdf = await storePortablePdf(first, record, fixture, async () => true);
  assert(pdf);
  renameSync(first, second);
  const moved = storageAt(second);
  assert.equal(normalize(moved.root), normalize(second));
  assert(!existsSync(first), "Old portable root unexpectedly recreated.");
  assert.deepEqual(readFileSync(join(second, pdf.relativePath)), fixture);
  const databaseFile = databaseIn(moved.data);
  await interruptSyntheticWriter(databaseFile);
  const reopened = openDesktopDatabase(moved, true);
  try {
    assert.deepEqual(
      reopened
        .prepare(
          "SELECT version, checksum FROM schema_migrations ORDER BY version",
        )
        .all(),
      ledger,
    );
    assert.equal(
      reopened.prepare("PRAGMA integrity_check").get().integrity_check,
      "ok",
    );
    assert.deepEqual(reopened.prepare("PRAGMA foreign_key_check").all(), []);
    const probe = reopened
      .prepare(
        "SELECT count(*) AS intact FROM recovery_probe WHERE length(payload)=4096 AND hex(substr(payload,4096,1))='31'",
      )
      .get();
    assert.equal(probe.intact, 64, "Committed probe bytes were not restored.");
    assert(
      !existsSync(databaseFile + "-journal"),
      "Recovered journal was not cleared.",
    );
    assert.deepEqual(
      reopened
        .prepare("SELECT period_from FROM ot_registers")
        .all()
        .map((row) => row.period_from),
      ["2026-12-01"],
    );
  } finally {
    reopened.close();
  }
  console.log(
    "PASS USB-relative SQLite and document storage after relocation; rollback, hot-journal recovery, integrity, foreign keys and migration ledger.",
  );

  const blockedRoot = join(usb, "blocked");
  writeFileSync(blockedRoot, fixture);
  assert.throws(
    () => openDesktopDatabase(storageAt(blockedRoot), true),
    /Unable to initialize the database in the application storage/,
  );
  assert.deepEqual(readFileSync(blockedRoot), fixture);

  const sentinel = join(local, "outside");
  mkdirSync(sentinel);
  const marker = join(sentinel, "marker.bin");
  writeFileSync(marker, fixture);
  const rootAlias = join(local, "junction-parent");
  symlinkSync(sentinel, rootAlias, linkage);
  const nested = join(rootAlias, "portable");
  mkdirSync(join(sentinel, "portable"));
  if (process.platform === "win32") {
    assert.throws(
      () => openDesktopDatabase(storageAt(nested), true),
      /Unable to initialize the database in the application storage/,
    );
  }

  for (const name of [".runtime", "data", "printed-documents"]) {
    const root = mkdtempSync(join(local, "redirect-"));
    const link = join(root, name);
    symlinkSync(sentinel, link, linkage);
    try {
      assert.throws(
        () => openDesktopDatabase(storageAt(root), true),
        /Unable to initialize the database in the application storage/,
      );
    } finally {
      rmSync(link);
    }
  }
  rmSync(rootAlias);

  // FAT and exFAT cannot host hard links. Use the disposable local volume.
  const hardLinkRoot = mkdtempSync(join(local, "hardlink-"));
  const protectedFile = join(hardLinkRoot, "synthetic.db");
  writeFileSync(protectedFile, fixture);
  for (const suffix of ["", "-journal", "-wal", "-shm"]) {
    const link = join(hardLinkRoot, "ot-ta.db" + suffix);
    linkSync(protectedFile, link);
    try {
      assert.throws(
        () => databaseIn(hardLinkRoot),
        /Unsafe database file or journal location/,
      );
    } finally {
      rmSync(link);
    }
  }

  const printed = moved.printedOt;
  const detached = printed + "-detached";
  const raceTarget = join(printed, "marker.bin");
  const redirected = join(sentinel, "marker.bin");
  let swapped = false;
  try {
    await assert.rejects(
      storePortablePdf(second, record, fixture, async () => {
        // Use a directory swap on the USB. This also works on exFAT.
        renameSync(printed, detached);
        swapped = true;
        mkdirSync(printed);
        writeFileSync(raceTarget, fixture);
        return true;
      }),
      /storage/,
    );
    assert(
      swapped,
      "The replacement check did not reach the publication boundary.",
    );
    assert.deepEqual(readFileSync(raceTarget), fixture);
    assert.deepEqual(readFileSync(join(detached, pdf.filename)), fixture);
    assert.deepEqual(readFileSync(redirected), fixture);
  } finally {
    if (swapped) {
      rmSync(printed, { recursive: true });
      renameSync(detached, printed);
    }
  }
  console.log(
    "PASS directory redirects, database sidecar hard links and PDF replacement at publication; sentinel bytes unchanged.",
  );
} finally {
  rmSync(usb, { recursive: true, force: true });
  rmSync(local, { recursive: true, force: true });
}
