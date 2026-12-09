import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { cp, mkdtemp, readFile, rm, symlink } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const project = process.cwd();
const chrome =
  process.env.OTTA_TEST_CHROME ??
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

async function freePort() {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  return port;
}

async function until(label, check) {
  const deadline = Date.now() + 10_000;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await delay(50);
  }
  throw new Error(label, { cause: lastError });
}

// Runs inside the isolated Chrome renderer before loading the application.
// In bridge mode only the synthetic bridge uses wire requests to the fixture server.
function installHarness(mode) {
  const wire = window.fetch.bind(window);
  const calls = [];
  let fault;
  let hold;
  const controls = {
    calls,
    failOnce(method, path, kind, replacement) {
      fault = { method, path, kind, replacement };
    },
    holdOnce(method, path) {
      hold = { method, path };
    },
    get held() {
      return Boolean(hold?.release);
    },
    async release() {
      const gate = hold;
      hold = undefined;
      gate.release();
      await gate.completed;
    },
  };
  window.ottaTest = controls;

  async function request(path, init = {}) {
    const method = init.method ?? "GET";
    calls.push({ method, path });
    const gate =
      hold?.method === method && path.startsWith(hold.path) && !hold.release
        ? hold
        : undefined;
    if (gate) {
      gate.completed = new Promise((resolve) => {
        gate.complete = resolve;
      });
      await new Promise((resolve) => {
        gate.release = resolve;
      });
    }
    try {
      return await respond(path, init, method);
    } finally {
      if (gate)
        requestAnimationFrame(() => requestAnimationFrame(gate.complete));
    }
  }

  async function respond(path, init, method) {
    if (fault?.method !== method || path !== fault.path)
      return wire(path, init);
    const current = fault;
    fault = undefined;
    if (current.kind === "busy")
      return Response.json(
        { error: { code: "DATABASE_BUSY", message: "Synthetic busy" } },
        { status: 503 },
      );
    if (current.kind === "missing")
      return Response.json(
        { error: { code: "REGISTER_NOT_FOUND", message: "Synthetic missing" } },
        { status: 404 },
      );
    if (current.kind === "replace") return wire(current.replacement, init);
    if (current.kind === "patch-duty") {
      const payload = await wire(path, init).then((response) =>
        response.json(),
      );
      const entry = payload.items[0];
      if (current.replacement === "entry") entry.registerId++;
      else entry.rows[0].dutyEntryId++;
      return Response.json(payload);
    }
    if (current.kind === "interrupt")
      throw new DOMException("Synthetic interruption", "AbortError");
    await wire(path, init);
    throw new Error("Synthetic lost response after commit");
  }

  if (mode === "REST") {
    window.fetch = request;
    return;
  }
  async function bridge(method, path, body) {
    const response = await request(path, {
      method,
      ...(body && {
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    });
    const payload = response.status === 204 ? null : await response.json();
    return response.ok
      ? { ok: true, data: payload }
      : { ok: false, error: payload.error };
  }
  function query(path, filters) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(filters ?? {})) {
      if (value !== undefined) query.set(key, String(value));
    }
    const encoded = query.toString();
    return encoded ? path + "?" + encoded : path;
  }
  const registers = "/api/ot/registers";
  const member = (id) => registers + "/" + id;
  const duty = (id) => "/api/ot/entries/" + id;
  window.otTa = {
    getHealth: () => request("/api/health").then((response) => response.json()),
    ot: {
      register: {
        create: (body) => bridge("POST", registers, body),
        list: (filters) => bridge("GET", query(registers, filters)),
        get: (id) => bridge("GET", member(id)),
        update: (id, body) => bridge("PATCH", member(id), body),
        delete: (id, filters) => bridge("DELETE", query(member(id), filters)),
      },
      dutyEntry: {
        create: (id, body) => bridge("POST", member(id) + "/entries", body),
        list: (id, filters) =>
          bridge("GET", query(member(id) + "/entries", filters)),
        get: (id) => bridge("GET", duty(id)),
        update: (id, body) => bridge("PATCH", duty(id), body),
        delete: (id) => bridge("DELETE", duty(id)),
      },
    },
    train: { list: (filters) => bridge("GET", query("/api/trains", filters)) },
    station: {
      list: (filters) => bridge("GET", query("/api/stations", filters)),
    },
  };
  window.fetch = () => {
    calls.push({ method: "UNEXPECTED HTTP FALLBACK" });
    throw new Error("IPC adapter attempted HTTP");
  };
}

async function run(mode) {
  const dir = await mkdtemp(join(tmpdir(), "otta-frontend-test-"));
  const children = [];
  let socket;
  try {
    for (const source of [
      "frontend",
      "backend",
      "shared",
      "package.json",
      "tsconfig.json",
      "vite.config.ts",
    ])
      await cp(join(project, source), join(dir, source), { recursive: true });
    await symlink(join(project, "node_modules"), join(dir, "node_modules"));
    const databaseWorkspace = await mkdtemp(join(dir, "native-storage-"));
    const frontendPort = await freePort();
    const backendPort = await freePort();
    const base = "http://127.0.0.1:" + frontendPort;
    const env = {
      PATH: process.env.PATH,
      FRONTEND_PORT: String(frontendPort),
      BACKEND_PORT: String(backendPort),
      OTTA_NATIVE_WORKSPACE: databaseWorkspace,
    };
    function start(binary, args) {
      const child = spawn(binary, args, {
        cwd: dir,
        env,
        detached: true,
        stdio: "ignore",
      });
      children.push(child);
      return child;
    }
    start(process.execPath, ["node_modules/vite/bin/vite.js"]);
    start(process.execPath, ["--import", "tsx", "backend/src/server.ts"]);
    await until(
      "Isolated Fastify and Vite startup",
      async () => (await fetch(base + "/api/health")).ok,
    );
    const browser = start(chrome, [
      "--headless",
      "--no-first-run",
      "--disable-background-networking",
      "--remote-debugging-port=0",
      "--user-data-dir=" + join(dir, "chrome"),
      "about:blank",
    ]);
    const browserError = new Promise((_, reject) =>
      browser.once("error", reject),
    );
    const browserPort = await Promise.race([
      browserError,
      until(
        "Chrome debugging port",
        async () =>
          (
            await readFile(join(dir, "chrome", "DevToolsActivePort"), "utf8")
          ).split("\n")[0],
      ),
    ]);
    const [page] = await fetch(
      "http://127.0.0.1:" + browserPort + "/json/list",
    ).then((response) => response.json());
    socket = new WebSocket(page.webSocketDebuggerUrl);
    await once(socket, "open");
    let sequence = 0;
    const pending = new Map();
    socket.addEventListener("message", ({ data }) => {
      const result = JSON.parse(data);
      const complete = pending.get(result.id);
      if (complete) {
        pending.delete(result.id);
        complete(result);
      }
    });
    function send(method, params = {}) {
      return new Promise((resolve, reject) => {
        const id = ++sequence;
        pending.set(id, (result) =>
          result.error
            ? reject(new Error(result.error.message))
            : resolve(result.result),
        );
        socket.send(JSON.stringify({ id, method, params }));
      });
    }
    async function js(expression) {
      const reply = await send("Runtime.evaluate", {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });
      if (reply.exceptionDetails)
        throw new Error(
          reply.exceptionDetails.exception?.description ?? expression,
        );
      return reply.result.value;
    }
    const button = (label) =>
      `[...document.querySelectorAll("button")].find(b=>b.textContent.trim()===${JSON.stringify(label)}&&!b.disabled)`;
    const click = async (label) => {
      await until("Enabled button " + label, () =>
        js(`Boolean(${button(label)})`),
      );
      await js(button(label) + ".click()");
    };
    const see = (text) =>
      until("Visible text " + text, () =>
        js(`document.body.innerText.includes(${JSON.stringify(text)})`),
      );
    const heading = (text) =>
      until("Heading " + text, () =>
        js(
          `document.querySelector('main h1')?.textContent===${JSON.stringify(text)}`,
        ),
      );
    const field = (label) => `(() => {
      const label = [...document.querySelectorAll('label,[id$="-label"]')].find(el=>el.textContent.replace(/[＊*]/g,"").trim()===${JSON.stringify(label)});
      return label && (document.getElementById(label.htmlFor) || [...document.querySelectorAll("[role=combobox]")].find(el=>el.getAttribute("aria-labelledby")?.split(" ").includes(label.id)));
    })()`;
    async function enter(label, value) {
      await until("Field " + label, () => js(`Boolean(${field(label)})`));
      await js(`(() => {
        const input=${field(label)};
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,${JSON.stringify(value)});
        input.dispatchEvent(new Event("input",{bubbles:true}));
        input.dispatchEvent(new Event("change",{bubbles:true}));
      })()`);
    }
    async function key(code, keyCode, text) {
      await send("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: code,
        code,
        windowsVirtualKeyCode: keyCode,
        ...(text && { text }),
      });
      await send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: code,
        code,
        windowsVirtualKeyCode: keyCode,
      });
    }
    async function choose(label, text, arrow = false) {
      await until("Selector " + label, () => js(`Boolean(${field(label)})`));
      await js(field(label) + ".focus()");
      await key(
        arrow ? "ArrowDown" : "Enter",
        arrow ? 40 : 13,
        arrow ? undefined : "\r",
      );
      const option = `[...document.querySelectorAll('[role=option]')].find(e=>e.textContent.trim()===${JSON.stringify(text)})`;
      await until("Option " + text, () => js(`Boolean(${option})`));
      await js(option + ".click()");
    }
    async function read(path) {
      return fetch(base + path).then((response) => response.json());
    }
    async function seed(path, body) {
      const response = await fetch(base + path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      assert.equal(response.status, 201);
      return response.json();
    }
    const context = {
      js,
      click,
      see,
      heading,
      field,
      enter,
      choose,
      read,
      seed,
      until,
    };
    await send("Page.enable");
    await send("Page.addScriptToEvaluateOnNewDocument", {
      source: `(${installHarness.toString()})(${JSON.stringify(mode)});`,
    });
    await send("Page.navigate", { url: base });
    await exercise(context);
    assert.equal(
      await js('ottaTest.calls.some(c=>c.method==="UNEXPECTED HTTP FALLBACK")'),
      false,
    );
    console.log(
      `${mode}: renderer navigation, mutations, identity and fault regression passed`,
    );
  } finally {
    socket?.close();
    for (const child of children.reverse()) {
      if (!child.pid || child.exitCode !== null || child.signalCode !== null)
        continue;
      const exited = once(child, "exit");
      try {
        process.kill(-child.pid, "SIGTERM");
      } catch {
        continue;
      }
      await Promise.race([
        exited,
        delay(2000).then(() => {
          try {
            process.kill(-child.pid, "SIGKILL");
          } catch {
            /* already exited */
          }
        }),
      ]);
    }
    await rm(dir, { recursive: true, force: true });
  }
}

async function exercise({
  js,
  click,
  see,
  heading,
  field,
  enter,
  choose,
  read,
  seed,
  until,
}) {
  const registers = "/api/ot/registers";
  const fault = (...args) =>
    js(`ottaTest.failOnce(...${JSON.stringify(args)})`);
  const hold = (...args) => js(`ottaTest.holdOnce(...${JSON.stringify(args)})`);
  const held = () =>
    until("Request reached fault gate", () => js("ottaTest.held"));
  const release = () => js("ottaTest.release()");
  const closed = () =>
    until("Editor closed", () =>
      js('!document.querySelector("[role=dialog]")'),
    );
  const count = (method, path) =>
    js(
      `ottaTest.calls.filter(c=>c.method===${JSON.stringify(method)}&&c.path===${JSON.stringify(path)}).length`,
    );
  const submitTwice = () =>
    js(
      '(() => { const f=document.querySelector("form");f.requestSubmit();f.requestSubmit(); })()',
    );
  const card = async (label, id) => {
    const target = `[...document.querySelectorAll('article button')].find(b=>b.textContent.trim()===${JSON.stringify(label)}&&b.getAttribute('aria-label')?.endsWith("register ${id}"))`;
    await until(label + " register " + id, () => js(`Boolean(${target})`));
    await js(target + ".click()");
  };
  const paper = (text) =>
    until("Preview contains " + text, () =>
      js(
        `document.querySelector('article[aria-label="Overtime duty register paper"]')?.innerText.includes(${JSON.stringify(text)})`,
      ),
    );
  const month = (name) => choose("Month", name);

  await see("Welcome");
  await click("Open OT");
  await click("Open Register");
  await click("Create Register");
  await enter("Employee Name", "TEST Draft");
  for (const action of ["Home", "Back"]) {
    await click(action);
    await see("Discard unsaved changes?");
    await click("Continue Editing");
    assert.equal(await js(field("Employee Name") + ".value"), "TEST Draft");
  }
  await click("Back");
  await click("Discard Changes");
  await heading("OT Duty Register");
  await see("Create or select a register");
  await click("Saved OT Registers");
  await heading("Saved OT Registers");
  await click("Back");
  await heading("OT Duty Register");
  await click("Back");
  await heading("OT Dashboard");

  await click("Create Register");
  await enter("Employee Name", "TEST Uncertain");
  await enter("Period From", "20/12/2026");
  await fault("POST", registers, "busy");
  await click("Save Register");
  await see("database is busy");
  assert.equal(await js(field("Employee Name") + ".value"), "TEST Uncertain");
  await hold("POST", registers);
  await fault("POST", registers, "lost");
  await submitTwice();
  await held();
  assert.equal(await count("POST", registers), 2);
  assert.equal(
    await js(
      '[...document.querySelectorAll("button")].filter(b=>["Home","Back"].includes(b.textContent.trim())).every(b=>b.disabled)',
    ),
    true,
  );
  await release();
  await see("The save could not be confirmed");
  await click("Check existing registers");
  await see("Verify the intended record");
  assert.equal(await count("POST", registers), 2);
  assert.equal(
    (await read(registers)).items.filter(
      (record) => record.employeeName === "TEST Uncertain",
    ).length,
    1,
  );
  await click("Back");
  await click("Discard Changes");
  await heading("OT Dashboard");

  await click("Create Register");
  await enter("Employee Name", "TEST Primary");
  await enter("Period From", "01/12/2026");
  await click("Save Register");
  await see("No duty rows have been recorded.");
  const primary = (await read(registers)).items.find(
    (record) => record.employeeName === "TEST Primary",
  );
  assert.ok(primary);
  await see("Register ID " + primary.id);
  const member = registers + "/" + primary.id;
  const entries = member + "/entries";
  const unrelated = await seed(registers, {
    periodFrom: "2026-11-01",
    employeeName: "TEST Unrelated",
  });
  await seed("/api/stations", {
    stationCode: "test-a",
    stationName: "TEST Alpha",
  });
  await seed("/api/stations", {
    stationCode: "test-b",
    stationName: "TEST Beta",
  });
  const dutyDate = "2026-12-01";
  const train = await seed(entries, {
    dutyType: "TRAIN_DUTY",
    dutyDate,
    trainNumber: "00042",
    rows: [
      { dutyDate, manualDutyMinutes: 0 },
      { dutyDate: "2026-12-02", periodicRestMinutes: 1650 },
    ],
  });
  const coexist = await seed(entries, {
    dutyType: "TR",
    dutyDate,
    rows: [{ dutyDate }],
  });
  const trainPath = "/api/ot/entries/" + train.id;
  const coexistPath = "/api/ot/entries/" + coexist.id;
  await click("Refresh register");
  await see("27:30");
  const targetRow = `[...document.querySelectorAll("tbody button")].find(b=>b.getAttribute("aria-label")?.endsWith("entry ${train.id}, row ${train.rows[0].id}"))`;
  await js(targetRow + ".click()");
  await click("Edit Selected Row");
  await enter("Home station rest", "01:15");
  await click("Save changes");
  await closed();
  await see("01:15");
  const changed = await read(trainPath);
  assert.equal(changed.rows[0].id, train.rows[0].id);
  assert.equal(changed.rows[0].rest.homeStationMinutes, 75);
  assert.deepEqual(changed.rows[1], train.rows[1]);
  assert.deepEqual(await read(coexistPath), coexist);

  await click("Advanced Add Duty Entry");
  await hold("GET", "/api/stations?search=Alpha");
  await enter("From station code", "Alpha");
  await held();
  await enter("From station code", "Beta");
  await see("1 local matches");
  await release();
  await choose("From station code", "TEST-B · TEST Beta", true);
  assert.equal(await js(field("From station code") + ".value"), "TEST-B");
  await fault("GET", "/api/stations?search=manual&limit=10", "interrupt");
  await enter("To station code", "manual");
  await see("Local lookup unavailable. Manual entry is available.");
  assert.equal(await js(field("To station code") + ".value"), "manual");
  await click("Cancel");
  await click("Discard Changes");
  await closed();

  // Existing preview, then held refresh, then a newer explicit selection.
  const beforePreview = await js("ottaTest.calls.length");
  await click("Print Preview");
  await paper("TEST Primary");
  await hold("GET", member);
  await click("Refresh Preview");
  await held();
  await choose(
    "Select OT Register",
    "01/11/2026 – 14/11/2026 · TEST Unrelated",
  );
  await click("Load Preview");
  await paper("TEST Unrelated");
  await release();
  assert.equal(
    await js(
      'document.querySelector("article").innerText.includes("TEST Primary")',
    ),
    false,
  );
  await fault("GET", registers + "/" + unrelated.id, "missing");
  await click("Refresh Preview");
  await see("The selected register no longer exists.");
  assert.equal(await js('document.querySelector("article") === null'), true);
  await click("Retry Preview");
  await paper("TEST Unrelated");
  assert.equal(
    await js(
      '[...document.querySelectorAll("button")].filter(b=>["Print","Save PDF"].includes(b.textContent.trim())&&b.disabled).length',
    ),
    2,
  );
  assert.equal(
    await js(
      `ottaTest.calls.slice(${beforePreview}).every(c=>c.method==="GET")`,
    ),
    true,
  );
  await click("Back");
  await see("Register ID " + primary.id);
  await fault("GET", member, "replace", registers + "/" + unrelated.id);
  await click("Refresh register");
  await see("The selected register or its entries could not be loaded.");
  assert.equal(
    await js('document.body.innerText.includes("TEST Unrelated")'),
    false,
  );
  await click("Refresh register");
  await see("Register ID " + primary.id);

  for (const mismatch of ["entry", "row"]) {
    await click("Print Preview");
    await paper("TEST Primary");
    await fault("GET", entries, "patch-duty", mismatch);
    await click("Refresh Preview");
    await see("Duty entries for the selected register could not be loaded.");
    assert.equal(await js('document.querySelector("article") === null'), true);
    await click("Retry Preview");
    await paper("TEST Primary");
    await click("Back");
    await see("Register ID " + primary.id);
  }
  const coexistRow = `[...document.querySelectorAll("tbody button")].find(b=>b.getAttribute("aria-label")?.endsWith("entry ${coexist.id}, row ${coexist.rows[0].id}"))`;
  await until("TR duty row", () => js(`Boolean(${coexistRow})`));
  await js(coexistRow + ".click()");
  await click("Delete Selected Entry");
  await click("Delete Duty Entry");
  await see("Duty entry deleted.");
  assert.equal((await read(coexistPath)).error.code, "DUTY_ENTRY_NOT_FOUND");
  assert.deepEqual(await read(trainPath), changed);

  for (let day = 1; day <= 21; day++) {
    await seed(registers, {
      periodFrom: "2025-01-" + String(day).padStart(2, "0"),
      employeeName: "TEST Page " + day,
    });
  }
  await click("Back");
  await click("View Registers");
  await month("January");
  await enter("Year", "2025");
  await click("Apply Filters");
  await see("Page 1 of 2");
  await click("Next");
  await see("Page 2 of 2");
  const secondPage = await read(registers + "?month=1&year=2025&page=2");
  const last = secondPage.items[0].id;
  await card("Open Register", last);
  await see("Register ID " + last);
  await click("Back");
  await see("Page 2 of 2");
  assert.equal(await js(field("Year") + ".value"), "2025");
  assert.match(await js(field("Month") + ".innerText"), /January/);
  await click("Reset Filters");
  await see("TEST Primary");

  await fault("GET", member, "replace", registers + "/" + unrelated.id);
  await card("Edit", primary.id);
  await see("Register details could not be loaded.");
  assert.equal(
    await js(
      'Boolean(document.querySelector("[role=dialog] input[name=employeeName]"))',
    ),
    false,
  );
  await click("Retry");
  await until("Retry opened the correct register", () =>
    js(`${field("Employee Name")}?.value === "TEST Primary"`),
  );
  await click("Cancel");
  await closed();
  assert.equal(await count("PATCH", registers + "/" + unrelated.id), 0);

  const before = await count("DELETE", member);
  await card("Delete", primary.id);
  await see("Delete OT register?");
  assert.equal(await js("document.activeElement.textContent.trim()"), "Cancel");
  await click("Delete Register");
  await see("Delete register and its duties?");
  assert.equal(await count("DELETE", member + "?confirm=true"), 0);
  await click("Cancel");
  await closed();
  assert.equal((await read(trainPath)).id, train.id);
  await card("Delete", primary.id);
  await click("Delete Register");
  await click("Delete Register and Duties");
  await see("Register deleted.");
  assert.equal(await count("DELETE", member), before + 2);
  assert.equal(await count("DELETE", member + "?confirm=true"), 1);
  assert.equal((await read(trainPath)).error.code, "DUTY_ENTRY_NOT_FOUND");
  assert.equal((await read(coexistPath)).error.code, "DUTY_ENTRY_NOT_FOUND");
  assert.deepEqual(await read(registers + "/" + unrelated.id), unrelated);

  await click("Back");
  const beforeDocuments = await js("ottaTest.calls.length");
  await click("View Documents");
  await heading("Printed Documents");
  await see("No printed documents yet");
  assert.equal(
    await js(
      '[...document.querySelectorAll("main select, main input, main button:disabled")].filter(e=>e.disabled).length',
    ),
    6,
  );
  assert.equal(
    await js(
      `ottaTest.calls.slice(${beforeDocuments}).some(c=>c.path?.startsWith("/api/ot/"))`,
    ),
    false,
  );
  await click("Go to Print Preview");
  await heading("Print Preview");
  await see("Select a saved register and choose Load Preview.");
  await click("Back");
  await heading("Printed Documents");
  await click("Home");
  await see("Welcome");
}

const modes = process.argv.slice(2);
for (const mode of modes.length ? modes : ["REST", "IPC"]) {
  assert.ok(["REST", "IPC"].includes(mode), "Expected REST or IPC");
  await run(mode);
}
