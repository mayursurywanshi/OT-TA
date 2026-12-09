import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { app, type BrowserWindow } from "electron";
import { initializeDatabase } from "../database/connection.js";
import { databaseIn } from "../database/location.js";
import type { resolveStorage } from "./storage.js";

export function createSmokeProfile(storage: ReturnType<typeof resolveStorage>) {
  if (
    !process.argv.includes("--otta-smoke") ||
    (app.isPackaged && process.platform !== "win32")
  )
    return undefined;

  let healthBlocked = true;
  const root = mkdtempSync(join(storage.session, "otta-business-"));
  return {
    root,
    open: () => initializeDatabase(databaseIn(root)),
    dispose: () => rmSync(root, { recursive: true, force: true }),
    assertHealthy() {
      if (healthBlocked) throw new Error();
    },
    async run(window: BrowserWindow, reopen: () => DatabaseSync | undefined) {
      const { runDesktopSmoke } = await import("./smoke.js");
      const result = await runDesktopSmoke(
        window,
        () => {
          healthBlocked = false;
        },
        () => {
          const database = reopen();
          if (
            database?.prepare("PRAGMA integrity_check").get()
              ?.integrity_check !== "ok" ||
            database.prepare("PRAGMA foreign_key_check").all().length !== 0
          ) {
            throw new Error(
              "Synthetic database integrity verification failed.",
            );
          }
        },
      );
      if (app.isPackaged) {
        writeFileSync(
          join(storage.session, "otta-smoke.json"),
          JSON.stringify(result) + "\n",
          { flag: "wx" },
        );
      }
      app.quit();
    },
  };
}
