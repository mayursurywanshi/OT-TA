import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  pdfFilename,
  storePortablePdf,
} from "../../src/electron/printing/pdf-storage.js";
import { resolveStorage } from "../../src/electron/storage.js";

vi.mock("node:fs", async (load) => {
  const actual = await load<typeof import("node:fs")>();
  return {
    ...actual,
    writeFileSync: vi.fn(actual.writeFileSync),
    fsyncSync: vi.fn(actual.fsyncSync),
    openSync: vi.fn(actual.openSync),
  };
});
const record = {
  id: 1,
  period: { from: "2026-12-01", to: "2026-12-14", month: 12, year: 2026 },
};
const content = Buffer.from("%PDF-synthetic staged bytes");
let root: string;
let out: string;
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), "otta-pdf-store-")));
  out = join(root, "printed-documents", "OT");
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
  vi.clearAllMocks();
});
const allow = async () => true;
const save = (authorize = allow) =>
  storePortablePdf(root, record, content, authorize);

it("maps portable drive roots independently and uses Windows-compatible minimal filenames", () => {
  for (const drive of ["E", "Q"]) {
    const portable = resolveStorage({
      platform: "win32",
      packaged: true,
      applicationPath: "",
      executablePath: `${drive}:\\OT-TA\\OT-TA.exe`,
    });
    expect(portable.printedOt).toBe(`${drive}:\\OT-TA\\printed-documents\\OT`);
  }
  expect(pdfFilename(record)).toBe("OT_2026-12-01_to_2026-12-14_R001.pdf");
  expect(pdfFilename({ ...record, id: 9050 }, 1111)).toBe(
    "OT_2026-12-01_to_2026-12-14_R9050_1111.pdf",
  );
  expect(() =>
    pdfFilename({
      ...record,
      period: { ...record.period, from: "../2026-12-01" },
    }),
  ).toThrow();
  expect(() => pdfFilename({ ...record, id: 0 })).toThrow();
});

it("saves first and concurrent later copies without overwriting and leaves no temp files", async () => {
  const first = await save();
  expect(first).toEqual({
    filename: pdfFilename(record),
    relativePath: "printed-documents/OT/" + pdfFilename(record),
  });
  const [a, b] = await Promise.all([save(), save()]);
  expect([a?.filename, b?.filename].sort()).toEqual([
    pdfFilename(record, 2),
    pdfFilename(record, 3),
  ]);
  expect(fs.readdirSync(out).sort()).toEqual(
    [1, 2, 3].map((n) => pdfFilename(record, n)).sort(),
  );
  for (const n of [1, 2, 3])
    expect(fs.readFileSync(join(out, pdfFilename(record, n)))).toEqual(content);
});

it("honors case-insensitive collisions and continues beyond three-digit suffixes", async () => {
  fs.mkdirSync(out, { recursive: true });
  const existing = pdfFilename(record, 999).toLowerCase();
  fs.writeFileSync(join(out, existing), "older");
  expect((await save())?.filename).toBe(pdfFilename(record, 1000));
  expect(fs.readFileSync(join(out, existing), "utf8")).toBe("older");
});

it.each(["printed-documents", "printed-documents/OT"])(
  "rejects redirected components at %s",
  async (name) => {
    const target = join(root, "other");
    fs.mkdirSync(target);
    if (name.includes("/")) fs.mkdirSync(join(root, "printed-documents"));
    fs.symlinkSync(target, join(root, name), "junction");
    await expect(save()).rejects.toThrow();
    expect(fs.readdirSync(target)).toEqual([]);
  },
);

it("does not recreate an unavailable root or accept relative roots", async () => {
  const missing = join(root, "disconnected");
  await expect(
    storePortablePdf(missing, record, content, allow),
  ).rejects.toThrow();
  expect(fs.existsSync(missing)).toBe(false);
  await expect(
    storePortablePdf("../relative", record, content, allow),
  ).rejects.toThrow();
});

it("aborts after staging when the snapshot is stale or cancelled and removes the temporary file", async () => {
  const authorize = vi.fn(async () => {
    expect(fs.readdirSync(out)).toEqual([
      expect.stringMatching(/^\.otta-pdf-.*\.tmp$/),
    ]);
    return false;
  });
  expect(await save(authorize)).toBeUndefined();
  expect(authorize).toHaveBeenCalledOnce();
  expect(fs.readdirSync(out)).toEqual([]);
});

it("revalidates directory identity immediately before publication", async () => {
  const target = join(root, "different");
  fs.mkdirSync(target);
  await expect(
    save(async () => {
      fs.renameSync(out, join(root, "previous"));
      fs.symlinkSync(target, out, "junction");
      return true;
    }),
  ).rejects.toThrow();
  expect(fs.readdirSync(target)).toEqual([]);
  expect(fs.readdirSync(join(root, "previous"))).toEqual([
    expect.stringMatching(/\.tmp$/),
  ]);
});

it("removes the operation-owned incomplete final on a confirmed interrupted write", async () => {
  const actual = await vi.importActual<typeof import("node:fs")>("node:fs");
  vi.mocked(fs.writeFileSync).mockImplementationOnce((fd) => {
    actual.writeFileSync(fd, "partial");
    throw Object.assign(Error("Synthetic write interruption"), {
      code: "ENOSPC",
    });
  });
  await expect(save()).rejects.toMatchObject({ reason: "storage" });
  expect(fs.readdirSync(out)).toEqual([]);
});

it("reports uncertainty after completed writing but failed flush and retains the candidate", async () => {
  vi.mocked(fs.fsyncSync).mockImplementationOnce(() => {
    throw Error("Synthetic flush failure");
  });
  await expect(save()).rejects.toMatchObject({ reason: "publication-unknown" });
  expect(fs.readdirSync(out)).toEqual([pdfFilename(record)]);
  expect(fs.readFileSync(join(out, pdfFilename(record)))).toEqual(content);
});

it.each(["EACCES", "EROFS"])(
  "removes staging when final exclusive creation fails with %s",
  async (code) => {
    await expect(
      save(async () => {
        vi.mocked(fs.openSync).mockImplementationOnce(() => {
          throw Object.assign(Error("Synthetic storage failure"), { code });
        });
        return true;
      }),
    ).rejects.toMatchObject({ code });
    expect(fs.readdirSync(out)).toEqual([]);
  },
);
