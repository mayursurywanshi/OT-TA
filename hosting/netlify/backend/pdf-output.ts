import { z } from "zod";
import { RegisterError } from "../../../backend/src/modules/ot/common/ot.errors.js";
import { webPrintSnapshot } from "../../../backend/src/modules/ot/printing/web-print-snapshot.js";
import {
  PreviewChanged,
  storeGeneratedPdf,
  type PdfStore,
} from "./documents.js";
import { PrintLayoutRejected, type renderHostedPdf } from "./render-pdf.js";
import { withRegisterState, type DatabasePool } from "./register-state.js";

export type HostedRenderer = (
  snapshot: ReturnType<typeof webPrintSnapshot>,
  signal: AbortSignal,
) => ReturnType<typeof renderHostedPdf>;

const outputRequest = z.strictObject({
  fingerprint: z.string().regex(/^[0-9a-f]{64}$/),
});
let rendering = false;

export async function hostedPdfOutput(
  registerId: number,
  body: Buffer | undefined,
  pool: DatabasePool,
  getStore: () => PdfStore,
  render: HostedRenderer | undefined,
  cancellation: AbortSignal,
) {
  let data: unknown;
  try {
    data = JSON.parse(body?.toString("utf8") ?? "");
  } catch {
    return new Response(null, { status: 400 });
  }
  const parsed = outputRequest.safeParse(data);
  if (!parsed.success || !Number.isSafeInteger(registerId))
    return new Response(null, { status: 400 });
  if (!render) return new Response(null, { status: 503 });
  if (rendering) return new Response(null, { status: 409 });

  rendering = true;
  const signal = AbortSignal.any([cancellation, AbortSignal.timeout(30_000)]);
  try {
    const snapshot = await withRegisterState(pool, false, async (database) => ({
      value: webPrintSnapshot(database, registerId),
    }));
    if (snapshot.fingerprint !== parsed.data.fingerprint)
      return new Response(null, { status: 412 });
    const { pdf, pages } = await render(snapshot, signal);
    signal.throwIfAborted();
    const { filename } = await storeGeneratedPdf(
      pool,
      getStore(),
      registerId,
      snapshot.fingerprint,
      pdf,
      pages,
    );
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Cross-Origin-Resource-Policy": "same-origin",
      },
    });
  } catch (error) {
    const status =
      error instanceof PreviewChanged
        ? 412
        : error instanceof RegisterError && error.statusCode === 404
          ? 404
          : error instanceof PrintLayoutRejected
            ? 422
            : signal.aborted
              ? 504
              : 503;
    return new Response(null, { status });
  } finally {
    rendering = false;
  }
}
