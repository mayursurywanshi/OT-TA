import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Container,
  Divider,
  Paper,
  Stack,
  Typography,
} from "@mui/material";
import { useEffect, useState } from "react";
import { application } from "../../../../shared/constants/application.js";
import { getBackendHealth } from "../../services/api.js";

type Connection = "checking" | "connected" | "unavailable";

export default function App() {
  const [connection, setConnection] = useState<Connection>("checking");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(5000),
    ]);
    void getBackendHealth(signal).then(
      () => {
        if (!controller.signal.aborted) setConnection("connected");
      },
      () => {
        if (!controller.signal.aborted) setConnection("unavailable");
      },
    );
    return () => controller.abort();
  }, [attempt]);

  return (
    <Container component="main" maxWidth="sm" sx={{ py: 4 }}>
      <Paper variant="outlined" sx={{ p: { xs: 3, sm: 5 } }}>
        <Stack spacing={3}>
          <Box component="header">
            <Typography
              component="h1"
              variant="h3"
              color="primary"
              sx={{ fontWeight: 700 }}
            >
              {application.name}
            </Typography>
            <Typography sx={{ mt: 1 }}>
              Railway Duty and Overtime Management System
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
              Version {application.version}
            </Typography>
          </Box>
          <Divider />
          <Box
            component="dl"
            sx={{
              m: 0,
              display: "grid",
              gridTemplateColumns: "auto 1fr",
              gap: 1,
            }}
          >
            <Typography component="dt" sx={{ fontWeight: 600 }}>
              OT module
            </Typography>
            <Typography component="dd" sx={{ m: 0 }}>
              Under Development
            </Typography>
            <Typography component="dt" sx={{ fontWeight: 600 }}>
              TA module
            </Typography>
            <Typography component="dd" sx={{ m: 0 }}>
              Coming Soon
            </Typography>
          </Box>
          <Divider />
          <Stack spacing={1.5}>
            <Typography
              component="h2"
              variant="subtitle1"
              sx={{ fontWeight: 600 }}
            >
              Backend connectivity
            </Typography>
            <Box aria-live="polite">
              {connection === "checking" && (
                <Stack
                  role="status"
                  direction="row"
                  spacing={1}
                  sx={{ alignItems: "center" }}
                >
                  <CircularProgress aria-hidden="true" size={18} />
                  <Typography>Checking backend connection…</Typography>
                </Stack>
              )}
              {connection === "connected" && (
                <Alert severity="success">Backend connected.</Alert>
              )}
              {connection === "unavailable" && (
                <Alert severity="error">
                  Backend unavailable. Check that it is running and retry.
                </Alert>
              )}
            </Box>
            {connection === "unavailable" && (
              <Button
                variant="outlined"
                sx={{ alignSelf: "flex-start" }}
                onClick={() => {
                  setConnection("checking");
                  setAttempt((previous) => previous + 1);
                }}
              >
                Retry connection
              </Button>
            )}
          </Stack>
        </Stack>
      </Paper>
    </Container>
  );
}
