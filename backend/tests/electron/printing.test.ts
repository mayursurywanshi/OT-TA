import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  PrintOutcome,
  PrintRenderInput,
  PrintRenderReport,
  PrintSnapshot,
} from "../../../shared/types/ipc/printing.js";
import { createPrintPreparation } from "../../src/electron/printing/preparation.js";
import { printAssetUrl } from "../../src/electron/protocol.js";

import {
  dispatchPrint,
  initializePrintAdapter,
  nativePrintOptions,
  nativePrintOutcome,
  type PrintAdapter,
} from "../../src/electron/printing/native-print.js";
import {
  generateOfflinePdf,
  matchesGeneratedPdf,
} from "../../src/electron/printing/offline-pdf.js";

function samplePdf(...widths: number[]) {
  const pages = (widths.length ? widths : [841.89]).map(
    (width, i) =>
      `${i + 1} 0 obj\n<</Type /Page\n/MediaBox [0 0 ${width} 595.28]>>\nendobj\n`,
  );
  const start = "%PDF-1.4\n" + pages.join("");
  return Buffer.from(
    start +
      `xref\n0 1\n0000000000 65535 f\nstartxref\n${start.length}\n%%EOF\n`,
  );
}

function snapshot() {
  return {
    record: { id: 1 },
    entries: [
      {
        id: 2,
        registerId: 1,
        rows: [{ id: 3, registerId: 1, dutyEntryId: 2 }],
      },
    ],
  } as PrintSnapshot;
}
const valid = ({
  operationId,
  fingerprint,
}: PrintRenderInput): PrintRenderReport => ({
  operationId,
  fingerprint,
  status: "valid",
  pages: 1,
});
async function tick() {
  for (let i = 0; i < 6; i++) await Promise.resolve();
}

function setup(
  savePdf?: Parameters<typeof createPrintPreparation>[0]["savePdf"],
  indexPdf?: Parameters<typeof createPrintPreparation>[0]["indexPdf"],
) {
  const read = vi.fn(() => snapshot());
  const render = vi.fn<
    (
      input: PrintRenderInput,
      signal: AbortSignal,
      onFailure: () => void,
    ) => Promise<PrintRenderReport>
  >(async (input) => valid(input));
  const print = vi.fn<() => Promise<PrintOutcome>>(async () => "submitted");
  const generatePdf = vi.fn<() => Promise<Buffer>>(async () => samplePdf());
  const prep = createPrintPreparation({
    print,
    generatePdf,
    savePdf,
    indexPdf,
    pdfMs: 75,
    read,
    render,
    timeoutMs: 50,
    readyMs: 100,
  });
  async function begin() {
    const start = await prep.dispatch(true, "prepare", [{ registerId: 1 }]);
    if (!start.ok) throw Error(start.error.code);
    expect(start.data.state).toBe("preparing");
    const { registerId, operationId } = start.data;
    const ref = { registerId, operationId };
    return {
      ref,
      status: () => prep.dispatch(true, "status", [ref]),
      cancel: () => prep.dispatch(true, "cancel", [ref]),
    };
  }
  return { prep, read, render, begin, print, generatePdf };
}
afterEach(() => vi.useRealTimers());

describe("restricted print preparation", () => {
  it("rejects unauthorized, extra and renderer-supplied preparation and lifecycle inputs", async () => {
    const { prep, read } = setup();
    for (const [trusted, args] of [
      [false, [{ registerId: 1 }]],
      [true, [{ registerId: 0 }]],
      [true, [{ registerId: "1" }]],
      [true, [{ registerId: 1, eligible: true }]],
      [true, [{ registerId: 1, path: "sample.pdf" }]],
      [true, [{ registerId: 1 }, {}]],
    ] as const) {
      expect(await prep.dispatch(trusted, "prepare", [...args])).toMatchObject({
        ok: false,
      });
    }
    expect(
      await prep.dispatch(true, "cancel", [
        { registerId: 1, operationId: "invalid" },
      ]),
    ).toMatchObject({ ok: false });
    expect(read).not.toHaveBeenCalled();
  });

  it.each(["empty", "rowless", "mismatched"] as const)(
    "blocks %s snapshots before rendering",
    async (reason) => {
      const { begin, read, render } = setup();
      const data = snapshot();
      if (reason === "empty") data.entries = [];
      if (reason === "rowless")
        data.entries.push({ ...data.entries[0]!, id: 5, rows: [] });
      if (reason === "mismatched") data.entries[0]!.rows[0]!.registerId = 4;
      read.mockReturnValue(data);
      const job = await begin();
      expect(await job.status()).toMatchObject({
        data: {
          state: "failed",
          reason: reason === "mismatched" ? "unavailable" : reason,
        },
      });
      expect(render).not.toHaveBeenCalled();
    },
  );

  it("rechecks fingerprints before reporting ready and invalidates changed snapshots", async () => {
    const { begin, read, render, prep } = setup();
    const job = await begin();
    await tick();
    expect(await job.status()).toMatchObject({ data: { state: "ready" } });
    expect(render.mock.calls[0]?.[0].snapshot).toEqual(snapshot());
    expect(
      await prep.dispatch(true, "status", [{ ...job.ref, registerId: 2 }]),
    ).toMatchObject({ ok: false });
    const changed = snapshot();
    changed.entries[0]!.rows[0]!.id = 4;
    read.mockReturnValue(changed);
    expect(await job.status()).toMatchObject({
      data: { state: "disposed", reason: "stale" },
    });
    expect(render.mock.calls[0]?.[1].aborted).toBe(true);
  });

  it.each(["overflow", "fingerprint", "count", "identity", "pending"] as const)(
    "rejects %s validation",
    async (kind) => {
      const { begin, render } = setup();
      render.mockImplementation(async (input) => {
        const report = valid(input);
        if (kind === "overflow") report.status = "overflow";
        if (kind === "fingerprint") report.fingerprint = "0".repeat(64);
        if (kind === "count") report.pages = 2;
        if (kind === "identity") report.operationId = crypto.randomUUID();
        if (kind === "pending")
          return {
            ...report,
            status: "pending",
          } as unknown as PrintRenderReport;
        return report;
      });
      const job = await begin();
      await tick();
      expect(await job.status()).toMatchObject({
        data: {
          state: "failed",
          reason: kind === "overflow" ? "layout" : "renderer",
        },
      });
      expect(render.mock.calls[0]?.[1].aborted).toBe(true);
    },
  );

  it("rejects duplicate preparation and ignores late validation after cancellation", async () => {
    const { prep, begin, render } = setup();
    let resolve: ((value: PrintRenderReport) => void) | undefined;
    render.mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const job = await begin();
    expect(await job.status()).toMatchObject({ data: { state: "validating" } });
    expect(
      await prep.dispatch(true, "prepare", [{ registerId: 1 }]),
    ).toMatchObject({ error: { code: "PRINT_BUSY" } });
    expect(await job.cancel()).toMatchObject({ data: { state: "cancelled" } });
    resolve?.(valid(render.mock.calls[0]![0]));
    await tick();
    expect(await job.status()).toMatchObject({ data: { state: "cancelled" } });
    expect(render.mock.calls[0]?.[1].aborted).toBe(true);
  });

  it("cancels while a snapshot is still being read", async () => {
    const render = vi.fn();
    let complete: ((data: PrintSnapshot) => void) | undefined;
    const prep = createPrintPreparation({
      read: () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
      render,
    });
    const job = await prep.dispatch(true, "prepare", [{ registerId: 1 }]);
    if (!job.ok) throw Error("prepare failed");
    const { registerId, operationId } = job.data;
    await prep.dispatch(true, "cancel", [{ registerId, operationId }]);
    complete?.(snapshot());
    await tick();
    expect(render).not.toHaveBeenCalled();
    expect(
      await prep.dispatch(true, "status", [{ registerId, operationId }]),
    ).toMatchObject({ data: { state: "cancelled" } });
  });

  it("times out validation and expires a prepared renderer", async () => {
    vi.useFakeTimers();
    const blocked = setup();
    blocked.render.mockImplementation(() => new Promise(() => {}));
    const job = await blocked.begin();
    await vi.advanceTimersByTimeAsync(51);
    expect(await job.status()).toMatchObject({
      data: { state: "failed", reason: "timeout" },
    });
    expect(blocked.render.mock.calls[0]?.[1].aborted).toBe(true);
    const ready = setup();
    const next = await ready.begin();
    await tick();
    await vi.advanceTimersByTimeAsync(101);
    expect(await next.status()).toMatchObject({
      data: { state: "disposed", reason: "expired" },
    });
    expect(ready.render.mock.calls[0]?.[1].aborted).toBe(true);
  });

  it("times out a pending snapshot read without starting a renderer", async () => {
    vi.useFakeTimers();
    const render = vi.fn();
    let complete: ((data: PrintSnapshot) => void) | undefined;
    const prep = createPrintPreparation({
      read: () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
      render,
      timeoutMs: 20,
    });
    const job = await prep.dispatch(true, "prepare", [{ registerId: 1 }]);
    if (!job.ok) throw Error("prepare failed");
    const { registerId, operationId } = job.data;
    await vi.advanceTimersByTimeAsync(21);
    complete?.(snapshot());
    await tick();
    expect(render).not.toHaveBeenCalled();
    expect(
      await prep.dispatch(true, "status", [{ registerId, operationId }]),
    ).toMatchObject({ data: { state: "failed", reason: "timeout" } });
  });

  it("rejects a snapshot changed during validation before it becomes ready", async () => {
    const { begin, read, render } = setup();
    const changed = snapshot();
    changed.entries[0]!.rows[0]!.id = 20;
    read.mockReturnValueOnce(snapshot()).mockReturnValue(changed);
    const job = await begin();
    await tick();
    expect(await job.status()).toMatchObject({
      data: { state: "failed", reason: "stale" },
    });
    expect(render.mock.calls[0]?.[1].aborted).toBe(true);
  });

  it("disposes on application shutdown and on renderer failure after readiness", async () => {
    const { prep, begin, render } = setup();
    const job = await begin();
    await tick();
    render.mock.calls[0]?.[2]();
    expect(await job.status()).toMatchObject({
      data: { state: "failed", reason: "renderer" },
    });
    const next = await begin();
    await tick();
    prep.dispose();
    expect(render.mock.calls[1]?.[1].aborted).toBe(true);
    expect(await next.status()).toMatchObject({ ok: false });
  });

  it("allows only the print origin and bundled index and asset paths", () => {
    expect(printAssetUrl("otta://print/index.html")).toBe(
      "otta://app/index.html",
    );
    expect(printAssetUrl("otta://print/assets/index-123.css")).toBe(
      "otta://app/assets/index-123.css",
    );
    for (const url of [
      "otta://app/index.html",
      "otta://print/index.html?x",
      "otta://print/assets/../index.html",
      "otta://print/private.pdf",
      "file:///example",
      "https://example.com",
    ])
      expect(printAssetUrl(url)).toBeUndefined();
  });
});

describe("native printing gate", () => {
  it("uses approved settings and maps only identifiable native outcomes", () => {
    expect(nativePrintOptions).toEqual({
      silent: false,
      pageSize: "A4",
      landscape: true,
      scaleFactor: 100,
      margins: { marginType: "none" },
      printBackground: true,
    });
    expect(nativePrintOutcome(true, "")).toBe("submitted");
    expect(nativePrintOutcome(false, "Print job canceled")).toBe("cancelled");
    expect(nativePrintOutcome(false, "Invalid printer settings")).toBe(
      "failed",
    );
    expect(
      nativePrintOutcome(false, "No printers available on the network"),
    ).toBe("failed");
    expect(nativePrintOutcome(false, "Print job failed")).toBe("unknown");
  });

  it("aborts controlled initialization without an explicitly injected adapter", () => {
    expect(() => initializePrintAdapter()).toThrow("was not injected");
  });

  it("rejects adapter initialization failure and invalid factory results", () => {
    expect(() =>
      initializePrintAdapter(() => {
        throw Error("setup failed");
      }),
    ).toThrow("setup failed");
    expect(() => initializePrintAdapter(() => undefined as never)).toThrow(
      "initialization failed",
    );
  });

  it("rejects failed replacement or an unexpected adapter invocation path", async () => {
    const controlled = vi.fn(async () => "submitted" as const);
    const adapter = initializePrintAdapter(() => controlled);
    const native = vi.fn();
    const contents = { print: native } as never;
    expect(() =>
      dispatchPrint({ handoff: controlled } as PrintAdapter, contents),
    ).toThrow("Unexpected");
    vi.stubEnv("NODE_ENV", "production");
    const attemptedFallback = initializePrintAdapter();
    vi.unstubAllEnvs();
    expect(() => dispatchPrint(attemptedFallback, contents)).toThrow(
      "Unexpected",
    );
    expect(() => attemptedFallback.handoff(contents)).toThrow("disabled");
    expect(await dispatchPrint(adapter, contents)).toBe("submitted");
    expect(native).not.toHaveBeenCalled();
  });

  it("binds authenticated submission to the displayed hash and consumes it once", async () => {
    const { begin, prep, print, render } = setup();
    const job = await begin();
    await tick();
    const reference = {
      ...job.ref,
      previewFingerprint: render.mock.calls[0]![0].fingerprint,
    };
    expect(await prep.dispatch(false, "submit", [reference])).toMatchObject({
      ok: false,
    });
    expect(
      await prep.dispatch(true, "submit", [{ ...reference, silent: true }]),
    ).toMatchObject({ ok: false });
    expect(
      await prep.dispatch(true, "submit", [{ ...reference, registerId: 2 }]),
    ).toMatchObject({ ok: false });
    const one = prep.dispatch(true, "submit", [reference]);
    const two = prep.dispatch(true, "submit", [reference]);
    expect(await one).toMatchObject({ data: { state: "submitted" } });
    expect(await two).toMatchObject({ ok: false });
    expect(await prep.dispatch(true, "submit", [reference])).toMatchObject({
      ok: false,
    });
    expect(print).toHaveBeenCalledTimes(1);
    expect(render.mock.calls[0]![1].aborted).toBe(true);
  });

  it.each(["wrong-preview", "stale", "expired", "cancelled"] as const)(
    "never invokes printing for a %s operation",
    async (kind) => {
      vi.useFakeTimers();
      const { begin, prep, print, read, render } = setup();
      const job = await begin();
      await tick();
      const previewFingerprint =
        kind === "wrong-preview"
          ? "0".repeat(64)
          : render.mock.calls[0]![0].fingerprint;
      if (kind === "stale") {
        const changed = snapshot();
        changed.entries[0]!.rows[0]!.id = 9;
        read.mockReturnValue(changed);
      }
      if (kind === "expired") await vi.advanceTimersByTimeAsync(101);
      if (kind === "cancelled") await job.cancel();
      expect(
        await prep.dispatch(true, "submit", [
          { ...job.ref, previewFingerprint },
        ]),
      ).toMatchObject({ ok: false });
      expect(print).not.toHaveBeenCalled();
    },
  );

  it("holds the context through a long dialog, rejects duplicate jobs and ignores callbacks after failure", async () => {
    vi.useFakeTimers();
    const { begin, prep, print, render } = setup();
    let complete: ((result: PrintOutcome) => void) | undefined;
    print.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    const job = await begin();
    await tick();
    const result = prep.dispatch(true, "submit", [
      { ...job.ref, previewFingerprint: render.mock.calls[0]![0].fingerprint },
    ]);
    await tick();
    expect(await job.status()).toMatchObject({ data: { state: "printing" } });
    expect(await job.cancel()).toMatchObject({ data: { state: "printing" } });
    prep.invalidate();
    await vi.advanceTimersByTimeAsync(500);
    expect(render.mock.calls[0]![1].aborted).toBe(false);
    expect(
      await prep.dispatch(true, "prepare", [{ registerId: 1 }]),
    ).toMatchObject({ error: { code: "PRINT_BUSY" } });
    render.mock.calls[0]![2]();
    expect(await result).toMatchObject({ data: { state: "unknown" } });
    complete?.("submitted");
    expect(await job.status()).toMatchObject({ data: { state: "unknown" } });
    expect(render.mock.calls[0]![1].aborted).toBe(true);
  });
});

describe("offline PDF generation", () => {
  it("uses only fixed A4 and CSS print options", async () => {
    const bytes = samplePdf();
    const printToPDF = vi.fn(async () => bytes);
    expect(await generateOfflinePdf({ printToPDF })).toBe(bytes);
    expect(printToPDF).toHaveBeenCalledExactlyOnceWith({
      landscape: true,
      pageSize: "A4",
      preferCSSPageSize: true,
      scale: 1,
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
      displayHeaderFooter: false,
      printBackground: true,
    });
  });

  it.each([
    [samplePdf(), 1, true],
    [samplePdf(), 2, false],
    [samplePdf(612), 1, false],
    [samplePdf(841.89, 841.89), 2, true],
    [samplePdf(841.89, 612), 2, false],
    [Buffer.from("%PDF-1.4"), 1, false],
    [
      Buffer.from(samplePdf().toString().replace("startxref\n", "offset\n")),
      1,
      false,
    ],
  ] as const)(
    "checks the PDF envelope, expected page count and dimensions",
    (bytes, pages, accepted) => {
      expect(matchesGeneratedPdf(bytes, pages)).toBe(accepted);
    },
  );

  it.each(["submit", "generatePdf"] as const)(
    "lets the first %s claim win when Print and Save PDF arrive in the same turn",
    async (first) => {
      const { begin, prep, render, print, generatePdf } = setup();
      const job = await begin();
      await tick();
      const value = {
        ...job.ref,
        previewFingerprint: render.mock.calls[0]![0].fingerprint,
      };
      const second = first === "submit" ? "generatePdf" : "submit";
      const [winner, rejected] = await Promise.all([
        prep.dispatch(true, first, [value]),
        prep.dispatch(true, second, [value]),
      ]);
      expect(winner).toMatchObject({
        ok: true,
        data: {
          state: first === "submit" ? "submitted" : "generated",
        },
      });
      expect(rejected).toMatchObject({ ok: false });
      expect(print).toHaveBeenCalledTimes(Number(first === "submit"));
      expect(generatePdf).toHaveBeenCalledTimes(
        Number(first === "generatePdf"),
      );
    },
  );

  it("validates strict authorized requests and returns only a single-use terminal state", async () => {
    const { begin, prep, render, generatePdf, print } = setup();
    const job = await begin();
    await tick();
    const ref = {
      ...job.ref,
      previewFingerprint: render.mock.calls[0]![0].fingerprint,
    };
    expect(await prep.dispatch(false, "generatePdf", [ref])).toMatchObject({
      ok: false,
    });
    expect(
      await prep.dispatch(true, "generatePdf", [
        { ...ref, path: "example.pdf" },
      ]),
    ).toMatchObject({ ok: false });
    expect(
      await prep.dispatch(true, "generatePdf", [{ ...ref, registerId: 2 }]),
    ).toMatchObject({ ok: false });
    expect(await prep.dispatch(true, "generatePdf", [ref])).toEqual({
      ok: true,
      data: { ...job.ref, state: "generated" },
    });
    expect(await prep.dispatch(true, "generatePdf", [ref])).toMatchObject({
      ok: false,
    });
    expect(await prep.dispatch(true, "submit", [ref])).toMatchObject({
      ok: false,
    });
    expect(print).not.toHaveBeenCalled();
    expect(generatePdf).toHaveBeenCalledTimes(1);
    expect(render.mock.calls[0]?.[1].aborted).toBe(true);
  });

  it.each([
    "mismatch",
    "stale",
    "expired",
    "empty",
    "rowless",
    "overflow",
  ] as const)(
    "blocks %s documents independently of the preview",
    async (kind) => {
      vi.useFakeTimers();
      const { begin, prep, read, render, generatePdf } = setup();
      if (kind === "empty")
        read.mockReturnValue({ ...snapshot(), entries: [] });
      if (kind === "rowless") {
        const data = snapshot();
        data.entries[0]!.rows = [];
        read.mockReturnValue(data);
      }
      if (kind === "overflow")
        render.mockImplementationOnce(async (input) => ({
          ...valid(input),
          status: "overflow",
        }));
      const job = await begin();
      await tick();
      if (kind === "stale") {
        const changed = snapshot();
        changed.entries[0]!.rows[0]!.id = 10;
        read.mockReturnValue(changed);
      }
      if (kind === "expired") await vi.advanceTimersByTimeAsync(101);
      const previewFingerprint =
        kind === "mismatch"
          ? "0".repeat(64)
          : (render.mock.calls[0]?.[0].fingerprint ?? "0".repeat(64));
      expect(
        await prep.dispatch(true, "generatePdf", [
          { ...job.ref, previewFingerprint },
        ]),
      ).toMatchObject({ ok: false });
      expect(generatePdf).not.toHaveBeenCalled();
    },
  );

  it.each(["cancel", "timeout", "stale", "renderer", "shutdown"] as const)(
    "deduplicates both output modes and discards late bytes after %s",
    async (kind) => {
      vi.useFakeTimers();
      const { begin, prep, render, read, generatePdf, print } = setup();
      let complete: ((bytes: Buffer) => void) | undefined;
      generatePdf.mockImplementation(
        () =>
          new Promise((resolve) => {
            complete = resolve;
          }),
      );
      const job = await begin();
      await tick();
      const ref = {
        ...job.ref,
        previewFingerprint: render.mock.calls[0]![0].fingerprint,
      };
      const pending = prep.dispatch(true, "generatePdf", [ref]);
      await tick();
      expect(await job.status()).toMatchObject({
        data: { state: "generating" },
      });
      expect(await prep.dispatch(true, "generatePdf", [ref])).toMatchObject({
        ok: false,
      });
      expect(await prep.dispatch(true, "submit", [ref])).toMatchObject({
        ok: false,
      });
      expect(
        await prep.dispatch(true, "prepare", [{ registerId: 1 }]),
      ).toMatchObject({ error: { code: "PRINT_BUSY" } });
      if (kind === "cancel") await job.cancel();
      if (kind === "timeout") await vi.advanceTimersByTimeAsync(76);
      if (kind === "renderer") render.mock.calls[0]![2]();
      if (kind === "shutdown") prep.dispose();
      if (kind === "stale") {
        const changed = snapshot();
        changed.entries[0]!.rows[0]!.id = 10;
        read.mockReturnValue(changed);
      }
      complete?.(samplePdf());
      const states = {
        cancel: "cancelled",
        timeout: "failed",
        stale: "disposed",
        renderer: "failed",
        shutdown: "disposed",
      };
      expect(await pending).toMatchObject({ data: { state: states[kind] } });
      expect(print).not.toHaveBeenCalled();
      expect(generatePdf).toHaveBeenCalledTimes(1);
      expect(render.mock.calls[0]![1].aborted).toBe(true);
    },
  );

  it.each(["invalid", "failure"] as const)(
    "reports %s output safely",
    async (kind) => {
      const { begin, prep, render, generatePdf } = setup();
      if (kind === "invalid")
        generatePdf.mockResolvedValueOnce(Buffer.from("not a PDF"));
      else generatePdf.mockRejectedValueOnce(Error("Synthetic private error"));
      const job = await begin();
      await tick();
      const ref = {
        ...job.ref,
        previewFingerprint: render.mock.calls[0]![0].fingerprint,
      };
      expect(await prep.dispatch(true, "generatePdf", [ref])).toEqual({
        ok: true,
        data: { ...job.ref, state: "failed", reason: "pdf" },
      });
      expect(render.mock.calls[0]![1].aborted).toBe(true);
    },
  );
});

it("authorizes publication from current data and returns only the verified relative location", async () => {
  const savedFile = {
    filename: "OT_2026-12-01_to_2026-12-14_R001.pdf",
    relativePath: "printed-documents/OT/OT_2026-12-01_to_2026-12-14_R001.pdf",
  };
  const save = vi.fn<
    NonNullable<Parameters<typeof createPrintPreparation>[0]["savePdf"]>
  >(async (record, bytes, authorize) => {
    expect(record.id).toBe(1);
    expect(bytes).toEqual(samplePdf());
    expect(await authorize()).toBe(true);
    return savedFile;
  });
  const { begin, prep, render } = setup(save);
  const job = await begin();
  await tick();
  const result = await prep.dispatch(true, "generatePdf", [
    { ...job.ref, previewFingerprint: render.mock.calls[0]![0].fingerprint },
  ]);
  expect(result).toEqual({
    ok: true,
    data: { ...job.ref, state: "saved", savedFile },
  });
  expect(save).toHaveBeenCalledOnce();
});

it("checks freshness again after staging and before authorizing any publication", async () => {
  const save =
    vi.fn<
      NonNullable<Parameters<typeof createPrintPreparation>[0]["savePdf"]>
    >();
  const { begin, prep, render, read } = setup(save);
  save.mockImplementation(async (_record, _bytes, authorize) => {
    const changed = snapshot();
    changed.entries[0]!.rows[0]!.id = 20;
    read.mockReturnValue(changed);
    expect(await authorize()).toBe(false);
    return undefined;
  });
  const job = await begin();
  await tick();
  expect(
    await prep.dispatch(true, "generatePdf", [
      { ...job.ref, previewFingerprint: render.mock.calls[0]![0].fingerprint },
    ]),
  ).toMatchObject({ data: { state: "disposed", reason: "stale" } });
});

it("preserves a published PDF and reports failed history indexing separately", async () => {
  const savedFile = {
    filename: "OT_2026-12-01_to_2026-12-14_R001.pdf",
    relativePath: "printed-documents/OT/OT_2026-12-01_to_2026-12-14_R001.pdf",
  };
  const save = vi.fn(async () => savedFile);
  const indexPdf = vi.fn(() => {
    throw Error("Synthetic database failure");
  });
  const { begin, prep, render } = setup(save, indexPdf);
  const job = await begin();
  await tick();
  expect(
    await prep.dispatch(true, "generatePdf", [
      { ...job.ref, previewFingerprint: render.mock.calls[0]![0].fingerprint },
    ]),
  ).toEqual({
    ok: true,
    data: { ...job.ref, state: "saved", savedFile, metadataWarning: true },
  });
  expect(save).toHaveBeenCalledOnce();
  expect(indexPdf).toHaveBeenCalledOnce();
});
