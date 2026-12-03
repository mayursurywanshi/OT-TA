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

  async function clickButton(label: string) {
    const clicked: unknown = await contents.executeJavaScript(`(() => {
      const button = Array.from(document.querySelectorAll("button")).find(
        candidate => candidate.textContent.trim() === ${JSON.stringify(label)}
      );
      if (!button) return false;
      button.click();
      return true;
    })()`);
    assert.equal(clicked, true, `Smoke action unavailable: ${label}`);
  }

  await waitForPageText("Welcome");
  await waitForPageText("Coming Soon");
  await waitForPageText("Backend unavailable.");
  await clickButton("Open OT");
  await waitForPageText("OT Dashboard");
  assert.equal(contents.getURL(), appUrl);
  for (const [action, title] of [
    ["Create Register", "New OT Register"],
    ["Open Register", "OT Duty Register"],
    ["View Registers", "Saved OT Registers"],
    ["Open Preview", "Print Preview"],
    ["View Documents", "Printed Documents"],
  ]) {
    assert.ok(action && title);
    await clickButton(action);
    assert.equal(
      await contents.executeJavaScript(
        'document.querySelector("main h1")?.textContent',
      ),
      title,
    );
    assert.equal(contents.getURL(), appUrl);
    await clickButton("Back");
    await waitForPageText("OT Dashboard");
  }
  await clickButton("Back");
  await waitForPageText("Welcome");
  await clickButton("Health verification");
  await waitForPageText("Railway Duty and Overtime Management System");
  await waitForPageText("Backend unavailable.");
  allowHealth();
  await clickButton("Retry connection");
  await waitForPageText("Backend connected.");
  await clickButton("Home");
  await waitForPageText("Welcome");
  await waitForPageText("Backend connected.");
  assert.equal(contents.getURL(), appUrl);
  const health: unknown = await contents.executeJavaScript(
    "window.otTa.getHealth()",
  );
  assert.deepEqual(health, getHealth());
  const rendererIsolated: unknown = await contents.executeJavaScript(
    'typeof require === "undefined" && typeof process === "undefined" && Object.keys(window.otTa).sort().join() === "documents,getHealth,ot,printing,station,train" && ["invoke","send","receive"].every(key => !(key in window.otTa))',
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
