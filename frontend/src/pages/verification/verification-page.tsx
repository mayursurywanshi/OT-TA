import { Box, Divider, Paper, Stack, Typography } from "@mui/material";
import { application } from "../../../../shared/constants/application.js";
import { ConnectionFeedback } from "../../components/common/connection-feedback.js";
import type { ConnectionFeedbackProps } from "../../components/common/connection-feedback.js";
import { PageHeading } from "../../components/common/page-heading.js";

export default function VerificationPage({
  connection,
}: {
  connection: ConnectionFeedbackProps;
}) {
  return (
    <Stack spacing={3} sx={{ maxWidth: "44rem" }}>
      <PageHeading
        title="Application verification"
        description="Railway Duty and Overtime Management System"
      />
      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
        <Stack spacing={2}>
          <Typography component="h2" variant="h3">
            Backend connectivity
          </Typography>
          <ConnectionFeedback {...connection} />
          <Divider />
          <Box
            component="dl"
            sx={{
              m: 0,
              display: "grid",
              gridTemplateColumns: "max-content 1fr",
              gap: 1,
            }}
          >
            <Typography component="dt" variant="body2" sx={{ fontWeight: 650 }}>
              OT module
            </Typography>
            <Typography component="dd" variant="body2" sx={{ m: 0 }}>
              Under Development
            </Typography>
            <Typography component="dt" variant="body2" sx={{ fontWeight: 650 }}>
              TA module
            </Typography>
            <Typography component="dd" variant="body2" sx={{ m: 0 }}>
              Coming Soon
            </Typography>
          </Box>
        </Stack>
      </Paper>
      <Typography variant="caption" color="text.secondary">
        Version {application.version}
      </Typography>
    </Stack>
  );
}
