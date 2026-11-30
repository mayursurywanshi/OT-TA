import { Box, Paper, Stack, SvgIcon, Typography } from "@mui/material";
import { ConnectionFeedback } from "../../../components/common/connection-feedback.js";
import type { ConnectionFeedbackProps } from "../../../components/common/connection-feedback.js";
import { ModuleCard } from "../../../components/common/module-card.js";
import { PageHeading } from "../../../components/common/page-heading.js";
import type { OtDestination } from "../../../navigation/screens.js";

export const printedDocumentsIcon =
  "M6 8V3h12v5 M6 17H3V8h18v9h-3 M6 14h12v7H6z M6 11h1";

const destinations = {
  "ot.register.new": {
    title: "New OT Register",
    description: "Create a new fourteen-day overtime duty register.",
    action: "Create Register",
    icon: "M6 3h8l4 4v14H6z M14 3v5h4 M9 14h6m-3-3v6",
    availability: "Register creation will be available in Step 3.5.",
  },
  "ot.register.duty": {
    title: "OT Duty Register",
    description: "Enter and manage daily train and duty details.",
    action: "Open Register",
    icon: "M3 5h18v14H3z M3 10h18 M3 14h18 M9 5v14",
    availability:
      "Create or select a register before entering duty details. Table editing and saved-register selection will be available in Steps 3.6 and 3.7.",
  },
  "ot.register.saved": {
    title: "Saved OT Registers",
    description: "View, edit and manage previously saved registers.",
    action: "View Registers",
    icon: "M3 7V5h7l2 3h9v12H3z",
    availability:
      "The saved register list and management actions will be available in Step 3.7.",
  },
  "ot.print.preview": {
    title: "Print Preview",
    description: "Preview your overtime duty register before printing.",
    action: "Open Preview",
    icon: "M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6zm13 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0z",
    availability:
      "Select a register before previewing it. The preview foundation will be available in Step 3.8.",
  },
  "ot.print.documents": {
    title: "Printed Documents",
    description: "Access previously generated documents.",
    action: "View Documents",
    icon: printedDocumentsIcon,
    availability:
      "The document history foundation is planned for Step 3.9. Saved print and PDF history will be available in Day 6.",
  },
} satisfies Record<
  OtDestination,
  {
    title: string;
    description: string;
    action: string;
    icon: string;
    availability: string;
  }
>;

export function OtDashboardPage({
  connection,
  open,
}: {
  connection: ConnectionFeedbackProps;
  open: (screen: OtDestination) => void;
}) {
  return (
    <Stack spacing={3}>
      <PageHeading
        title="OT Dashboard"
        description="Create, manage and print your overtime duty registers."
      />
      <Box
        component="section"
        aria-label="OT register actions"
        sx={{
          display: "grid",
          gap: 2,
          gridTemplateColumns:
            "repeat(auto-fit, minmax(min(100%, max(21rem, 48%)), 1fr))",
        }}
      >
        {Object.entries(destinations).map(([screen, destination]) => (
          <ModuleCard
            key={screen}
            title={destination.title}
            description={destination.description}
            icon={
              <SvgIcon>
                <path
                  d={destination.icon}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </SvgIcon>
            }
            action={{
              label: destination.action,
              open: () => open(screen as OtDestination),
            }}
          />
        ))}
      </Box>
      <Paper
        component="section"
        aria-labelledby="ot-status"
        variant="outlined"
        sx={{ p: { xs: 2, sm: 2.5 } }}
      >
        <Stack spacing={1.5}>
          <Typography id="ot-status" component="h2" variant="h3">
            Application status
          </Typography>
          <ConnectionFeedback {...connection} />
        </Stack>
      </Paper>
    </Stack>
  );
}

export function OtDestinationPage({ screen }: { screen: OtDestination }) {
  const { title, availability } = destinations[screen];
  return <PageHeading title={title} description={availability} />;
}
