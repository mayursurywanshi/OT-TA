import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  Typography,
} from "@mui/material";
import { useId, useRef, useState } from "react";
import { ConfirmationDialog } from "../../../components/common/confirmation-dialog.js";
import {
  ErrorState,
  LoadingState,
} from "../../../components/common/feedback.js";
import { formatCivilDate } from "../../../utils/civil-format.js";
import { registerApi } from "../register/register-api.js";
import type { SavedRegister } from "./saved-registers-page.js";

type Stage = "initial" | "populated" | "submitting" | "failed" | "uncertain";

export function RegisterDeleteDialog({
  item,
  close,
  deleted,
  refresh,
}: {
  item: SavedRegister;
  close: () => void;
  deleted: () => void;
  refresh: () => void;
}) {
  const titleId = useId();
  const [stage, setStage] = useState<Stage>("initial");
  const [message, setMessage] = useState("");
  const [checking, setChecking] = useState(false);
  const locked = useRef(false);
  const description = `${item.employeeName || "Employee name not entered"}, ${formatCivilDate(item.period.from)} – ${formatCivilDate(item.period.to)}.`;

  async function remove(confirm: boolean) {
    if (locked.current) return;
    locked.current = true;
    setStage("submitting");
    const result = confirm
      ? await registerApi.delete(item.id, { confirm: true })
      : await registerApi.delete(item.id);
    if (result.ok) {
      deleted();
      return;
    }
    const code = result.error.code;
    if (code === "REGISTER_DELETE_CONFIRMATION_REQUIRED" && !confirm) {
      setStage("populated");
      locked.current = false;
      return;
    }
    if (
      [
        "DATABASE_BUSY",
        "REGISTER_CONSTRAINT",
        "REGISTER_NOT_FOUND",
        "REQUEST_ERROR",
        "REGISTER_DELETE_CONFIRMATION_REQUIRED",
      ].includes(code)
    ) {
      setMessage(
        code === "REGISTER_NOT_FOUND"
          ? "The register no longer exists. Refresh the list."
          : code === "DATABASE_BUSY"
            ? "The database is busy. Close this message and confirm a new deletion when ready."
            : "The register could not be deleted. Refresh the list and check the record.",
      );
      setStage("failed");
      return;
    }
    setStage("uncertain");
    setMessage(
      "The deletion could not be confirmed. Check whether this register still exists before starting another operation.",
    );
  }

  async function checkRecord() {
    setChecking(true);
    const result = await registerApi.get(item.id);
    setMessage(
      result.ok
        ? "The register still exists. Review it before confirming a new deletion."
        : result.error.code === "REGISTER_NOT_FOUND"
          ? "The register is absent. This does not establish which operation removed it."
          : "The register could not be checked. Restore the connection and try checking again.",
    );
    setChecking(false);
  }

  if (stage === "initial" || stage === "populated") {
    const populated = stage === "populated";
    return (
      <ConfirmationDialog
        key={stage}
        open
        destructive
        title={
          populated ? "Delete register and its duties?" : "Delete OT register?"
        }
        message={
          populated
            ? `${description} This register contains saved duty records. Deleting it will permanently delete the register and all associated duty entries and rows. This action cannot be undone.`
            : `Are you sure you want to delete this OT register? ${description}`
        }
        confirmLabel={
          populated ? "Delete Register and Duties" : "Delete Register"
        }
        onCancel={close}
        onConfirm={() => void remove(populated)}
      />
    );
  }
  return (
    <Dialog
      open
      aria-labelledby={titleId}
      onClose={stage === "submitting" ? undefined : close}
    >
      <DialogTitle id={titleId}>Delete OT register</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          <Typography>{description}</Typography>
          {stage === "submitting" ? (
            <LoadingState message="Deleting register…" />
          ) : (
            <ErrorState message={message} />
          )}
        </Stack>
      </DialogContent>
      {stage !== "submitting" && (
        <DialogActions>
          <Button autoFocus onClick={close}>
            Close
          </Button>
          {stage === "uncertain" && (
            <Button loading={checking} onClick={() => void checkRecord()}>
              Check register
            </Button>
          )}
          <Button onClick={refresh}>Refresh list</Button>
        </DialogActions>
      )}
    </Dialog>
  );
}
