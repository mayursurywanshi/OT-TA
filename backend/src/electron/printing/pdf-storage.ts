import { createHash, randomUUID } from "node:crypto";
import {
  closeSync,
  fsyncSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readSync,
  realpathSync,
  unlinkSync,
  writeFileSync,
  type Stats,
} from "node:fs";
import { open } from "node:fs/promises";
import { isAbsolute, join, posix, win32 } from "node:path";
import { z } from "zod";
import type { OtRegister } from "../../../../shared/types/ot/register.js";
import { descendant } from "../storage.js";

type Register = Pick<OtRegister, "id" | "period">;
const date = z.iso.date();
const positive = (value: number) => Number.isSafeInteger(value) && value > 0;
const padded = (value: number) => String(value).padStart(3, "0");
const digest = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");

export function pdfFilename(record: Register, copy = 1) {
  const { from, to } = record.period;
  if (
    !positive(record.id) ||
    !positive(copy) ||
    !date.safeParse(from).success ||
    !date.safeParse(to).success ||
    from > to
  )
    throw new Error("Invalid register naming data.");
  return `OT_${from}_to_${to}_R${padded(record.id)}${copy === 1 ? "" : `_${padded(copy)}`}.pdf`;
}

function nextCopy(record: Register, names: string[]) {
  const base = pdfFilename(record).slice(0, -4).toLowerCase();
  let largest = 0;
  for (const name of names) {
    const lower = name.toLowerCase();
    if (lower === base + ".pdf") largest = Math.max(largest, 1);
    if (!lower.startsWith(base + "_") || !lower.endsWith(".pdf")) continue;
    const suffix = lower.slice(base.length + 1, -4);
    const copy = Number(suffix);
    if (/^\d{3,}$/.test(suffix) && positive(copy))
      largest = Math.max(largest, copy);
  }
  return largest + 1;
}

const hasCode = (error: unknown, code: string) =>
  error instanceof Error && "code" in error && error.code === code;
const same = (a: Stats, b: Stats) =>
  a.dev === b.dev && a.ino === b.ino && a.birthtimeMs === b.birthtimeMs;
const samePath = (a: string, b: string) =>
  process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;

export class PdfStorageError extends Error {
  constructor(readonly reason: "storage" | "publication-unknown") {
    super(reason);
  }
}

export async function storePortablePdf(
  root: string,
  record: Register,
  bytes: Buffer,
  authorize: () => Promise<boolean>,
  signal?: AbortSignal,
  folder: "printed-documents/OT" | "Saved Register" = "printed-documents/OT",
  reservedNames: readonly string[] = [],
) {
  if (signal?.aborted) return;
  if (!isAbsolute(root)) throw new PdfStorageError("storage");
  const rootStat = lstatSync(root);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink())
    throw new PdfStorageError("storage");
  const hostPath = process.platform === "win32" ? win32 : posix;
  const physicalRoot = realpathSync(root);
  const directory = descendant(physicalRoot, folder, hostPath);
  const directories =
    folder === "Saved Register"
      ? [directory]
      : [descendant(physicalRoot, "printed-documents", hostPath), directory];
  function validate(parent: string, expected?: Stats) {
    const current = lstatSync(parent);
    if (
      !current.isDirectory() ||
      current.isSymbolicLink() ||
      current.dev !== rootStat.dev ||
      !samePath(realpathSync(parent), parent) ||
      (expected && !same(current, expected))
    )
      throw new PdfStorageError("storage");
    return current;
  }
  if (
    !samePath(realpathSync(root), physicalRoot) ||
    !same(lstatSync(root), rootStat)
  )
    throw new PdfStorageError("storage");
  for (const path of directories) {
    try {
      mkdirSync(path);
    } catch (error) {
      if (!hasCode(error, "EEXIST")) throw error;
    }
    validate(path);
  }
  const directoryStats = directories.map((path) => validate(path));
  function revalidate() {
    if (
      !samePath(realpathSync(root), physicalRoot) ||
      !same(lstatSync(root), rootStat)
    )
      throw new PdfStorageError("storage");
    directories.forEach((path, index) => validate(path, directoryStats[index]));
  }
  function removeOwned(path: string, expected: Stats | undefined) {
    if (!expected) return;
    try {
      revalidate();
      const current = lstatSync(path);
      if (
        current.isFile() &&
        !current.isSymbolicLink() &&
        same(current, expected)
      )
        unlinkSync(path);
    } catch {
      /* Storage may be unavailable. Never follow a replacement path. */
    }
  }

  revalidate();
  const temporary = join(directory, `.otta-pdf-${randomUUID()}.tmp`);
  let temporaryStat: Stats | undefined;
  const expectedHash = digest(bytes);
  try {
    const staged = await open(temporary, "wx+", 0o600);
    const prepared = Buffer.allocUnsafe(bytes.length);
    try {
      temporaryStat = await staged.stat();
      await staged.writeFile(bytes);
      await staged.sync();
      let offset = 0;
      while (offset < prepared.length) {
        const { bytesRead } = await staged.read(
          prepared,
          offset,
          prepared.length - offset,
          offset,
        );
        if (!bytesRead) throw new PdfStorageError("storage");
        offset += bytesRead;
      }
      if ((await staged.stat()).size !== bytes.length)
        throw new PdfStorageError("storage");
    } finally {
      await staged.close();
    }
    revalidate();
    if (
      !same(lstatSync(temporary), temporaryStat) ||
      !samePath(realpathSync(temporary), temporary)
    )
      throw new PdfStorageError("storage");
    if (prepared.length !== bytes.length || digest(prepared) !== expectedHash)
      throw new PdfStorageError("storage");
    if (!(await authorize()) || signal?.aborted) return;
    // Publication is synchronous from authorization through final verification.
    // The app cannot claim cancellation after these bytes have been committed.
    revalidate();
    for (let attempt = 0; attempt < 32; attempt++) {
      const filename = pdfFilename(
        record,
        nextCopy(record, [...readdirSync(directory), ...reservedNames]),
      );
      const destination = join(directory, filename);
      revalidate();
      let descriptor: number;
      try {
        descriptor = openSync(destination, "wx+", 0o600);
      } catch (error) {
        if (hasCode(error, "EEXIST")) continue;
        throw error;
      }
      let owned: Stats | undefined;
      let written = false;
      try {
        owned = fstatSync(descriptor);
        writeFileSync(descriptor, prepared);
        written = true;
        fsyncSync(descriptor);
        const hash = createHash("sha256");
        const block = Buffer.allocUnsafe(64 * 1024);
        let length = 0;
        for (
          let read = readSync(descriptor, block, 0, block.length, length);
          read > 0;
          read = readSync(descriptor, block, 0, block.length, length)
        ) {
          hash.update(block.subarray(0, read));
          length += read;
        }
        revalidate();
        if (
          length !== prepared.length ||
          hash.digest("hex") !== expectedHash ||
          !same(lstatSync(destination), owned) ||
          !samePath(realpathSync(destination), destination)
        )
          throw new PdfStorageError("publication-unknown");
        closeSync(descriptor);
        return { filename, relativePath: `${folder}/${filename}` };
      } catch {
        try {
          closeSync(descriptor);
        } catch {
          /* Descriptor may already be closed. */
        }
        if (!written) {
          removeOwned(destination, owned);
          let absent = false;
          try {
            revalidate();
            absent = !readdirSync(directory).some(
              (name) => name.toLowerCase() === filename.toLowerCase(),
            );
          } catch {
            /* Cannot confirm the final directory after interruption. */
          }
          if (absent) throw new PdfStorageError("storage");
        }
        throw new PdfStorageError("publication-unknown");
      }
    }
    throw new PdfStorageError("storage");
  } finally {
    removeOwned(temporary, temporaryStat);
  }
}
