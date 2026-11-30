import { formatCivilDate } from "../../../utils/civil-format.js";
import { Button, Stack, Typography } from "@mui/material";
import { useEffect, useRef, useState } from "react";
import type { OtRegister } from "../../../../../shared/types/ot/register.js";
import { ConfirmationDialog } from "../../../components/common/confirmation-dialog.js";
import { ConnectionFeedback } from "../../../components/common/connection-feedback.js";
import type { ConnectionFeedbackProps } from "../../../components/common/connection-feedback.js";
import {
  ErrorState,
  LoadingState,
  SuccessNotice,
} from "../../../components/common/feedback.js";
import { PageHeading } from "../../../components/common/page-heading.js";
import { DailyDutyDialog } from "../duty-entry/daily-duty-dialog.js";
import { dutyApi } from "../duty-entry/duty-api.js";
import { DutyEntryDialog } from "../duty-entry/duty-entry-dialog.js";
import {
  dateOptions,
  dutyBelongsToRegister,
  dutyLabels,
} from "../duty-entry/duty-form-data.js";
import type { Entry } from "../duty-entry/duty-form-data.js";
import { DutyTable, validDutySelection } from "../duty-entry/duty-table.js";
import type { DutySelection } from "../duty-entry/duty-table.js";
import { RegisterEditDialog } from "./register-edit-dialog.js";
import { EditRegisterDetails, RegisterDetails } from "./register-details.js";
import { useRegisterMutation } from "./register-mutation.js";
import { registerApi } from "./register-api.js";

type Editor =
  | { kind: "header" | "add" | "advanced-add" }
  | { kind: "edit" | "advanced" | "delete"; entry: Entry; rowId?: number };

function DeleteDutyDialog({
  entry,
  close,
  deleted,
  reconcile,
}: {
  entry: Entry;
  close: () => void;
  deleted: () => void;
  reconcile: () => void;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const mutation = useRegisterMutation();
  function submit() {
    setConfirmed(true);
    void mutation.submit(() => dutyApi.delete(entry.id), deleted);
  }
  if (confirmed)
    return (
      <RegisterEditDialog
        title="Delete Duty Entry"
        dirty={false}
        mutation={mutation}
        onSubmit={(event) => event.preventDefault()}
        close={close}
        reconcile={reconcile}
      >
        <Typography>
          {dutyLabels[entry.type]} on {formatCivilDate(entry.dutyDate)}, entry{" "}
          {entry.id}
        </Typography>
        {mutation.status === "failed" && (
          <Button onClick={submit}>Retry confirmed deletion</Button>
        )}
      </RegisterEditDialog>
    );
  return (
    <ConfirmationDialog
      open
      title="Delete Duty Entry?"
      message={`Delete ${dutyLabels[entry.type]} on ${formatCivilDate(entry.dutyDate)}, entry ${entry.id}? Its associated rows will also be deleted.`}
      confirmLabel="Delete Duty Entry"
      destructive
      onCancel={close}
      onConfirm={submit}
    />
  );
}

export function DutyRegisterPage({
  id,
  connection,
  create,
  savedRegisters,
  justCreated,
  preview,
}: {
  id: number | null;
  connection: ConnectionFeedbackProps;
  create: () => void;
  savedRegisters: () => void;
  justCreated: boolean;
  preview: () => void;
}) {
  const validId = id !== null && Number.isSafeInteger(id) && id > 0 ? id : null;
  const [register, setRegister] = useState<OtRegister>();
  const [entries, setEntries] = useState<Entry[]>();
  const [loading, setLoading] = useState(validId !== null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(
    justCreated ? "Changes saved. Register created." : "",
  );
  const [version, setVersion] = useState(0);
  const [selection, setSelection] = useState<DutySelection>();
  const [editor, setEditor] = useState<Editor>();
  const [opening, setOpening] = useState(false);
  const lookupLock = useRef(false);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (validId === null) return;
    let current = true;
    void Promise.all([registerApi.get(validId), dutyApi.list(validId)]).then(
      ([record, duties]) => {
        if (!current) return;
        if (
          !record.ok ||
          record.data.id !== validId ||
          !duties.ok ||
          duties.data.items.some(
            (entry) => !dutyBelongsToRegister(entry, validId),
          )
        ) {
          setSelection(undefined);
          setRegister(undefined);
          setEntries(undefined);
          const code = !record.ok
            ? record.error.code
            : !duties.ok
              ? duties.error.code
              : "";
          setError(
            code === "REGISTER_NOT_FOUND"
              ? "The selected register no longer exists."
              : "The selected register or its entries could not be loaded.",
          );
        } else {
          setRegister(record.data);
          setEntries(duties.data.items);
          setSelection((previous) =>
            validDutySelection(duties.data.items, previous),
          );
        }
        setLoading(false);
      },
    );
    return () => {
      current = false;
    };
  }, [validId, version]);

  function refresh() {
    setError("");
    setLoading(true);
    setVersion((previous) => previous + 1);
  }

  function finished(message: string) {
    setEditor(undefined);
    setNotice(message);
    refresh();
  }

  function reconcile() {
    finished(
      "Check the refreshed records against your intended change before submitting another mutation. The previous result remains unconfirmed.",
    );
  }

  const currentSelection = validDutySelection(entries ?? [], selection);
  const selected = entries?.find(
    (entry) => entry.id === currentSelection?.entryId,
  );
  async function openSelected(
    kind: "edit" | "advanced" | "delete",
    rowOnly = false,
  ) {
    if (!selected || lookupLock.current) return;
    lookupLock.current = true;
    setOpening(true);
    setError("");
    const result = await dutyApi.get(selected.id);
    if (!mounted.current) return;
    lookupLock.current = false;
    setOpening(false);
    const rowId = rowOnly ? currentSelection?.rowId : undefined;
    if (
      !result.ok ||
      result.data.id !== selected.id ||
      validId === null ||
      !dutyBelongsToRegister(result.data, validId) ||
      (rowOnly && !result.data.rows.some((row) => row.id === rowId))
    ) {
      setError(
        "The selected entry or row is no longer available in this register. Refresh and select again.",
      );
      return;
    }
    setEditor({
      kind: kind === "edit" && result.data.type === "OTHER" ? "advanced" : kind,
      entry: result.data,
      rowId,
    });
    setNotice("");
  }

  const dates = register
    ? dateOptions(register.period.from, register.period.to)
    : [];
  return (
    <Stack spacing={2.5} sx={{ minWidth: 0 }}>
      <PageHeading
        title="OT Duty Register"
        description="View the register and record duty entries explicitly."
      />
      {validId === null && (
        <>
          <Typography>
            {id === null
              ? "Create or select a register before entering duty details."
              : "The selected register identifier is invalid."}
          </Typography>
          <Stack direction="row" spacing={1}>
            <Button onClick={create} variant="contained">
              Create Register
            </Button>
            <Button onClick={savedRegisters}>Saved OT Registers</Button>
          </Stack>
        </>
      )}
      {loading && <LoadingState message="Loading the selected register…" />}
      {error && (
        <ErrorState
          message={error}
          retry={{ label: "Refresh register", run: refresh }}
        />
      )}
      {!loading &&
        notice &&
        (notice.startsWith("Check") ? (
          <Typography role="status">{notice}</Typography>
        ) : (
          <SuccessNotice message={notice} />
        ))}
      {!loading && register && entries && (
        <>
          <RegisterDetails record={register} />
          <Stack
            direction="row"
            spacing={1}
            useFlexGap
            sx={{ flexWrap: "wrap" }}
          >
            <Button
              variant="contained"
              disabled={!dates.length || opening}
              onClick={() => {
                setNotice("");
                setEditor({ kind: "add" });
              }}
            >
              Add Duty Entry
            </Button>
            <Button
              disabled={!dates.length || opening}
              onClick={() => {
                setNotice("");
                setEditor({ kind: "advanced-add" });
              }}
            >
              Advanced Add Duty Entry
            </Button>
            <Button
              variant="outlined"
              disabled={opening}
              onClick={() => {
                setNotice("");
                setEditor({ kind: "header" });
              }}
            >
              Edit Register Details
            </Button>
            <Button
              disabled={!selected || opening}
              onClick={() => void openSelected("edit")}
            >
              Edit Selected Entry
            </Button>
            <Button
              disabled={!selected || opening}
              onClick={() => void openSelected("advanced")}
            >
              Advanced Edit Selected Entry
            </Button>
            <Button
              disabled={
                !selected || opening || currentSelection?.rowId === undefined
              }
              onClick={() => void openSelected("advanced", true)}
            >
              Edit Selected Row
            </Button>
            <Button
              color="error"
              disabled={!selected || opening}
              onClick={() => void openSelected("delete")}
            >
              Delete Selected Entry
            </Button>
            <Button disabled={opening} onClick={refresh}>
              Refresh register
            </Button>
            <Button disabled={opening} onClick={preview}>
              Print Preview
            </Button>
          </Stack>
          {opening && <LoadingState message="Loading the selected entry…" />}
          <Typography variant="body2" color="text.secondary">
            Click a duty row or focus its date and press Enter to enable editing
            and deletion. Entries without rows enable entry actions only.
          </Typography>

          {selected && (
            <Typography role="status">
              Selected entry {selected.id}
              {selection?.rowId !== undefined ? `, row ${selection.rowId}` : ""}
            </Typography>
          )}
          <DutyTable
            entries={entries}
            selection={currentSelection}
            select={(target) => {
              if (!opening) setSelection(target);
            }}
          />
        </>
      )}
      <ConnectionFeedback {...connection} />
      {editor?.kind === "header" && register && (
        <EditRegisterDetails
          record={register}
          close={() => setEditor(undefined)}
          saved={(record) => {
            setRegister(record);
            finished("Register details saved.");
          }}
          reconcile={reconcile}
        />
      )}
      {(editor?.kind === "add" || editor?.kind === "edit") && register && (
        <DailyDutyDialog
          registerId={register.id}
          dates={dates}
          entry={editor.kind === "edit" ? editor.entry : undefined}
          close={() => setEditor(undefined)}
          saved={(entry) => finished(`Duty entry ${entry.id} saved.`)}
          reconcile={reconcile}
        />
      )}
      {(editor?.kind === "advanced-add" || editor?.kind === "advanced") &&
        register && (
          <DutyEntryDialog
            registerId={register.id}
            dates={dates}
            entry={editor.kind === "advanced" ? editor.entry : undefined}
            rowId={editor.kind === "advanced" ? editor.rowId : undefined}
            close={() => setEditor(undefined)}
            saved={(entry) => finished(`Duty entry ${entry.id} saved.`)}
            reconcile={reconcile}
          />
        )}
      {editor?.kind === "delete" && (
        <DeleteDutyDialog
          entry={editor.entry}
          close={() => setEditor(undefined)}
          deleted={() => finished("Duty entry deleted.")}
          reconcile={reconcile}
        />
      )}
    </Stack>
  );
}
