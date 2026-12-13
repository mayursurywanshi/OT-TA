import {
  withProvisionalJourneys,
  provisionalNotice,
} from "../duty-entry/web-provisional-journey.js";
import {
  Box,
  Button,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useCallback, useEffect, useRef, useState } from "react";
import { ConnectionFeedback } from "../../../components/common/connection-feedback.js";
import type { ConnectionFeedbackProps } from "../../../components/common/connection-feedback.js";
import {
  ErrorState,
  LoadingState,
} from "../../../components/common/feedback.js";
import { PageHeading } from "../../../components/common/page-heading.js";
import { PreviewRegisterSelector } from "./preview-register-selector.js";
import {
  fitPaperWidth,
  RegisterPaperPreview,
  stepZoom,
} from "./register-paper-preview.js";
import type { PrintLayoutStatus } from "./print-register-page.js";
import {
  boundedPage,
  loadPreview,
  matchingPreview,
  previewEligibility,
  type PreviewRequest,
  type PreviewResult,
} from "./print-preview-state.js";

import {
  downloadWebPdf,
  isWebPrintOrigin,
  loadWebPrintSnapshot,
  webPrintUrl,
} from "./web-print-output.js";
import { submitPreviewPrint } from "./native-print-request.js";

export function PrintPreviewPage({
  initialId,
  connection,
  create,
  savedRegisters,
}: {
  initialId: number | null;
  connection: ConnectionFeedbackProps;
  create: () => void;
  savedRegisters: () => void;
}) {
  const [request, setRequest] = useState<PreviewRequest | undefined>(() =>
    initialId === null ? undefined : { id: initialId },
  );
  const [response, setResponse] = useState<{
    request: PreviewRequest;
    result: PreviewResult;
    fingerprint?: string;
  }>();
  const [scale, setScale] = useState<number | "fit">("fit");
  const [fit, setFit] = useState(100);
  const viewport = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(1);
  const [printing, setPrinting] = useState(false);
  const [printResult, setPrintResult] = useState<string>();
  const printJob = useRef<AbortController>(null);
  const bridge = globalThis.window?.otTa?.printing;
  const webOutput = !bridge && isWebPrintOrigin();
  const [validation, setValidation] = useState<{
    request: PreviewRequest;
    status: PrintLayoutStatus;
    pages: number;
  }>();
  const result = matchingPreview(request, response);
  const busy = Boolean(request && !result);
  const zoom = scale === "fit" ? fit : scale;
  const layout = validation?.request === request ? validation : undefined;
  const total = layout?.pages ?? 0;
  const shownPage = boundedPage(page, total);
  const previewRows =
    result && "record" in result
      ? withProvisionalJourneys(result.entries, result.record.period)
      : undefined;
  const eligibility = previewRows?.provisional
    ? { eligible: false, reasons: [provisionalNotice] }
    : previewEligibility(request, result, layout?.status ?? "pending");

  useEffect(() => {
    if (!request) return;
    let current = true;
    const pending = webOutput
      ? loadWebPrintSnapshot(request.id).then(
          ({ snapshot, fingerprint }) => ({ result: snapshot, fingerprint }),
          () => ({
            result: { error: "The selected register could not be loaded." },
          }),
        )
      : loadPreview(request.id).then((result) => ({ result }));
    void pending.then((data) => {
      if (current) setResponse({ request, ...data });
    });
    return () => {
      current = false;
    };
  }, [request, webOutput]);

  useEffect(() => {
    const region = viewport.current;
    if (!region) return;
    const observer = new ResizeObserver(() =>
      setFit(fitPaperWidth(region.clientWidth - 32)),
    );
    observer.observe(region);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const region = viewport.current;
    const sheet = region?.querySelector(`[data-print-page="${shownPage}"]`);
    if (region && sheet)
      region.scrollTop +=
        sheet.getBoundingClientRect().top -
        region.getBoundingClientRect().top -
        16;
  }, [request, shownPage, total, zoom]);

  const updateValidation = useCallback(
    (status: PrintLayoutStatus, pages: number) => {
      if (!request) return;
      setValidation((previous) =>
        previous?.request === request &&
        previous.status === status &&
        previous.pages === pages
          ? previous
          : { request, status, pages },
      );
      setPage((value) => boundedPage(value, pages));
    },
    [request],
  );

  function goToPage(value: number) {
    const next = boundedPage(value, total);
    setPage(next);
  }

  useEffect(
    () => () => {
      const job = printJob.current;
      printJob.current = null;
      job?.abort();
    },
    [],
  );

  async function output(kind: "print" | "pdf") {
    if (
      (!bridge && !webOutput) ||
      printJob.current ||
      !eligibility.eligible ||
      !result ||
      !("record" in result)
    )
      return;
    if (!bridge && kind === "print") {
      if (response?.fingerprint)
        window.open(
          webPrintUrl(result.record.id, response.fingerprint, true),
          "_blank",
          "noopener",
        );
      return;
    }
    const job = new AbortController();
    printJob.current = job;
    setPrintResult(undefined);
    setPrinting(true);
    try {
      const message = bridge
        ? await submitPreviewPrint(bridge, result, job.signal, kind)
        : await downloadWebPdf(result, job.signal);
      if (!job.signal.aborted) setPrintResult(message);
    } finally {
      if (printJob.current === job) {
        printJob.current = null;
        setPrinting(false);
      }
    }
  }

  function cancelPreparation() {
    printJob.current?.abort();
    setPrintResult(undefined);
  }

  function refresh() {
    cancelPreparation();
    if (request) setRequest({ id: request.id });
  }

  return (
    <Stack spacing={2} sx={{ minWidth: 0 }}>
      <PageHeading
        title="Print Preview"
        description="Review the saved overtime duty register on A4 landscape paper."
      />
      <PreviewRegisterSelector
        load={(id) => {
          cancelPreparation();
          if (id !== request?.id) setPage(1);
          setRequest({ id });
        }}
        create={create}
        savedRegisters={savedRegisters}
        loadingId={busy ? request?.id : undefined}
      />
      <Stack
        direction="row"
        spacing={1}
        useFlexGap
        sx={{ flexWrap: "wrap", alignItems: "center" }}
        aria-label="Preview controls"
        role="group"
      >
        <Button
          variant="outlined"
          disabled={!request || busy}
          onClick={refresh}
        >
          Refresh Preview
        </Button>
        <Button
          disabled={!total || zoom <= 50}
          onClick={() => setScale(stepZoom(zoom, -1))}
        >
          Zoom Out
        </Button>
        <Typography role="status" aria-label="Current preview zoom">
          {zoom}%
        </Typography>
        <Button
          disabled={!total || zoom >= 200}
          onClick={() => setScale(stepZoom(zoom, 1))}
        >
          Zoom In
        </Button>
        <Button
          disabled={!total || scale === "fit"}
          onClick={() => setScale("fit")}
        >
          Fit to Width
        </Button>
        <Button
          disabled={!total || scale === 100}
          onClick={() => setScale(100)}
        >
          Reset Zoom
        </Button>
        <Button
          variant="outlined"
          disabled={
            (!bridge && !webOutput) || !eligibility.eligible || printing
          }
          onClick={() => void output("print")}
        >
          Print
        </Button>
        <Button
          variant="outlined"
          disabled={
            (!bridge?.generatePdf && !webOutput) ||
            !eligibility.eligible ||
            printing
          }
          onClick={() => void output("pdf")}
        >
          Download PDF
        </Button>
      </Stack>
      {printing && (
        <Typography role="status">
          Preparing document or waiting for output…
        </Typography>
      )}
      {printResult && <Typography role="status">{printResult}</Typography>}
      {total > 0 && (
        <Stack
          direction="row"
          spacing={1}
          useFlexGap
          sx={{ alignItems: "center", flexWrap: "wrap" }}
          aria-label="Document pages"
          role="group"
        >
          <Button
            disabled={shownPage <= 1}
            onClick={() => goToPage(shownPage - 1)}
          >
            Previous Page
          </Button>
          <TextField
            select
            size="small"
            label="Go to page"
            sx={{ minWidth: 120 }}
            value={shownPage}
            onChange={(event) => goToPage(Number(event.target.value))}
          >
            {Array.from({ length: total }, (_, index) => (
              <MenuItem key={index + 1} value={index + 1}>
                {index + 1}
              </MenuItem>
            ))}
          </TextField>
          <Typography role="status">
            Page {shownPage} of {total}
          </Typography>
          <Button
            disabled={shownPage >= total}
            onClick={() => goToPage(shownPage + 1)}
          >
            Next Page
          </Button>
        </Stack>
      )}
      {result && "record" in result && (
        <Box role="status" data-output-eligible={eligibility.eligible}>
          {eligibility.eligible ? (
            bridge || webOutput ? (
              "Preview validated and ready for output."
            ) : (
              "Preview validated. Printing is available in the desktop app."
            )
          ) : (
            <>
              <Typography>Preview only</Typography>
              <ul>
                {eligibility.reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </>
          )}
        </Box>
      )}
      {!request && (
        <Typography>
          Select a saved register and choose Load Preview.
        </Typography>
      )}
      {busy && <LoadingState message="Loading register preview…" />}
      {result && "error" in result && (
        <ErrorState
          message={result.error}
          retry={{ label: "Retry Preview", run: refresh }}
        />
      )}
      <Box
        ref={viewport}
        role="region"
        aria-label="Scrollable A4 landscape preview"
        tabIndex={0}
        sx={{
          "@media print": previewRows?.provisional
            ? { display: "none !important" }
            : undefined,
          overflow: "auto",
          minWidth: 0,
          height: "min(68vh, 54rem)",
          p: 2,
          bgcolor: "action.selected",
          borderRadius: 1,
          display: result && "record" in result ? "block" : "none",
        }}
      >
        {result && "record" in result && (
          <RegisterPaperPreview
            key={request?.id}
            onValidation={updateValidation}
            record={result.record}
            entries={previewRows?.entries ?? result.entries}
            zoom={zoom}
          />
        )}
      </Box>
      <ConnectionFeedback {...connection} />
    </Stack>
  );
}
