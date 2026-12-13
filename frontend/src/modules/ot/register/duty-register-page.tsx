import {
  withProvisionalJourneys,
  provisionalNotice,
} from "../duty-entry/web-provisional-journey.js";
import { formatCivilDate } from "../../../utils/civil-format.js";
import { Button, Stack, Typography } from "@mui/material";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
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
import { dutyApi } from "../duty-entry/duty-api.js";
import {
  BlankDutyRow,
  DutyEntryEditor,
  type BlankDutySeed,
} from "../duty-entry/duty-entry-dialog.js";
import {
  dateOptions,
  dutyBelongsToRegister,
  dutyLabels,
} from "../duty-entry/duty-form-data.js";
import type { Entry } from "../duty-entry/duty-form-data.js";
import { DutyTable, validDutySelection } from "../duty-entry/duty-table.js";
import type { DutySelection } from "../duty-entry/duty-table.js";
import { RegisterEditDialog } from "./register-edit-dialog.js";
import { RegisterPaperHeading } from "./register-paper-heading.js";
import { EditRegisterDetails } from "./register-details.js";
import {
  createRegisterReadGate,
  useRegisterMutation,
} from "./register-mutation.js";
import { submitPreviewPrint } from "../print-preview/native-print-request.js";
import {
  downloadWebPdf,
  isWebPrintOrigin,
} from "../print-preview/web-print-output.js";
import { previewEligibility } from "../print-preview/print-preview-state.js";
import { registerApi } from "./register-api.js";

type Editor =
  | { kind: "header" }
  | { kind: "add"; slot: number; seed: BlankDutySeed }
  | { kind: "edit" | "delete"; entry: Entry }
  | { kind: "reorder"; entryId: number; rowId: number; order: number };

function DeleteDutyDialog({
  entry,
  close,
  deleted,
  reconcile,
  cancelled,
}: {
  entry: Entry;
  close: () => void;
  deleted: () => void;
  reconcile: () => void;
  cancelled: () => void;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const [open, setOpen] = useState(true);
  const mutation = useRegisterMutation(true);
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
      open={open}
      title="Delete Duty Entry?"
      message={`Delete ${dutyLabels[entry.type]} on ${formatCivilDate(entry.dutyDate)}, entry ${entry.id}? Its associated rows will also be deleted.`}
      confirmLabel="Delete Duty Entry"
      destructive
      onCancel={() => setOpen(false)}
      onConfirm={submit}
      onExited={cancelled}
    />
  );
}

function ReorderDutyDialog({
  target,
  close,
  saved,
  reconcile,
}: {
  target: Extract<Editor, { kind: "reorder" }>;
  close: () => void;
  saved: () => void;
  reconcile: () => void;
}) {
  const mutation = useRegisterMutation(true);
  return (
    <RegisterEditDialog
      title="Move Selected Row"
      dirty={false}
      allowUnchanged
      close={close}
      reconcile={reconcile}
      mutation={mutation}
      saveLabel="Move row"
      onSubmit={(event) => {
        event.preventDefault();
        void mutation.submit(
          () =>
            dutyApi.update(target.entryId, {
              rows: { update: [{ id: target.rowId, order: target.order }] },
            }),
          saved,
        );
      }}
    >
      <Typography>
        Move row {target.rowId} to the selected position on the same date?
      </Typography>
    </RegisterEditDialog>
  );
}

export function DutyRegisterPage(props: Parameters<typeof RegisterSession>[0]) {
  return <RegisterSession key={props.id} {...props} />;
}

function RegisterSession({
  id,
  connection,
  create,
  savedRegisters,
  justCreated,
  preview,
  leaveFromHeader,
}: {
  id: number | null;
  connection: ConnectionFeedbackProps;
  create: () => void;
  savedRegisters: () => void;
  justCreated: boolean;
  preview: () => void;
  leaveFromHeader?: React.RefObject<((destination: () => void) => void) | null>;
}) {
  const validId = id !== null && Number.isSafeInteger(id) && id > 0 ? id : null;
  const [register, setRegister] = useState<OtRegister>();
  const [entries, setEntries] = useState<Entry[]>();
  const [loading, setLoading] = useState(validId !== null);
  const [error, setError] = useState("");
  const [refreshReason, setRefreshReason] = useState<
    "read" | "saved" | "uncertain"
  >("read");
  const [readFailed, setReadFailed] = useState(false);
  const [notice, setNotice] = useState(
    justCreated ? "Changes saved. Register created." : "",
  );
  const [version, setVersion] = useState(0);
  const [selection, setSelection] = useState<DutySelection>();
  const [editor, setEditor] = useState<Editor>();
  const [opening, setOpening] = useState(false);
  const lookupLock = useRef(false);
  const deleteTrigger = useRef<HTMLButtonElement>(null);
  const mounted = useRef(false);
  const [readGate] = useState(createRegisterReadGate);
  const registerGrid = useRef<HTMLDivElement>(null);
  const beforeDutySave = useRef<{ top: number; left: number }>(undefined);
  const savedDutyViewport = useRef<{
    top: number;
    left: number;
    rowId?: number;
  }>(undefined);

  const [exporting, setExporting] = useState(false);
  const [exportResult, setExportResult] = useState("");
  const exportJob = useRef<AbortController | undefined>(undefined);
  const exportAfterRefresh = useRef(false);
  const saveRegister = useCallback(
    async (record: OtRegister, entries: Entry[]) => {
      if (exportJob.current) return;
      const snapshot = { record, entries };
      const reasons = withProvisionalJourneys(entries, record.period)
        .provisional
        ? [provisionalNotice]
        : previewEligibility({ id: record.id }, snapshot, "valid").reasons;
      if (reasons.length) {
        setExportResult(reasons[0]!);
        return;
      }
      const job = new AbortController();
      exportJob.current = job;
      setExporting(true);
      setExportResult("");
      try {
        const bridge = globalThis.window?.otTa?.printing;
        const message = bridge
          ? await submitPreviewPrint(bridge, snapshot, job.signal, "pdf")
          : isWebPrintOrigin()
            ? await downloadWebPdf(snapshot, job.signal)
            : "PDF saving is unavailable.";
        if (!job.signal.aborted && message) setExportResult(message);
      } finally {
        if (exportJob.current === job) {
          exportJob.current = undefined;
          setExporting(false);
        }
      }
    },
    [],
  );
  useEffect(
    () => () => {
      const job = exportJob.current;
      exportJob.current = undefined;
      job?.abort();
    },
    [],
  );

  function rememberDutyViewport() {
    const grid = registerGrid.current;
    const main = grid?.closest<HTMLElement>(".application-main");
    const table = grid?.querySelector<HTMLElement>(
      '[aria-label="Scrollable duty register"]',
    );
    if (main && table)
      beforeDutySave.current = { top: main.scrollTop, left: table.scrollLeft };
  }

  useLayoutEffect(() => {
    const viewport = savedDutyViewport.current;
    const grid = registerGrid.current;
    if (loading || readFailed || !viewport || !grid) return;
    const main = grid.closest<HTMLElement>(".application-main");
    const table = grid.querySelector<HTMLElement>(
      '[aria-label="Scrollable duty register"]',
    );
    if (!main || !table) return;
    savedDutyViewport.current = undefined;
    main.scrollTop = viewport.top;
    table.scrollLeft = viewport.left;
    const row = grid.querySelector<HTMLElement>(
      `[data-duty-row-id="${viewport.rowId}"]`,
    );
    if (row) {
      const view = main.getBoundingClientRect();
      const line = row.getBoundingClientRect();
      if (line.bottom <= view.top) main.scrollTop += line.top - view.top;
      else if (line.top >= view.bottom)
        main.scrollTop += line.bottom - view.bottom;
      row.querySelector("button")?.focus({ preventScroll: true });
    }
  }, [entries, loading, readFailed]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (validId === null) return;
    const current = readGate.start();
    void Promise.all([registerApi.get(validId), dutyApi.list(validId)]).then(
      ([record, duties]) => {
        if (!current()) return;
        if (
          !record.ok ||
          record.data.id !== validId ||
          !duties.ok ||
          duties.data.items.some(
            (entry) => !dutyBelongsToRegister(entry, validId),
          )
        ) {
          exportAfterRefresh.current = false;
          setReadFailed(true);
          const code = !record.ok
            ? record.error.code
            : !duties.ok
              ? duties.error.code
              : "";
          setError(
            code === "REGISTER_NOT_FOUND"
              ? "The selected register no longer exists."
              : refreshReason === "saved"
                ? "The change was saved, but the register could not be refreshed. Retry retrieval only."
                : refreshReason === "uncertain"
                  ? "The previous write is still unconfirmed. Retry retrieving the saved register."
                  : "The selected register or its entries could not be loaded.",
          );
        } else {
          setReadFailed(false);
          setError("");
          setRegister(record.data);
          setEntries(duties.data.items);
          if (exportAfterRefresh.current) {
            exportAfterRefresh.current = false;
            void saveRegister(record.data, duties.data.items);
          }
          setSelection((previous) =>
            validDutySelection(duties.data.items, previous),
          );
        }
        setLoading(false);
      },
    );
    return () => readGate.invalidate();
  }, [validId, version, readGate, refreshReason, saveRegister]);

  function refresh() {
    if (!mounted.current) return;
    readGate.invalidate();
    setError("");
    setLoading(true);
    setVersion((previous) => previous + 1);
  }

  function finished(message: string) {
    if (!mounted.current) return;
    setRefreshReason("saved");
    setEditor(undefined);
    setNotice(message);
    refresh();
  }

  function finishDuty(entry: Entry, savePdf = false) {
    exportAfterRefresh.current = savePdf;
    const viewport = beforeDutySave.current;
    if (viewport) {
      const row =
        entry.rows.find((row) => row.id === selection?.rowId) ??
        entry.rows.find((row) => row.dutyDate === entry.dutyDate) ??
        entry.rows[0];
      savedDutyViewport.current = { ...viewport, rowId: row?.id };
      beforeDutySave.current = undefined;
    }
    finished("Duty entry saved.");
  }

  function reconcile() {
    if (!mounted.current) return;
    setRefreshReason("uncertain");
    setEditor(undefined);
    setNotice(
      "Check the refreshed records against your intended change before submitting another mutation. The previous result remains unconfirmed.",
    );
    refresh();
  }

  const displayRows =
    register && entries
      ? withProvisionalJourneys(entries, register.period)
      : undefined;
  const currentSelection = validDutySelection(entries ?? [], selection);
  const selected = entries?.find(
    (entry) => entry.id === currentSelection?.entryId,
  );
  const selectedRow = selected?.rows.find(
    (row) => row.id === currentSelection?.rowId,
  );
  const sameDayRows = selectedRow
    ? (entries ?? [])
        .flatMap((entry) => entry.rows)
        .filter((row) => row.dutyDate === selectedRow.dutyDate)
        .sort((a, b) => a.order - b.order || a.id - b.id)
    : [];
  const position = sameDayRows.findIndex((row) => row.id === selectedRow?.id);
  function openMove(offset: number) {
    const target = sameDayRows[position + offset];
    if (
      !selected ||
      !selectedRow ||
      !target ||
      editor ||
      opening ||
      loading ||
      readFailed
    )
      return;
    setNotice("");
    setEditor({
      kind: "reorder",
      entryId: selected.id,
      rowId: selectedRow.id,
      order: target.order,
    });
  }

  async function openSelected(kind: "edit" | "delete") {
    if (!selected || lookupLock.current || editor || loading || readFailed)
      return;
    lookupLock.current = true;
    setOpening(true);
    setError("");
    const result = await dutyApi.get(selected.id);
    if (!mounted.current) return;
    lookupLock.current = false;
    setOpening(false);
    if (
      !result.ok ||
      result.data.id !== selected.id ||
      validId === null ||
      !dutyBelongsToRegister(result.data, validId)
    ) {
      setError(
        "The selected entry or row is no longer available in this register. Refresh and select again.",
      );
      return;
    }
    setEditor({
      kind,
      entry: result.data,
    });
    setNotice("");
  }

  const inline = editor?.kind === "add" || editor?.kind === "edit";
  const editTrigger = useRef<HTMLButtonElement>(null);
  const dates = register
    ? dateOptions(register.period.from, register.period.to)
    : [];
  return (
    <Stack spacing={2.5} sx={{ minWidth: 0 }}>
      <PageHeading
        title="OT Duty Register"
        description="Choose a date or train in a blank row to record a duty."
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
      {loading && (
        <LoadingState
          message={
            version
              ? "Refreshing saved register…"
              : "Loading the selected register…"
          }
        />
      )}
      {error && (
        <ErrorState
          message={error}
          retry={{ label: "Refresh register", run: refresh }}
        />
      )}
      {!loading &&
        !readFailed &&
        notice &&
        (notice.startsWith("Check") ? (
          <Typography role="status">{notice}</Typography>
        ) : (
          <SuccessNotice message={notice} />
        ))}
      {!loading && !readFailed && register && entries && (
        <>
          <Stack
            direction="row"
            spacing={1}
            useFlexGap
            sx={{
              flexWrap: "wrap",
              "& .MuiButton-root": { minHeight: 44, fontSize: "1rem" },
            }}
          >
            <Button
              ref={editTrigger}
              variant="outlined"
              disabled={!selected || opening || Boolean(editor)}
              onClick={() => void openSelected("edit")}
            >
              Edit Entry
            </Button>
            <Button
              variant="outlined"
              disabled={opening || Boolean(editor)}
              onClick={() => {
                setNotice("");
                setEditor({ kind: "header" });
              }}
            >
              Edit Register Details
            </Button>
            <Button
              color="error"
              ref={deleteTrigger}
              disabled={!selected || opening || Boolean(editor)}
              onClick={() => void openSelected("delete")}
            >
              Delete Entry
            </Button>
            <Button
              disabled={opening || Boolean(editor) || position <= 0}
              onClick={() => openMove(-1)}
            >
              Move Selected Row Earlier
            </Button>
            <Button
              disabled={
                opening || position < 0 || position >= sameDayRows.length - 1
              }
              onClick={() => openMove(1)}
            >
              Move Selected Row Later
            </Button>
            <Button
              disabled={opening || Boolean(editor)}
              onClick={() => {
                setRefreshReason("read");
                setNotice("");
                refresh();
              }}
            >
              Refresh register
            </Button>
          </Stack>
          {opening && <LoadingState message="Loading the selected entry…" />}
          <Typography>
            Select a date in the table to edit its duty. Scroll sideways to see
            all 14 columns.
          </Typography>
          {displayRows?.provisional && (
            <Typography role="status">{provisionalNotice}</Typography>
          )}
          <Stack spacing={0} ref={registerGrid}>
            <RegisterPaperHeading record={register} />
            <DutyTable
              blankRow={(slot) => (
                <BlankDutyRow
                  dates={dates}
                  index={slot}
                  disabled={opening || Boolean(editor)}
                  start={(seed) => {
                    if (editor || opening) return;
                    setNotice("");
                    setEditor({ kind: "add", slot, seed });
                  }}
                />
              )}
              draft={
                inline
                  ? {
                      slot: editor.kind === "add" ? editor.slot : undefined,
                      entryId:
                        editor.kind === "edit" ? editor.entry.id : undefined,
                      rowId:
                        editor.kind === "edit"
                          ? (
                              editor.entry.rows.find((row) => !row.generated) ??
                              editor.entry.rows[0]
                            )?.id
                          : undefined,
                      content: (
                        <DutyEntryEditor
                          leaveFromHeader={leaveFromHeader}
                          key={
                            editor.kind === "add"
                              ? `blank-${editor.slot}`
                              : editor.entry.id
                          }
                          entries={entries}
                          registerId={register.id}
                          dates={dates}
                          seed={editor.kind === "add" ? editor.seed : undefined}
                          entry={
                            editor.kind === "edit" ? editor.entry : undefined
                          }
                          close={() => {
                            setEditor(undefined);
                            requestAnimationFrame(() => {
                              if (editor.kind === "edit")
                                editTrigger.current?.focus({
                                  preventScroll: true,
                                });
                              else if (editor.kind === "add")
                                registerGrid.current
                                  ?.querySelector<HTMLElement>(
                                    `[aria-label="Blank duty row ${editor.slot + 1}"] [role="combobox"]`,
                                  )
                                  ?.focus({ preventScroll: true });
                            });
                          }}
                          beforeSave={rememberDutyViewport}
                          saved={finishDuty}
                          reconcile={reconcile}
                        />
                      ),
                    }
                  : undefined
              }
              entries={displayRows?.entries ?? entries}
              selection={currentSelection}
              select={(target) => {
                if (!opening && !editor) setSelection(target);
              }}
            />
          </Stack>
        </>
      )}
      {!loading && !readFailed && register && entries && (
        <>
          <Stack direction="row" spacing={2} sx={{ justifyContent: "center" }}>
            <Button
              variant="contained"
              disabled={exporting || opening || (!!editor && !inline)}
              form={inline ? "duty-editor-heading" : undefined}
              type={inline ? "submit" : "button"}
              value="register-pdf"
              onClick={
                inline ? undefined : () => void saveRegister(register, entries)
              }
            >
              Save
            </Button>
            <Button
              variant="outlined"
              disabled={exporting || opening || Boolean(editor)}
              onClick={preview}
            >
              Print
            </Button>
          </Stack>
          {(exporting || exportResult) && (
            <Typography role="status" sx={{ textAlign: "center" }}>
              {exporting ? "Saving register PDF…" : exportResult}
            </Typography>
          )}
        </>
      )}
      <ConnectionFeedback {...connection} />
      {editor?.kind === "header" && register && (
        <EditRegisterDetails
          record={register}
          close={() => setEditor(undefined)}
          saved={() => finished("Register details saved.")}
          reconcile={reconcile}
        />
      )}
      {editor?.kind === "reorder" && (
        <ReorderDutyDialog
          target={editor}
          close={() => setEditor(undefined)}
          saved={() => finished("Duty row moved.")}
          reconcile={reconcile}
        />
      )}
      {editor?.kind === "delete" && (
        <DeleteDutyDialog
          entry={editor.entry}
          close={() => setEditor(undefined)}
          deleted={() => finished("Duty entry deleted.")}
          reconcile={reconcile}
          cancelled={() => {
            setEditor(undefined);
            requestAnimationFrame(() => deleteTrigger.current?.focus());
          }}
        />
      )}
    </Stack>
  );
}
