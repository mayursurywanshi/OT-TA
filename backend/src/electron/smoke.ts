import assert from "node:assert/strict";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { app, BrowserWindow } from "electron";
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
  async function waitFor(expression: string, context: string, attempts = 60) {
    for (let attempt = 0; attempt < attempts; attempt++) {
      if ((await contents.executeJavaScript(expression)) === true) return;
      await setTimeout(100);
    }
    throw new Error(`Desktop verification did not reach ${context}.`);
  }
  function waitForPageText(message: string, attempts?: number) {
    return waitFor(
      `document.body.innerText.includes(${JSON.stringify(message)})`,
      message,
      attempts,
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
    'typeof require === "undefined" && typeof process === "undefined" && Object.keys(window.otTa).sort().join() === "documents,getHealth,onlineTrain,ot,printing,station,train" && ["invoke","send","receive"].every(key => !(key in window.otTa))',
  );
  assert.equal(rendererIsolated, true);
  const onlineTrain: unknown = await contents.executeJavaScript(`(async () => {
    const train = window.otTa.onlineTrain;
    return [
      await train.capability(), await train.credentialStatus(),
      await train.selectCredential(), await train.clearCredential(),
      await train.lookup({requestId:"offline-smoke",trainNumber:"00123",originServiceDate:"2026-12-06"}),
      await train.cancel("offline-smoke"),
    ];
  })()`);
  assert.deepEqual(onlineTrain, [
    { available: false, configured: false },
    { configured: false },
    { configured: false },
    { configured: false },
    { kind: "error", code: "disabled" },
    { cancelled: false },
  ]);

  const rendererSandboxed = app
    .getAppMetrics()
    .find(({ pid }) => pid === contents.getOSProcessId())?.sandboxed;
  if (process.platform === "win32") assert.equal(rendererSandboxed, true);
  const csp: unknown =
    await contents.executeJavaScript(`new Promise(resolve => {
    const timeout = setTimeout(() => resolve(false), 2000);
    document.addEventListener("securitypolicyviolation", event => {
      clearTimeout(timeout);
      resolve(event.effectiveDirective.startsWith("script-src") &&
        event.blockedURI === "inline" && !window.ottaSmokeInlineRan);
    }, { once: true });
    const script = document.createElement("script");
    script.textContent = "window.ottaSmokeInlineRan = true";
    document.head.append(script);
    script.remove();
  })`);
  assert.equal(csp, true);
  const untrusted = new BrowserWindow({
    show: false,
    webPreferences: {
      preload: fileURLToPath(new URL("./preload.cjs", import.meta.url)),
      session: contents.session,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  try {
    await untrusted.loadURL(appUrl);
    assert.deepEqual(
      await untrusted.webContents.executeJavaScript(
        "window.otTa.onlineTrain.capability()",
      ),
      { kind: "error", code: "invalid-request" },
    );
  } finally {
    untrusted.destroy();
  }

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
  const business = await runBusinessSmoke(
    contents,
    reopenForSmoke,
    async () => {
      await clickButton("Open OT");
      await waitForPageText("OT Dashboard");
      await clickButton("View Registers");
      await waitForPageText("Synthetic nine rows");
      await clickButton("Open Register");
      await waitForPageText("OT Duty Register");
      const row =
        'document.querySelector("table[aria-label=\\"OT duty register\\"] button[aria-label^=\\"Select \\"]")';
      await waitFor(`Boolean(${row})`, "a saved duty date");
      await contents.executeJavaScript(`${row}.click()`);
      await clickButton("Edit Entry");
      await waitFor(
        'Boolean(document.querySelector(`tr[aria-label="Editing duty entry"]`))',
        "inline duty editor",
      );
      await clickButton("Cancel");
      await waitFor(
        '!document.getElementById("duty-editor-heading")',
        "inline edit cancellation",
      );

      const deleteFocused =
        'document.activeElement?.textContent.trim() === "Delete Entry"';
      for (const cancel of ["Escape", "Cancel"]) {
        await clickButton("Delete Entry");
        await waitForPageText("Delete Duty Entry?");
        if (cancel === "Escape") {
          await contents.executeJavaScript(
            'document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))',
          );
        } else await clickButton("Cancel");
        await waitFor(deleteFocused, `delete focus after ${cancel}`);
      }

      await clickButton("Print Preview");
      await waitForPageText("Page 1 of 2");
      for (const width of [1366, 1092, 910]) {
        window.setContentSize(width, 760);
        await waitFor(
          `window.innerWidth === ${width}`,
          `${width}px preview viewport`,
        );
        await waitFor(
          `(() => {
        const label = [...document.querySelectorAll("label")].find(x => x.textContent.trim() === "Go to page");
        return !!label && label.clientWidth > 0 && label.scrollWidth <= label.clientWidth;
      })()`,
          "unclipped page label",
        );
      }
      await clickButton("Next Page");
      await waitForPageText("Page 2 of 2");
      await waitFor(
        `(() => {
          const page = document.querySelector('[data-print-page="2"]');
          return !!page && page.textContent.includes("Continue") && page.textContent.includes("95:48");
        })()`,
        "continuation row and carry-forward",
      );
      await waitFor(
        `[...document.querySelectorAll("button")].some(x=>x.textContent.trim()==="Save PDF" && !x.disabled)`,
        "Save PDF enabled",
        150,
      );
      await clickButton("Save PDF");
      await waitForPageText("Saved PDF:", 300);
    },
  );
  const result = {
    business,
    electron: process.versions.electron,
    node: process.versions.node,
    chromium: process.versions.chrome,
    sqlite,
    arch: process.arch,
    health,
    rendererIsolated,
    rendererSandboxed,
    onlineDisabled: true,
    untrustedSenderRejected: true,
    cspVerified: true,
    retry: "passed",
  };
  console.log(JSON.stringify(result));
  return result;
}
