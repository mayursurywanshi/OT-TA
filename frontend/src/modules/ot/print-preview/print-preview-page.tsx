import { Box, Button, Stack, Typography } from "@mui/material";
import { useEffect, useRef, useState } from "react";
import type { OtRegister } from "../../../../../shared/types/ot/register.js";
import { ConnectionFeedback } from "../../../components/common/connection-feedback.js";
import type { ConnectionFeedbackProps } from "../../../components/common/connection-feedback.js";
import {
  ErrorState,
  LoadingState,
} from "../../../components/common/feedback.js";
import { PageHeading } from "../../../components/common/page-heading.js";
import { dutyApi } from "../duty-entry/duty-api.js";
import {
  dutyBelongsToRegister,
  type Entry,
} from "../duty-entry/duty-form-data.js";
import { registerApi } from "../register/register-api.js";
import { PreviewRegisterSelector } from "./preview-register-selector.js";
import {
  fitPaper,
  RegisterPaperPreview,
  stepZoom,
} from "./register-paper-preview.js";

type PreviewResult =
  { record: OtRegister; entries: Entry[] } | { error: string };
type Request = { id: number };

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
  const [request, setRequest] = useState<Request | undefined>(() =>
    initialId === null ? undefined : { id: initialId },
  );
  const [response, setResponse] = useState<{
    request: Request;
    result: PreviewResult;
  }>();
  const [scale, setScale] = useState<number | "fit">("fit");
  const [fit, setFit] = useState(100);
  const viewport = useRef<HTMLDivElement>(null);
  const result = response?.request === request ? response?.result : undefined;
  const busy = Boolean(request && !result);
  const zoom = scale === "fit" ? fit : scale;

  useEffect(() => {
    if (!request) return;
    let current = true;
    void Promise.all([
      registerApi.get(request.id),
      dutyApi.list(request.id),
    ]).then(([header, duties]) => {
      if (!current) return;
      let result: PreviewResult;
      if (
        (!header.ok && header.error.code === "REGISTER_NOT_FOUND") ||
        (!duties.ok && duties.error.code === "REGISTER_NOT_FOUND")
      ) {
        result = {
          error:
            "The selected register no longer exists. Choose a saved register to continue.",
        };
      } else if (!header.ok || header.data.id !== request.id) {
        result = { error: "The selected register could not be loaded." };
      } else if (
        !duties.ok ||
        duties.data.items.some(
          (entry) => !dutyBelongsToRegister(entry, request.id),
        )
      ) {
        result = {
          error: "Duty entries for the selected register could not be loaded.",
        };
      } else {
        result = { record: header.data, entries: duties.data.items };
      }
      setResponse({ request, result });
    });
    return () => {
      current = false;
    };
  }, [request]);

  useEffect(() => {
    const region = viewport.current;
    if (!region) return;
    const observer = new ResizeObserver(() =>
      setFit(fitPaper(region.clientWidth - 32, region.clientHeight - 32)),
    );
    observer.observe(region);
    return () => observer.disconnect();
  }, []);

  function refresh() {
    if (request) setRequest({ id: request.id });
  }

  return (
    <Stack spacing={2} sx={{ minWidth: 0 }}>
      <PageHeading
        title="Print Preview"
        description="Review the saved overtime duty register on A4 landscape paper."
      />
      <PreviewRegisterSelector
        load={(id) => setRequest({ id })}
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
          disabled={zoom <= 50}
          onClick={() => setScale(stepZoom(zoom, -1))}
        >
          Zoom Out
        </Button>
        <Typography role="status" aria-label="Current preview zoom">
          {zoom}%
        </Typography>
        <Button
          disabled={zoom >= 200}
          onClick={() => setScale(stepZoom(zoom, 1))}
        >
          Zoom In
        </Button>
        <Button onClick={() => setScale("fit")}>Fit Page</Button>
        <Button onClick={() => setScale(100)}>Reset Zoom</Button>
        <Button variant="outlined" disabled>
          Print
        </Button>
        <Button variant="outlined" disabled>
          Save PDF
        </Button>
      </Stack>
      <Typography variant="body2" color="text.secondary">
        Printing and PDF generation will be available during Day 6. Automatic
        duty calculations and final page preparation are pending.
      </Typography>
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
      {result &&
        "record" in result &&
        result.entries.reduce((total, entry) => total + entry.rows.length, 0) >
          14 && (
          <Typography variant="body2">
            All saved rows are shown in the scrollable continuation. Final page
            breaks are pending.
          </Typography>
        )}
      <Box
        ref={viewport}
        role="region"
        aria-label="Scrollable A4 landscape preview"
        tabIndex={0}
        sx={{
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
            record={result.record}
            entries={result.entries}
            zoom={zoom}
          />
        )}
      </Box>
      <ConnectionFeedback {...connection} />
    </Stack>
  );
}
