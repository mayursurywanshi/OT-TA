import assert from "node:assert/strict";
import { setTimeout } from "node:timers/promises";
import type { BrowserWindow } from "electron";
import { appUrl } from "./ipc.js";
import { getHealth } from "../services/health.js";

export async function runDesktopSmoke(
  window: BrowserWindow,
  allowHealth: () => void,
  reopenForSmoke: () => void,
) {
  const contents = window.webContents;
  assert.equal(contents.getURL(), appUrl);
  assert.equal(
    process.getActiveResourcesInfo().includes("TCPServerWrap"),
    false,
  );
  async function waitForPageText(message: string) {
    for (let attempt = 0; attempt < 60; attempt++) {
      const matches: unknown = await contents.executeJavaScript(
        `document.body.innerText.includes(${JSON.stringify(message)})`,
      );
      if (matches === true) return;
      await setTimeout(100);
    }
    throw new Error(
      "Desktop verification screen did not reach the expected state.",
    );
  }

  await waitForPageText("Railway Duty and Overtime Management System");
  await waitForPageText("Backend unavailable.");
  allowHealth();
  const clicked: unknown = await contents.executeJavaScript(`(() => {
    const retry = Array.from(document.querySelectorAll("button")).find(
      button => button.textContent.trim() === "Retry connection"
    );
    if (!retry) return false;
    retry.click();
    return true;
  })()`);
  assert.equal(clicked, true);
  await waitForPageText("Backend connected.");
  const health: unknown = await contents.executeJavaScript(
    "window.otTa.getHealth()",
  );
  assert.deepEqual(health, getHealth());
  const rendererIsolated: unknown = await contents.executeJavaScript(
    'typeof require === "undefined" && typeof process === "undefined" && Object.keys(window.otTa).sort().join() === "getHealth,ot,station,train" && ["invoke","send","receive"].every(key => !(key in window.otTa))',
  );
  assert.equal(rendererIsolated, true);

  const { DatabaseSync } = await import("node:sqlite");
  const database = new DatabaseSync(":memory:");
  let sqlite: unknown;
  try {
    database.exec("CREATE TABLE smoke (value TEXT NOT NULL)");
    database.prepare("INSERT INTO smoke VALUES (?)").run("synthetic");
    assert.equal(
      database.prepare("SELECT value FROM smoke").get()?.value,
      "synthetic",
    );
    sqlite = database
      .prepare("SELECT sqlite_version() AS version")
      .get()?.version;
  } finally {
    database.close();
  }
  assert.equal(typeof sqlite, "string");
  const { runBusinessSmoke } = await import("./ipc/business-smoke.js");
  const business = await runBusinessSmoke(contents, reopenForSmoke);
  const result = {
    business,
    electron: process.versions.electron,
    node: process.versions.node,
    chromium: process.versions.chrome,
    sqlite,
    arch: process.arch,
    health,
    rendererIsolated,
    retry: "passed",
  };
  console.log(JSON.stringify(result));
  return result;
}
