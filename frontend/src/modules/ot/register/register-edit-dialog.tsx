import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
} from "@mui/material";
import type { FormEventHandler, ReactNode } from "react";
import { useId, useState } from "react";
import { ConfirmationDialog } from "../../../components/common/confirmation-dialog.js";
import { ErrorState, SaveStatus } from "../../../components/common/feedback.js";
import type { RegisterMutation } from "./register-mutation.js";

export function RegisterEditDialog({
  title,
  children,
  dirty,
  mutation,
  onSubmit,
  close,
  reconcile,
  saveLabel = "Save changes",
  allowUnchanged = false,
}: {
  title: string;
  children: ReactNode;
  dirty: boolean;
  mutation: RegisterMutation;
  onSubmit: FormEventHandler;
  close: () => void;
  reconcile: () => void;
  saveLabel?: string;
  allowUnchanged?: boolean;
}) {
  const titleId = useId();
  const [discard, setDiscard] = useState(false);
  function cancel() {
    if (mutation.busy) return;
    if (mutation.blocked) return reconcile();
    if (dirty) setDiscard(true);
    else close();
  }

  return (
    <>
      <Dialog open maxWidth="md" onClose={cancel} aria-labelledby={titleId}>
        <Box
          component="form"
          noValidate
          onSubmit={onSubmit}
          sx={{ display: "flex", flexDirection: "column", minHeight: 0 }}
        >
          <DialogTitle id={titleId}>{title}</DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ pt: 1 }}>
              <fieldset
                disabled={mutation.busy || mutation.blocked}
                style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}
              >
                {children}
              </fieldset>
              {mutation.message && <ErrorState message={mutation.message} />}
              {mutation.issues.length > 0 && (
                <Box
                  component="ul"
                  aria-label="Calculation issues"
                  sx={{ my: 0, pl: 3 }}
                >
                  {mutation.issues.map((issue) => (
                    <li key={issue}>{issue}</li>
                  ))}
                </Box>
              )}
              {mutation.blocked && (
                <Button onClick={reconcile}>
                  Refresh saved register and close editor
                </Button>
              )}
              {mutation.busy && <SaveStatus state="saving" />}
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button
              type="button"
              autoFocus
              onClick={cancel}
              disabled={mutation.busy}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="contained"
              disabled={
                mutation.busy || mutation.blocked || (!dirty && !allowUnchanged)
              }
            >
              {saveLabel}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>
      <ConfirmationDialog
        open={discard}
        title="Discard unsaved changes?"
        message="You have unsaved changes. Leaving this editor will discard them."
        cancelLabel="Continue Editing"
        confirmLabel="Discard Changes"
        destructive
        onCancel={() => setDiscard(false)}
        onConfirm={close}
      />
    </>
  );
}
