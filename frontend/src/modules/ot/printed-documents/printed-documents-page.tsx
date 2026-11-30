import { Button, Paper, Stack, SvgIcon, Typography } from "@mui/material";
import {
  ConnectionFeedback,
  type ConnectionFeedbackProps,
} from "../../../components/common/connection-feedback.js";
import { PageHeading } from "../../../components/common/page-heading.js";
import { printedDocumentsIcon } from "../dashboard/ot-dashboard-page.js";
import { DocumentFilters } from "./document-filters.js";

export function PrintedDocumentsPage({
  connection,
  openPreview,
}: {
  connection: ConnectionFeedbackProps;
  openPreview: () => void;
}) {
  return (
    <Stack spacing={2}>
      <PageHeading
        title="Printed Documents"
        description="Access and manage previously generated OT register documents."
      />
      <DocumentFilters />
      <Paper
        component="section"
        variant="outlined"
        aria-labelledby="saved-documents-title"
        sx={{ p: 2 }}
      >
        <Typography id="saved-documents-title" component="h2" variant="h3">
          Saved Documents
        </Typography>
        <Stack
          spacing={1.5}
          sx={{ py: 3, alignItems: "center", textAlign: "center" }}
        >
          <SvgIcon color="primary" fontSize="large">
            <path
              d={printedDocumentsIcon}
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </SvgIcon>
          <Typography component="h3" variant="h4">
            No printed documents yet
          </Typography>
          <Typography color="text.secondary">
            Your generated OT register documents will appear here once printing
            and PDF generation are enabled.
          </Typography>
          <Button variant="contained" onClick={openPreview}>
            Go to Print Preview
          </Button>
        </Stack>
        <Typography color="text.secondary">
          PDF generation, document storage and reprinting will be available
          during Day 6.
        </Typography>
      </Paper>
      <ConnectionFeedback {...connection} />
    </Stack>
  );
}
