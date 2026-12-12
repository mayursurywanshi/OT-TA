import { Box, Button, Paper, Stack, SvgIcon, Typography } from "@mui/material";
import { ConnectionFeedback } from "../../components/common/connection-feedback.js";
import type { ConnectionFeedbackProps } from "../../components/common/connection-feedback.js";
import { PageHeading } from "../../components/common/page-heading.js";
import { ModuleCard } from "../../components/common/module-card.js";

export function HomePage({
  connection,
  openOt,
  openDiagnostics,
}: {
  connection: ConnectionFeedbackProps;
  openOt: () => void;
  openDiagnostics: () => void;
}) {
  return (
    <Stack spacing={3}>
      <PageHeading
        title="Welcome Rangnath Maruthi"
        description="Select a module to continue."
      />
      <Box
        component="section"
        aria-label="Module selection"
        sx={{
          display: "grid",
          gap: 2,
          gridTemplateColumns:
            "repeat(auto-fit, minmax(min(100%, 21rem), 1fr))",
        }}
      >
        <ModuleCard
          initials="OT"
          title="Overtime Allowance"
          description="Create and manage overtime duty registers."
          icon={
            <SvgIcon>
              <circle
                cx="12"
                cy="12"
                r="9"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              />
              <path
                d="M12 6v6l4 2"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </SvgIcon>
          }
          action={{ label: "Open OT", open: openOt }}
        />
        <ModuleCard
          initials="TA"
          title="Travelling Allowance"
          description="Manage travelling allowance records."
          icon={
            <SvgIcon>
              <path
                d="M7 21l2-3m6 0 2 3M5 8V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v9a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zm0 2h14M9 14h.01M15 14h.01"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </SvgIcon>
          }
        />
      </Box>
      <Paper
        component="section"
        aria-labelledby="application-status"
        variant="outlined"
        sx={{ p: { xs: 2, sm: 2.5 } }}
      >
        <Stack spacing={1.5} sx={{ alignItems: "stretch" }}>
          <Typography id="application-status" component="h2" variant="h3">
            Application status
          </Typography>
          <ConnectionFeedback {...connection} />
          <Button
            variant="text"
            onClick={openDiagnostics}
            sx={{ alignSelf: "flex-start" }}
          >
            Health verification
          </Button>
        </Stack>
      </Paper>
    </Stack>
  );
}
