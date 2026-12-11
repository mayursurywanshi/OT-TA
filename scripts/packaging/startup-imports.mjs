import { lstatSync, readdirSync } from "node:fs";
import { isBuiltin } from "node:module";
import { join, posix } from "node:path";
import ts from "typescript";

const desktop = "dist/desktop";
export const startupEntries = [
  `${desktop}/backend/src/electron/main.js`,
  `${desktop}/backend/src/electron/preload.cjs`,
];

const isDesktopModule = (path) =>
  /^dist\/desktop\/(?:backend\/src|shared)\/.+\.(?:[cm]?js|json)$/.test(path);

export function checkedPaths(paths, label) {
  const exact = new Set();
  const canonical = new Map();
  for (const path of paths) {
    const parts = path.split("/");
    if (
      parts.some(
        (part) =>
          !/^[\w.-]+$/.test(part) ||
          part === "." ||
          part === ".." ||
          part.endsWith("."),
      )
    )
      throw Error(`Invalid ${label} path: ${path}`);
    if (exact.has(path)) throw Error(`Duplicate ${label} path: ${path}`);
    exact.add(path);
    let prefix = "";
    for (const part of parts) {
      prefix += (prefix ? "/" : "") + part;
      const key = prefix.toLowerCase();
      const existing = canonical.get(key);
      if (existing && existing !== prefix)
        throw Error(
          `Windows case collision in ${label}: ${existing}, ${prefix}`,
        );
      canonical.set(key, prefix);
    }
  }
  return exact;
}

export function compiledFileInventory(root) {
  for (const ancestor of ["dist", desktop]) {
    if (!lstatSync(join(root, ancestor)).isDirectory())
      throw Error(`Expected a real compiled directory: ${ancestor}`);
  }
  function scan(directory) {
    return readdirSync(join(root, directory), { withFileTypes: true }).flatMap(
      (entry) => {
        const path = `${directory}/${entry.name}`;
        if (entry.isDirectory()) return scan(path);
        if (entry.isFile()) return [path];
        throw Error(`Unexpected compiled filesystem entry: ${path}`);
      },
    );
  }
  return scan(desktop);
}

const electronModules = new Set([
  "electron",
  "electron/main",
  "electron/renderer",
  "electron/common",
]);

function localTarget(from, requested, commonjs, files) {
  const target = posix.normalize(posix.join(posix.dirname(from), requested));
  if (
    /[^\w./-]/.test(requested) ||
    !/^dist\/desktop\/(?:backend\/src|shared)\//.test(target)
  )
    throw Error(
      `Import leaves approved compiled directories: ${from} -> ${requested}`,
    );

  // Node's ESM loader requires an explicit filename. CommonJS also supports
  // extension lookup and an index file for a directory without package.json.
  const path = target.replace(/\/$/, "");
  if (commonjs && (path !== target || !files.has(path))) {
    if (path === target) {
      for (const extension of [".js", ".json"]) {
        if (files.has(path + extension)) return path + extension;
      }
      if (files.has(path + ".node"))
        throw Error(
          `Unsupported native local dependency: ${from} -> ${requested}`,
        );
    }
    if (files.has(`${path}/package.json`))
      throw Error(
        `Unsupported directory package resolution: ${from} -> ${requested}`,
      );
    for (const index of ["index.js", "index.json"]) {
      if (files.has(`${path}/${index}`)) return `${path}/${index}`;
    }
  }
  if (!files.has(target))
    throw Error(
      `Missing compiled dependency: ${from} -> ${requested} (resolved to ${target})`,
    );
  return target;
}

export function discoverStartupImports(paths, read, entries = startupEntries) {
  const files = checkedPaths(paths, "compiled inventory");
  const local = new Set();
  const builtins = new Set();
  const electron = new Set();
  const external = new Set();

  function walk(path) {
    if (local.has(path)) return;
    if (!isDesktopModule(path))
      throw Error(`Unsupported compiled module path: ${path}`);
    if (!files.has(path)) throw Error(`Missing compiled entry point: ${path}`);
    local.add(path);
    if (path.endsWith(".json")) {
      JSON.parse(read(path));
      return;
    }
    const source = ts.createSourceFile(
      path,
      read(path),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.JS,
    );
    if (source.parseDiagnostics.length)
      throw Error(`Cannot parse compiled module: ${path}`);

    function follow(specifier, location, commonjs = false) {
      if (
        !specifier ||
        !(
          ts.isStringLiteral(specifier) ||
          ts.isNoSubstitutionTemplateLiteral(specifier)
        )
      ) {
        const line =
          source.getLineAndCharacterOfPosition(location.getStart(source)).line +
          1;
        throw Error(
          `Unresolved import or require in ${path}:${line}: ${location.getText(source)}`,
        );
      }
      const value = specifier.text;
      if (/^\.{1,2}(?:\/|$)/.test(value))
        walk(localTarget(path, value, commonjs, files));
      else if (isBuiltin(value)) builtins.add(value);
      else if (electronModules.has(value)) electron.add(value);
      else if (/^(?:@[\w.-]+\/)?[\w][\w.-]*(?:\/[\w.-]+)*$/.test(value))
        external.add(value);
      else throw Error(`Unsupported module specifier in ${path}: ${value}`);
    }

    function visit(node) {
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
        if (node.moduleSpecifier) follow(node.moduleSpecifier, node);
      } else if (ts.isCallExpression(node)) {
        const { expression, arguments: args } = node;
        if (expression.kind === ts.SyntaxKind.ImportKeyword)
          follow(args[0], node);
        else if (
          (ts.isIdentifier(expression) && expression.text === "require") ||
          (ts.isPropertyAccessExpression(expression) &&
            ts.isIdentifier(expression.expression) &&
            expression.expression.text === "module" &&
            expression.name.text === "require")
        )
          follow(args[0], node, true);
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }

  for (const entry of entries) walk(entry);
  return Object.fromEntries(
    Object.entries({ local, builtins, electron, external }).map(
      ([key, values]) => [key, [...values].sort()],
    ),
  );
}

const existingPatterns = [
  "  - dist/frontend/assets/*.js",
  "  - dist/frontend/assets/*.css",
  '  - "!node_modules/**"',
  "  - from: node_modules/zod",
  "    to: node_modules/zod",
  "    filter:",
  "      - package.json",
  "      - LICENSE",
  "      - index.js",
  "      - v4/**/*.js",
];

export function exactApplicationAllowlist(config) {
  if (
    (config.match(/^\s*files:/gm)?.length ?? 0) !== 1 ||
    /^\s*(?:extraFiles|extraResources|asarUnpack):/m.test(config)
  )
    throw Error("Unexpected alternate Electron Builder file selection");
  const block = /^files:\s*\r?\n((?:[ \t]+[^\r\n]*\r?\n)+)/m.exec(config);
  if (!block) throw Error("Missing explicit Electron Builder files block");
  const exact = [];
  const patterns = [];
  for (const line of block[1].trimEnd().split(/\r?\n/)) {
    const path = /^ {2}- ([\w./-]+)$/.exec(line)?.[1];
    if (
      path &&
      (isDesktopModule(path) ||
        path === "dist/frontend/index.html" ||
        path === "dist/frontend/assets/indian-railways-logo.png")
    )
      exact.push(path);
    else patterns.push(line);
  }
  if (JSON.stringify(patterns) !== JSON.stringify(existingPatterns))
    throw Error("Unexpected selector in Electron Builder files block");
  return checkedPaths(exact, "packaging allowlist");
}

export function verifyStartupInventory(startup, allowlist, verifier) {
  const expected = checkedPaths(verifier, "verifier inventory");
  const issues = [];
  for (const path of startup.local) {
    if (!allowlist.has(path))
      issues.push(`Missing startup module in packaging allowlist: ${path}`);
    if (!expected.has(path))
      issues.push(`Missing startup module in verifier inventory: ${path}`);
  }
  for (const path of allowlist) {
    if (!expected.has(path)) issues.push(`Allowlist-only file: ${path}`);
  }
  for (const path of expected) {
    if (!allowlist.has(path)) issues.push(`Verifier-only file: ${path}`);
  }
  if (issues.length) throw Error(issues.join("\n"));
}
