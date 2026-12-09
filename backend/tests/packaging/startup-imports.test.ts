import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const packaging = new URL("../../../scripts/packaging/", import.meta.url);
const {
  checkedPaths,
  discoverStartupImports,
  exactApplicationAllowlist,
  startupEntries,
  verifyStartupInventory,
} = await import(new URL("startup-imports.mjs", packaging).href);
const { applicationPaths } = await import(
  new URL("verify.mjs", packaging).href
);
const builder = readFileSync(
  new URL("../../../electron-builder.yml", import.meta.url),
  "utf8",
);
const desktop = "dist/desktop/";
const credential =
  desktop + "backend/src/electron/ipc/train/online-lookup.credential.js";
const ipc = desktop + "backend/src/electron/ipc/train/online-lookup.ipc.js";
const provider =
  desktop + "backend/src/modules/train/online-lookup/provider.js";
const contract = desktop + "shared/validations/train/online-lookup.js";
const omitted = [credential, ipc, provider, contract];

const fixture = {
  [startupEntries[0]]: `
    import "./ipc/train/online-lookup.credential.js";
    void import(\`./ipc/train/online-lookup.ipc.js\`);
    export { readFile } from "node:fs";
    import "electron";
  `,
  [startupEntries[1]]: 'require("electron"); require("zod");',
  [credential]: "",
  [ipc]: `import "../../../modules/train/online-lookup/provider.js";
    import "../../../../../shared/validations/train/online-lookup.js";`,
  [provider]: "",
  [contract]: "",
};

function discover(files: Record<string, string> = fixture) {
  return discoverStartupImports(
    Object.keys(files),
    (path: string) => files[path],
  );
}

describe("startup package verification", () => {
  it("discovers the required modules separately from built-ins, Electron and external dependencies", () => {
    const startup = discover();
    expect(startup).toEqual({
      local: [...startupEntries, ...omitted].sort(),
      builtins: ["node:fs"],
      electron: ["electron"],
      external: ["zod"],
    });
    expect(() =>
      verifyStartupInventory(
        startup,
        exactApplicationAllowlist(builder),
        applicationPaths,
      ),
    ).not.toThrow();
  });

  it.each(omitted)(
    "rejects omission from the builder allowlist: %s",
    (path) => {
      const stripped = builder.replace(`  - ${path}\n`, "");
      expect(() =>
        verifyStartupInventory(
          discover(),
          exactApplicationAllowlist(stripped),
          applicationPaths,
        ),
      ).toThrow(`Missing startup module in packaging allowlist: ${path}`);
    },
  );

  it.each(omitted)("rejects omission from the verifier: %s", (path) => {
    expect(() =>
      verifyStartupInventory(
        discover(),
        exactApplicationAllowlist(builder),
        applicationPaths.filter((file: string) => file !== path),
      ),
    ).toThrow(`Missing startup module in verifier inventory: ${path}`);
  });

  it("fails if a transitive compiled file is absent", () => {
    const files = { ...fixture };
    delete files[provider];
    expect(() => discover(files)).toThrow(
      `Missing compiled dependency: ${ipc}`,
    );
  });

  it("fails if a startup entry point is absent", () => {
    const files = { ...fixture };
    delete files[startupEntries[1]];
    expect(() => discover(files)).toThrow("Missing compiled entry point");
  });

  it("finds newly introduced local imports even when both lists agree", () => {
    const novel = desktop + "backend/src/electron/new-startup.js";
    const startup = discover({
      ...fixture,
      [startupEntries[0]]: 'import "./new-startup.js";',
      [novel]: "",
    });
    expect(startup.local).toContain(novel);
    expect(() =>
      verifyStartupInventory(
        startup,
        exactApplicationAllowlist(builder),
        applicationPaths,
      ),
    ).toThrow(`Missing startup module in packaging allowlist: ${novel}`);
  });

  it("resolves CommonJS extensions, directory indexes and cycles without executing modules", () => {
    const preload = startupEntries[1];
    const helper = desktop + "backend/src/electron/helper.js";
    const index = desktop + "backend/src/electron/nested/index.js";
    const data = desktop + "backend/src/electron/data.json";
    const result = discover({
      [startupEntries[0]]: 'throw Error("would execute");',
      [preload]:
        'require("./helper"); module.require("./nested"); require("./data");',
      [helper]: 'require("./nested/");',
      [index]: 'require("../helper.js");',
      [data]: "{}",
    });
    expect(result.local).toEqual(
      [...startupEntries, helper, index, data].sort(),
    );
  });

  it("rejects a directory package whose entry selection is outside the supported resolver", () => {
    expect(() =>
      discover({
        ...fixture,
        [startupEntries[1]]: 'require("./nested");',
        [desktop + "backend/src/electron/nested/package.json"]:
          '{"main":"app.js"}',
      }),
    ).toThrow("Unsupported directory package resolution");
  });

  it("rejects native files before falling back to a directory index", () => {
    expect(() =>
      discover({
        ...fixture,
        [startupEntries[1]]: 'require("./nested");',
        [desktop + "backend/src/electron/nested.node"]: "",
        [desktop + "backend/src/electron/nested/index.js"]: "",
      }),
    ).toThrow("Unsupported native local dependency");
  });

  it("requires explicit ESM filenames", () => {
    expect(() =>
      discover({
        ...fixture,
        [startupEntries[0]]: 'import "./ipc/train/online-lookup.ipc";',
      }),
    ).toThrow("Missing compiled dependency");
  });

  it("rejects duplicate exact entries in either list or the runtime inventory", () => {
    expect(() =>
      exactApplicationAllowlist(
        builder.replace(`  - ${ipc}\n`, `  - ${ipc}\n  - ${ipc}\n`),
      ),
    ).toThrow("Duplicate packaging allowlist path");
    expect(() =>
      verifyStartupInventory(discover(), exactApplicationAllowlist(builder), [
        ...applicationPaths,
        ipc,
      ]),
    ).toThrow("Duplicate verifier inventory path");
    expect(() => checkedPaths([ipc, ipc], "ASAR inventory")).toThrow(
      "Duplicate ASAR inventory path",
    );
  });

  it.each([
    "../bad.js",
    "/root.js",
    "path\\bad.js",
    "path//bad.js",
    "path./bad.js",
  ])("rejects invalid inventory paths: %s", (path) =>
    expect(() => checkedPaths([path], "fixture")).toThrow(
      "Invalid fixture path",
    ),
  );

  it.each(["../../../../outside.js", "./bad%2Fname.js", "./bad\\\\name.js"])(
    "rejects unsafe relative specifiers: %s",
    (specifier) =>
      expect(() =>
        discover({
          ...fixture,
          [startupEntries[0]]: `import ${JSON.stringify(specifier)};`,
        }),
      ).toThrow("Import leaves approved compiled directories"),
  );

  it("rejects Windows case collisions in filenames and directories", () => {
    expect(() =>
      discover({ ...fixture, [ipc.replace(".ipc.js", ".IPC.js")]: "" }),
    ).toThrow("Windows case collision");
    expect(() =>
      checkedPaths(["Sub/one.js", "sub/two.js"], "ASAR inventory"),
    ).toThrow("Windows case collision");
  });

  it("rejects disagreement even on a non-startup allowlist entry", () => {
    expect(() =>
      verifyStartupInventory(
        discover(),
        exactApplicationAllowlist(builder),
        applicationPaths.filter(
          (file: string) => file !== "dist/frontend/index.html",
        ),
      ),
    ).toThrow("Allowlist-only file: dist/frontend/index.html");
  });

  it.each([
    'import("./" + name)',
    "require(`./${name}.js`)",
    "module.require(value)",
  ])("fails closed on unresolved imports: %s", (expression) => {
    expect(() =>
      discover({ ...fixture, [startupEntries[0]]: `\n${expression};` }),
    ).toThrow(`Unresolved import or require in ${startupEntries[0]}:2`);
  });

  it.each([
    ".runtime/owner.db",
    ".runtime/owner.db-wal",
    ".runtime/owner.db-shm",
    "private/employee-record.csv",
    ".env",
    "credentials/mock.key",
    ".git/config",
    "evidence/internal.json",
    "references/source.jpg",
    "print-output/sample.pdf",
    "archive/deferred-reprint.zip",
    "backend/tests/fixture.js",
    "logs/runtime.log",
    "backups/dump.sql",
    "packaging-output/OT-TA.exe",
    "runtime-data/provider.json",
  ])("rejects a declared sensitive or test artifact: %s", (path) => {
    expect(() =>
      exactApplicationAllowlist(
        builder.replace("files:\n", `files:\n  - ${path}\n`),
      ),
    ).toThrow("Unexpected selector");
  });

  it("rejects broad includes and alternative output selectors", () => {
    expect(() =>
      exactApplicationAllowlist(
        builder.replace("files:\n", "files:\n  - dist/desktop/**\n"),
      ),
    ).toThrow("Unexpected selector");
    expect(() =>
      exactApplicationAllowlist(
        builder + "\nextraResources:\n  - secrets/**\n",
      ),
    ).toThrow("Unexpected alternate");
  });
});
