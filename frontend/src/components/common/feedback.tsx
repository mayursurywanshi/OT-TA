import {
  Alert,
  Button,
  CircularProgress,
  Stack,
  Typography,
} from "@mui/material";

export function LoadingState({ message }: { message: string }) {
  return (
    <Stack
      role="status"
      direction="row"
      spacing={1.5}
      sx={{ alignItems: "center" }}
    >
      <CircularProgress size={20} aria-hidden="true" />
      <Typography>{message}</Typography>
    </Stack>
  );
}

export function ErrorState({
  message,
  retry,
}: {
  message: string;
  retry?: { label: string; run: () => void };
}) {
  return (
    <Stack spacing={1.5} sx={{ alignItems: "start" }}>
      <Alert severity="error" sx={{ alignSelf: "stretch" }}>
        {message}
      </Alert>
      {retry && (
        <Button variant="outlined" onClick={retry.run}>
          {retry.label}
        </Button>
      )}
    </Stack>
  );
}

export function SuccessNotice({ message }: { message: string }) {
  return (
    <Alert severity="success" role="status">
      {message}
    </Alert>
  );
}

export function EmptyState({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <Stack spacing={0.5}>
      <Typography component="h2" variant="h4">
        {title}
      </Typography>
      <Typography color="text.secondary">{description}</Typography>
    </Stack>
  );
}

const saveMessages = {
  dirty: "Unsaved changes",
  saving: "Saving changes…",
  saved: "Changes saved",
  failed: "Save failed",
} as const;

export function SaveStatus({ state }: { state: keyof typeof saveMessages }) {
  return (
    <Typography
      role="status"
      variant="body2"
      color={state === "failed" ? "error" : "text.secondary"}
    >
      {saveMessages[state]}
    </Typography>
  );
}
