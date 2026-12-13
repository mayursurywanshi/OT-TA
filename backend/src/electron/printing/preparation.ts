import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type {
  PrintOperation,
  PrintOutcome,
  PrintReference,
  PrintRenderInput,
  PrintRenderReport,
  PrintSnapshot,
  SavedPdf,
} from "../../../../shared/types/ipc/printing.js";
import { PdfStorageError } from "./pdf-storage.js";
import { matchesGeneratedPdf } from "./offline-pdf.js";
import { failure, invalidRequest, numericId } from "../ipc/common/handler.js";

const identity = z.uuid();
const prepareInput = z.strictObject({ registerId: numericId });
const referenceInput = prepareInput.extend({ operationId: identity });
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const submissionInput = referenceInput.extend({ previewFingerprint: digest });
export const renderReport = z.strictObject({
  operationId: identity,
  fingerprint: digest,
  status: z.enum(["valid", "overflow"]),
  pages: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
});

const fingerprint = (snapshot: PrintSnapshot) =>
  createHash("sha256").update(JSON.stringify(snapshot)).digest("hex");

function eligibility(snapshot: PrintSnapshot, id: number) {
  const ids = new Set<number>();
  if (
    snapshot.record.id !== id ||
    snapshot.entries.some(
      (entry) =>
        entry.registerId !== id ||
        entry.rows.some((row) => {
          if (
            row.registerId !== id ||
            row.dutyEntryId !== entry.id ||
            ids.has(row.id)
          )
            return true;
          ids.add(row.id);
          return false;
        }),
    )
  )
    return "unavailable";
  if (
    snapshot.entries.some(
      (entry) =>
        !entry.rows.length ||
        (entry.type === "TRAIN_DUTY" &&
          entry.calculation?.status === "incomplete" &&
          !entry.timings.actualArrivalAt &&
          !entry.calculation.effectiveSignOffAt),
    )
  )
    return "rowless";
  if (!ids.size) return "empty";
}

export function createPrintPreparation({
  read,
  render,
  timeoutMs = 15_000,
  readyMs = 60_000,
  print,
  generatePdf,
  savePdf,
  indexPdf,
  pdfMs = 20_000,
}: {
  read: (id: number) => PrintSnapshot | Promise<PrintSnapshot>;
  render: (
    input: PrintRenderInput,
    signal: AbortSignal,
    onFailure: () => void,
  ) => Promise<PrintRenderReport>;
  generatePdf?: (
    reference: PrintReference,
    fingerprint: string,
  ) => Promise<Buffer>;
  savePdf?: (
    record: PrintSnapshot["record"],
    bytes: Buffer,
    authorize: () => Promise<boolean>,
    signal: AbortSignal,
  ) => Promise<SavedPdf | undefined>;
  indexPdf?: (
    record: PrintSnapshot["record"],
    file: SavedPdf,
    certificate: {
      pages: number;
      bytes: number;
      sha256: string;
      fingerprint: string;
    },
  ) => void;
  pdfMs?: number;
  timeoutMs?: number;
  readyMs?: number;
  print?: (
    reference: PrintReference,
    fingerprint: string,
  ) => Promise<PrintOutcome>;
}) {
  type Active = {
    operation: PrintOperation;
    controller: AbortController;
    timer: ReturnType<typeof setTimeout>;
    fingerprint?: string;
    pages?: number;
    record?: PrintSnapshot["record"];
  };
  let active: Active | undefined;
  let terminal: PrintOperation | undefined;
  let disposed = false;
  const success = (operation: PrintOperation) => ({
    ok: true as const,
    data: { ...operation },
  });

  function finish(
    job: Active,
    state: PrintOutcome | "disposed" | "generated" | "saved",
    reason?: PrintOperation["reason"],
    savedFile?: SavedPdf,
    metadataWarning = false,
  ) {
    if (active !== job) return;
    active = undefined;
    job.operation = {
      ...job.operation,
      state,
      ...(reason ? { reason } : {}),
      ...(savedFile ? { savedFile } : {}),
      ...(metadataWarning ? { metadataWarning } : {}),
    };
    terminal = job.operation;
    clearTimeout(job.timer);
    job.controller.abort();
  }

  async function fresh(job: Active) {
    try {
      const latest = await read(job.operation.registerId);
      return active === job && fingerprint(latest) === job.fingerprint;
    } catch {
      return false;
    }
  }

  async function prepare(job: Active) {
    const { registerId, operationId } = job.operation;
    let snapshot: PrintSnapshot;
    try {
      snapshot = await read(registerId);
    } catch {
      finish(job, "failed", "unavailable");
      return;
    }
    if (active !== job) return;
    const reason = eligibility(snapshot, registerId);
    if (reason) return finish(job, "failed", reason);
    job.fingerprint = fingerprint(snapshot);
    job.operation.state = "validating";
    try {
      const result = renderReport.safeParse(
        await render(
          {
            operationId,
            fingerprint: job.fingerprint,
            snapshot,
          },
          job.controller.signal,
          () =>
            finish(
              job,
              job.operation.state === "printing" ? "unknown" : "failed",
              "renderer",
            ),
        ),
      );
      if (active !== job) return;
      const rows = snapshot.entries.reduce(
        (total, entry) => total + entry.rows.length,
        0,
      );
      const pages = 1 + Math.ceil(Math.max(0, rows - 13) / 12);
      if (
        !result.success ||
        result.data.operationId !== operationId ||
        result.data.fingerprint !== job.fingerprint ||
        result.data.pages !== pages
      )
        return finish(job, "failed", "renderer");
      if (result.data.status === "overflow")
        return finish(job, "failed", "layout");
      if (!(await fresh(job))) return finish(job, "failed", "stale");
      if (active !== job) return;
      clearTimeout(job.timer);
      job.pages = pages;
      job.record = snapshot.record;
      job.operation.state = "ready";
      job.timer = setTimeout(() => finish(job, "disposed", "expired"), readyMs);
    } catch {
      finish(job, "failed", "renderer");
    }
  }

  async function claim(job: Active, input: z.infer<typeof submissionInput>) {
    if (job.operation.state !== "ready") return invalidRequest();
    if (input.previewFingerprint !== job.fingerprint || !(await fresh(job))) {
      if (job.operation.state === "ready") finish(job, "disposed", "stale");
      return failure(
        "PRINT_STALE",
        "The saved register changed. Refresh the preview before printing.",
      );
    }
    if (active !== job || job.operation.state !== "ready")
      return invalidRequest();
  }

  async function submit(job: Active, input: z.infer<typeof submissionInput>) {
    if (!print) return invalidRequest();
    const rejected = await claim(job, input);
    if (rejected) return rejected;
    if (active !== job || job.operation.state !== "ready")
      return invalidRequest();
    // Claim the operation before calling the native adapter. A second request cannot submit it.
    job.operation.state = "printing";
    clearTimeout(job.timer);
    const signal = job.controller.signal;
    let released: () => void = () => {};
    const interrupted = new Promise<PrintOutcome>((resolve) => {
      released = () => resolve("unknown");
      signal.addEventListener("abort", released, { once: true });
    });
    try {
      const result = await Promise.race([
        print(input, input.previewFingerprint),
        interrupted,
      ]);
      finish(job, result);
    } catch {
      finish(job, "unknown");
    } finally {
      signal.removeEventListener("abort", released);
    }
    return success(job.operation);
  }

  async function generate(job: Active, input: z.infer<typeof submissionInput>) {
    if (!generatePdf) return invalidRequest();
    const rejected = await claim(job, input);
    if (rejected) return rejected;
    if (active !== job || job.operation.state !== "ready")
      return invalidRequest();
    job.operation.state = "generating";
    clearTimeout(job.timer);
    job.timer = setTimeout(() => finish(job, "failed", "timeout"), pdfMs);
    const signal = job.controller.signal;
    let interrupt: () => void = () => {};
    const interrupted = new Promise<undefined>((resolve) => {
      interrupt = () => resolve(undefined);
      signal.addEventListener("abort", interrupt, { once: true });
    });
    const generateAndVerify = async () => {
      const bytes = await generatePdf(input, input.previewFingerprint);
      if (active !== job) return;
      if (!matchesGeneratedPdf(bytes, job.pages!))
        return finish(job, "failed", "pdf");
      if (!(await fresh(job))) return finish(job, "disposed", "stale");
      if (active !== job) return;
      if (!savePdf) return finish(job, "generated");
      try {
        const savedFile = await savePdf(
          job.record!,
          bytes,
          () => fresh(job),
          signal,
        );
        if (!savedFile) return finish(job, "disposed", "stale");
        let metadataWarning = false;
        try {
          indexPdf?.(job.record!, savedFile, {
            pages: job.pages!,
            bytes: bytes.length,
            sha256: createHash("sha256").update(bytes).digest("hex"),
            fingerprint: job.fingerprint!,
          });
        } catch {
          // The verified PDF is already published. Preserve it for explicit review.
          metadataWarning = true;
        }
        finish(job, "saved", undefined, savedFile, metadataWarning);
      } catch (error) {
        if (
          error instanceof PdfStorageError &&
          error.reason === "publication-unknown"
        )
          finish(job, "unknown", "publication-unknown");
        else finish(job, "failed", "storage");
      }
    };
    try {
      await Promise.race([generateAndVerify(), interrupted]);
    } catch {
      finish(job, "failed", "pdf");
    } finally {
      signal.removeEventListener("abort", interrupt);
    }
    return success(job.operation);
  }

  async function dispatch(
    trusted: boolean,
    action: "prepare" | "status" | "cancel" | "submit" | "generatePdf",
    args: unknown[],
  ) {
    if (!trusted || args.length !== 1 || disposed) return invalidRequest();
    if (action === "prepare") {
      const input = prepareInput.safeParse(args[0]);
      if (!input.success) return invalidRequest();
      if (active)
        return failure("PRINT_BUSY", "A document is already being prepared.");
      const job: Active = {
        operation: {
          ...input.data,
          operationId: randomUUID(),
          state: "preparing",
        },
        controller: new AbortController(),
        timer: setTimeout(() => finish(job, "failed", "timeout"), timeoutMs),
      };
      terminal = undefined;
      active = job;
      const result = success(job.operation);
      void prepare(job).catch(() => finish(job, "failed", "renderer"));
      return result;
    }
    if (action === "submit" || action === "generatePdf") {
      const input = submissionInput.safeParse(args[0]);
      if (
        !input.success ||
        !active ||
        active.operation.operationId !== input.data.operationId ||
        active.operation.registerId !== input.data.registerId
      )
        return invalidRequest();
      return action === "submit"
        ? submit(active, input.data)
        : generate(active, input.data);
    }
    const input = referenceInput.safeParse(args[0]);
    if (!input.success) return invalidRequest();
    const matches = (value: PrintReference | undefined) =>
      value?.operationId === input.data.operationId &&
      value.registerId === input.data.registerId;
    const job = active;
    if (job && matches(job.operation)) {
      if (action === "cancel" && job.operation.state !== "printing")
        finish(job, "cancelled");
      else if (job.operation.state === "ready" && !(await fresh(job)))
        finish(job, "disposed", "stale");
      if (active === job) return success(job.operation);
    }
    return terminal && matches(terminal) ? success(terminal) : invalidRequest();
  }

  return {
    dispatch,
    invalidate() {
      if (active && active.operation.state !== "printing")
        finish(active, "disposed", "stale");
    },
    dispose() {
      disposed = true;
      if (active)
        finish(
          active,
          active.operation.state === "printing" ? "unknown" : "disposed",
        );
      terminal = undefined;
    },
  };
}
