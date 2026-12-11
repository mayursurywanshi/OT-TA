import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmdirSync,
} from "node:fs";
import { join, posix, win32 } from "node:path";

interface StorageLocation {
  platform: NodeJS.Platform;
  packaged: boolean;
  applicationPath: string;
  executablePath: string;
  portableDirectory?: string;
}

export function descendant(root: string, child: string, path = posix) {
  const resolved = path.resolve(root, child);
  const relative = path.relative(root, resolved);
  if (
    path.isAbsolute(child) ||
    !relative ||
    relative === ".." ||
    relative.startsWith(".." + path.sep) ||
    path.isAbsolute(relative)
  ) {
    throw new Error("Storage path escapes the approved root.");
  }
  return resolved;
}

export function resolveStorage(location: StorageLocation) {
  const path = location.platform === "win32" ? win32 : posix;
  const root = location.packaged
    ? (location.portableDirectory ?? path.dirname(location.executablePath))
    : descendant(location.applicationPath, ".runtime/desktop", path);
  if (
    !path.isAbsolute(root) ||
    (path === win32 && !/^[A-Za-z]:[\\/]/.test(root))
  ) {
    throw new Error("The application storage location is unavailable.");
  }
  return {
    root: path.normalize(root),
    data: descendant(root, "data", path),
    printed: descendant(root, "printed-documents", path),
    printedOt: descendant(root, "printed-documents/OT", path),
    printedTa: descendant(root, "printed-documents/TA", path),
    profile: descendant(root, ".runtime/profile", path),
    session: descendant(root, ".runtime/session", path),
    logs: descendant(root, ".runtime/logs", path),
    crashDumps: descendant(root, ".runtime/crash-dumps", path),
  };
}

export function prepareLocalElectronProfile(localAppData: string) {
  const parent = realpathSync(localAppData);
  const directory = join(parent, "OT-TA-Runtime");
  try {
    mkdirSync(directory, { mode: 0o700 });
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "EEXIST"))
      throw error;
  }
  const entry = lstatSync(directory);
  const actual = realpathSync(directory);
  const matches =
    process.platform === "win32"
      ? actual.toLowerCase() === directory.toLowerCase()
      : actual === directory;
  if (!entry.isDirectory() || entry.isSymbolicLink() || !matches)
    throw new Error("Unsafe local Electron profile.");
  return directory;
}

export function prepareStorage(
  storage: ReturnType<typeof resolveStorage>,
  packaged: boolean,
  usePortableSession = true,
) {
  const path = process.platform === "win32" ? win32 : posix;
  const requireDirectory = (directory: string) => {
    const entry = lstatSync(directory);
    if (!entry.isDirectory() || entry.isSymbolicLink())
      throw new Error("Unsafe storage directory.");
    return entry;
  };
  const createDirectory = (directory: string) => {
    try {
      mkdirSync(directory);
    } catch (error) {
      if (!(
        error instanceof Error &&
        "code" in error &&
        error.code === "EEXIST"
      ))
        throw error;
    }
    requireDirectory(directory);
  };
  const checkWritable = (directory: string) =>
    rmdirSync(mkdtempSync(path.join(directory, ".otta-write-")));
  if (!packaged) {
    createDirectory(path.dirname(storage.root));
    createDirectory(storage.root);
  }
  const root = requireDirectory(storage.root);
  const physicalRoot = realpathSync(storage.root);
  const samePath = (a: string, b: string) =>
    path === win32 ? a.toLowerCase() === b.toLowerCase() : a === b;
  if (packaged && path === win32 && !samePath(storage.root, physicalRoot)) {
    throw new Error("Unsafe storage directory.");
  }
  function validateChild(directory: string) {
    if (
      requireDirectory(directory).dev !== root.dev ||
      !samePath(realpathSync(directory), directory)
    ) {
      throw new Error("Unsafe storage directory.");
    }
  }
  checkWritable(physicalRoot);
  for (const directory of [
    storage.data,
    storage.printed,
    storage.printedOt,
    storage.printedTa,
  ]) {
    const relative = path.relative(storage.root, directory);
    try {
      validateChild(descendant(physicalRoot, relative, path));
    } catch (error) {
      if (!(
        error instanceof Error &&
        "code" in error &&
        error.code === "ENOENT"
      ))
        throw error;
    }
  }

  for (const directory of [
    storage.profile,
    ...(usePortableSession ? [storage.session] : []),
    storage.logs,
    storage.crashDumps,
  ]) {
    const relative = path.relative(storage.root, directory);
    let current = physicalRoot;
    for (const segment of relative.split(path.sep)) {
      current = descendant(current, segment, path);
      createDirectory(current);
      validateChild(current);
    }
    checkWritable(current);
  }
}
