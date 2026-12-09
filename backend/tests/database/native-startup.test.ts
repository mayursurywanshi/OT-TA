import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";

const serverFile = fileURLToPath(
  new URL("../../src/server.ts", import.meta.url),
);
const tsx = import.meta.resolve("tsx");
const fixture = "disposable database access sentinel";
let root: string;
let launch: string;
let workspace: string;
let legacyDatabase: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "otta-native-start-"));
  launch = join(root, "launch");
  workspace = join(root, "synthetic");
  mkdirSync(workspace);
  mkdirSync(join(launch, ".runtime", "native-db"), { recursive: true });
  legacyDatabase = join(launch, ".runtime", "native-db", "ot-ta.db");
  writeFileSync(legacyDatabase, fixture);
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

function start(port: number, selected?: string) {
  const child = spawn(process.execPath, ["--import", tsx, serverFile], {
    cwd: launch,
    env: {
      NODE_ENV: "test",
      BACKEND_PORT: String(port),
      ...(selected === undefined ? {} : { OTTA_NATIVE_WORKSPACE: selected }),
    },
    stdio: ["ignore", "ignore", "pipe"],
  });
  let error = "";
  child.stderr.setEncoding("utf8").on("data", (text) => (error += text));
  return { child, closed: once(child, "close"), error: () => error };
}

async function listen() {
  const listener = createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const address = listener.address();
  if (typeof address !== "object" || address === null)
    throw new Error("No port");
  return { listener, port: address.port };
}

async function close(listener: ReturnType<typeof createServer>) {
  await new Promise<void>((resolve) => listener.close(() => resolve()));
}

it("refuses startup when only .env supplies a storage workspace", async () => {
  writeFileSync(join(launch, ".env"), `OTTA_NATIVE_WORKSPACE=${workspace}\n`);
  const server = start(4317);
  expect((await server.closed)[0]).toBe(1);
  expect(server.error()).toContain("Set OTTA_NATIVE_WORKSPACE");
  expect(existsSync(join(workspace, ".runtime"))).toBe(false);
  expect(readFileSync(legacyDatabase, "utf8")).toBe(fixture);
});

it("refuses to use the launch directory as its workspace", async () => {
  const server = start(4317, launch);
  expect((await server.closed)[0]).toBe(1);
  expect(server.error()).toContain("separate from the launch directory");
  expect(readFileSync(legacyDatabase, "utf8")).toBe(fixture);
});

it("does not create or open a database if the port is occupied", async () => {
  const { listener, port } = await listen();
  try {
    const server = start(port, workspace);
    expect((await server.closed)[0]).toBe(1);
    expect(server.error()).toContain("could not listen");
    expect(existsSync(join(workspace, ".runtime"))).toBe(false);
    expect(readFileSync(legacyDatabase, "utf8")).toBe(fixture);
  } finally {
    await close(listener);
  }
});

it("starts and serves register operations from an explicitly selected disposable workspace", async () => {
  const { listener, port } = await listen();
  await close(listener);
  const { child, closed } = start(port, workspace);
  try {
    const url = `http://127.0.0.1:${port}`;
    await expect
      .poll(
        async () => {
          try {
            return (
              await fetch(url + "/api/ot/registers", {
                signal: AbortSignal.timeout(300),
              })
            ).status;
          } catch {
            return undefined;
          }
        },
        { timeout: 3000 },
      )
      .toBe(200);
    expect(
      existsSync(join(workspace, ".runtime", "native-db", "ot-ta.db")),
    ).toBe(true);
    expect(readFileSync(legacyDatabase, "utf8")).toBe(fixture);
  } finally {
    child.kill();
    await closed;
  }
});
