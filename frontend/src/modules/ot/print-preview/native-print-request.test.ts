import { expect, it, vi } from "vitest";
import type {
  PrintingBridge,
  PrintOperation,
  PrintSnapshot,
} from "../../../../../shared/types/ipc/printing.js";
import { submitPreviewPrint } from "./native-print-request.js";

const snapshot = { record: { id: 1 }, entries: [] } as unknown as PrintSnapshot;
const reference = { registerId: 1, operationId: "synthetic" };
const state = (state: PrintOperation["state"]) => ({
  ok: true as const,
  data: { ...reference, state },
});
function mocks() {
  return {
    prepare: vi.fn<PrintingBridge["prepare"]>(async () => state("preparing")),
    status: vi.fn<PrintingBridge["status"]>(async () => state("ready")),
    cancel: vi.fn<PrintingBridge["cancel"]>(async () => state("cancelled")),
    submit: vi.fn<PrintingBridge["submit"]>(async () => state("submitted")),
  };
}

it("submits the exact preview digest once and reports submission", async () => {
  const bridge = mocks();
  expect(
    await submitPreviewPrint(bridge, snapshot, new AbortController().signal),
  ).toBe("Print job submitted successfully.");
  expect(bridge.submit).toHaveBeenCalledExactlyOnceWith({
    ...reference,
    previewFingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
  });
  expect(bridge.cancel).not.toHaveBeenCalled();
});

it("discards readiness after the preview is replaced or left during preparation", async () => {
  const bridge = mocks(),
    job = new AbortController();
  bridge.status.mockImplementationOnce(async () => {
    job.abort();
    return state("ready");
  });
  await submitPreviewPrint(bridge, snapshot, job.signal);
  expect(bridge.cancel).toHaveBeenCalledExactlyOnceWith(reference);
  expect(bridge.submit).not.toHaveBeenCalled();
});

it("cancels a handle that arrives after the preview has already been left", async () => {
  const bridge = mocks(),
    job = new AbortController();
  bridge.prepare.mockImplementationOnce(async () => {
    job.abort();
    return state("preparing");
  });
  await submitPreviewPrint(bridge, snapshot, job.signal);
  expect(bridge.cancel).toHaveBeenCalledExactlyOnceWith(reference);
  expect(bridge.submit).not.toHaveBeenCalled();
});

it("reports a lost submission as unknown without retrying", async () => {
  const bridge = mocks();
  bridge.submit.mockRejectedValueOnce(Error("Interrupted"));
  expect(
    await submitPreviewPrint(bridge, snapshot, new AbortController().signal),
  ).toMatch(/outcome is unknown/);
  expect(bridge.submit).toHaveBeenCalledTimes(1);
  expect(bridge.cancel).not.toHaveBeenCalled();
});

it("reports the saved USB-relative location through the existing preview workflow", async () => {
  const savedFile = {
    filename: "OT_synthetic.pdf",
    relativePath: "printed-documents/OT/OT_synthetic.pdf",
  };
  const bridge = {
    ...mocks(),
    generatePdf: vi.fn<PrintingBridge["generatePdf"]>(async () => ({
      ok: true,
      data: { ...reference, state: "saved", savedFile },
    })),
  };
  expect(
    await submitPreviewPrint(
      bridge,
      snapshot,
      new AbortController().signal,
      "pdf",
    ),
  ).toBe("Saved PDF: printed-documents/OT/OT_synthetic.pdf");
  expect(bridge.generatePdf).toHaveBeenCalledOnce();
  expect(bridge.submit).not.toHaveBeenCalled();
});
