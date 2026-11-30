import { existsSync, lstatSync, mkdirSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { DatabaseError } from "./migrations.js";

const databaseName = "ot-ta.db";

function checkFile(path: string) {
  const entry = lstatSync(path, { throwIfNoEntry: false });
  if (
    entry &&
    (!entry.isFile() || entry.isSymbolicLink() || entry.nlink !== 1)
  ) {
    throw new DatabaseError("Unsafe database file or journal location.");
  }
}

export function databaseIn(directory: string) {
  if (!isAbsolute(directory))
    throw new DatabaseError("Database directory must be absolute.");
  const filename = join(directory, databaseName);
  for (const suffix of ["", "-journal", "-wal", "-shm"])
    checkFile(filename + suffix);
  return filename;
}

function developmentPath(root: string, folders: string[], create: boolean) {
  if (!isAbsolute(root))
    throw new DatabaseError("Development project root must be absolute.");
  let directory = root;
  for (const name of folders) {
    directory = join(directory, name);
    if (create) {
      try {
        mkdirSync(directory, { mode: 0o700 });
      } catch (error) {
        if (!(
          error instanceof Error &&
          "code" in error &&
          error.code === "EEXIST"
        ))
          throw error;
      }
    }
    const entry = lstatSync(directory);
    if (!entry.isDirectory() || entry.isSymbolicLink()) {
      throw new DatabaseError("Unsafe development database directory.");
    }
  }

  return databaseIn(directory);
}

export function nativeDatabasePath(projectRoot: string, create: boolean) {
  return developmentPath(projectRoot, [".runtime", "native-db"], create);
}

export function developmentDatabasePath(projectRoot: string, create: boolean) {
  const inDocker =
    process.env.OTTA_CONTAINER === "1" && existsSync("/.dockerenv");
  return inDocker
    ? developmentPath("/tmp", ["ot-ta-docker-data"], create)
    : nativeDatabasePath(projectRoot, create);
}
