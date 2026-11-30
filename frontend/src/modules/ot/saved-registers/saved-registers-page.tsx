import {
  Box,
  Button,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useEffect, useState } from "react";
import type { RegisterBridge } from "../../../../../shared/types/ipc/register.js";
import { DateField } from "../../../components/common/civil-fields.js";
import { ConnectionFeedback } from "../../../components/common/connection-feedback.js";
import type { ConnectionFeedbackProps } from "../../../components/common/connection-feedback.js";
import {
  EmptyState,
  ErrorState,
  LoadingState,
  SuccessNotice,
} from "../../../components/common/feedback.js";
import { PageHeading } from "../../../components/common/page-heading.js";
import { formatCivilDate } from "../../../utils/civil-format.js";
import { registerApi } from "../register/register-api.js";
import {
  EditRegisterDetails,
  RegisterDetails,
} from "../register/register-details.js";
import { RegisterDeleteDialog } from "./register-delete-dialog.js";
import {
  emptyFilters,
  initialSavedRegisterQuery,
  months,
  toRegisterQuery,
  validateFilters,
} from "./saved-register-query.js";
import type { SavedRegisterQuery } from "./saved-register-query.js";
import {
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
} from "@mui/material";

type ListResult = Awaited<ReturnType<RegisterBridge["list"]>>;
type List = Extract<ListResult, { ok: true }>["data"];
export type SavedRegister = List["items"][number];

function SavedRegisterCard({
  item,
  open,
  edit,
  remove,
}: {
  item: SavedRegister;
  open: () => void;
  edit: () => void;
  remove: () => void;
}) {
  const name = item.employeeName || "Employee name not entered";
  const period = `${formatCivilDate(item.period.from)} – ${formatCivilDate(item.period.to)}`;
  const label = `${name}, ${period}, register ${item.id}`;
  const report = [
    item.period.month && months[item.period.month - 1],
    item.period.year,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <Paper component="article" variant="outlined" sx={{ p: 2.5, minWidth: 0 }}>
      <Stack spacing={1.5} sx={{ height: "100%" }}>
        <Typography component="h2" variant="h4">
          {period}
        </Typography>
        <Typography sx={{ overflowWrap: "anywhere" }}>{name}</Typography>
        {report && (
          <Typography variant="body2" color="text.secondary">
            {report}
          </Typography>
        )}
        <Stack
          direction="row"
          spacing={1}
          useFlexGap
          sx={{ flexWrap: "wrap", pt: 1, mt: "auto" }}
        >
          <Button
            variant="contained"
            aria-label={`Open Register: ${label}`}
            onClick={open}
          >
            Open Register
          </Button>
          <Button aria-label={`Edit: ${label}`} onClick={edit}>
            Edit
          </Button>
          <Button
            color="error"
            aria-label={`Delete: ${label}`}
            onClick={remove}
          >
            Delete
          </Button>
        </Stack>
      </Stack>
    </Paper>
  );
}

export function SavedRegistersPage({
  query,
  changeQuery,
  open,
  create,
  connection,
}: {
  query: SavedRegisterQuery;
  changeQuery: (query: SavedRegisterQuery) => void;
  open: (id: number) => void;
  create: () => void;
  connection: ConnectionFeedbackProps;
}) {
  const [draft, setDraft] = useState(query.filters);
  const [filterError, setFilterError] = useState("");
  const [revision, setRevision] = useState(0);
  const [response, setResponse] = useState<{
    query: SavedRegisterQuery;
    revision: number;
    value: ListResult;
  }>();
  const [notice, setNotice] = useState("");
  const [target, setTarget] = useState<{
    id: number;
    mode: "edit" | "review";
  }>();
  const [recordResponse, setRecordResponse] = useState<{
    target: NonNullable<typeof target>;
    result: Awaited<ReturnType<RegisterBridge["get"]>>;
  }>();
  const [deletion, setDeletion] = useState<SavedRegister>();
  const current =
    response?.query === query && response.revision === revision
      ? response.value
      : undefined;
  const data = current?.ok ? current.data : undefined;
  const lastPage = data && Math.max(1, data.pagination.totalPages);
  const stalePage = lastPage !== undefined && query.page > lastPage;
  const record =
    recordResponse?.target === target ? recordResponse?.result : undefined;
  const matchingRecord = record?.ok && record.data.id === target?.id;
  const filtered = Object.values(query.filters).some(Boolean);

  useEffect(() => {
    let current = true;
    void registerApi
      .list(toRegisterQuery(query.filters, query.page))
      .then((value) => {
        if (current) setResponse({ query, revision, value });
      });
    return () => {
      current = false;
    };
  }, [query, revision]);

  useEffect(() => {
    if (stalePage && lastPage !== undefined)
      changeQuery({ ...query, page: lastPage });
  }, [stalePage, lastPage, changeQuery, query]);

  useEffect(() => {
    if (!target) return;
    let current = true;
    void registerApi.get(target.id).then((result) => {
      if (current) setRecordResponse({ target, result });
    });
    return () => {
      current = false;
    };
  }, [target]);

  function refresh() {
    setRevision((value) => value + 1);
  }
  function reset() {
    setDraft(emptyFilters);
    setFilterError("");
    setNotice("");
    changeQuery(initialSavedRegisterQuery);
  }
  function editSaved() {
    setTarget(undefined);
    setNotice("Register details saved.");
    refresh();
  }

  return (
    <Stack spacing={2.5}>
      <PageHeading
        title="Saved OT Registers"
        description="Open and manage previously saved overtime registers."
        actions={
          <Stack
            direction="row"
            spacing={1}
            useFlexGap
            sx={{ flexWrap: "wrap" }}
          >
            <Button variant="contained" onClick={create}>
              New Register
            </Button>
            <Button
              variant="outlined"
              disabled={!current || stalePage}
              onClick={refresh}
            >
              Refresh
            </Button>
          </Stack>
        }
      />
      <Paper variant="outlined" sx={{ p: 2 }}>
        <Stack
          component="form"
          noValidate
          spacing={2}
          onSubmit={(event) => {
            event.preventDefault();
            const message = validateFilters(draft);
            setFilterError(message);
            if (!message) {
              setNotice("");
              if (
                query.page !== 1 ||
                Object.keys(draft).some(
                  (key) =>
                    draft[key as keyof typeof draft] !==
                    query.filters[key as keyof typeof draft],
                )
              ) {
                changeQuery({ filters: draft, page: 1 });
              }
            }
          }}
        >
          <Typography component="h2" variant="h3">
            Filter registers
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Filters find registers covering the selected period.
          </Typography>
          <Box
            sx={{
              display: "grid",
              gap: 2,
              gridTemplateColumns:
                "repeat(auto-fit, minmax(min(100%, 190px), 1fr))",
            }}
          >
            <TextField
              select
              label="Month"
              value={draft.month}
              slotProps={{
                inputLabel: { shrink: true },
                select: { displayEmpty: true },
              }}
              onChange={(event) =>
                setDraft({ ...draft, month: event.target.value })
              }
            >
              <MenuItem value="">All months</MenuItem>
              {months.map((month, index) => (
                <MenuItem key={month} value={String(index + 1)}>
                  {month}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              label="Year"
              placeholder="All years"
              value={draft.year}
              slotProps={{
                inputLabel: { shrink: true },
                htmlInput: { inputMode: "numeric" },
              }}
              onChange={(event) =>
                setDraft({ ...draft, year: event.target.value })
              }
            />
            <DateField
              label="From Date"
              value={draft.fromDate}
              onChange={(fromDate) => setDraft({ ...draft, fromDate })}
            />
            <DateField
              label="To Date"
              value={draft.toDate}
              onChange={(toDate) => setDraft({ ...draft, toDate })}
            />
          </Box>
          {filterError && <ErrorState message={filterError} />}
          <Stack
            direction="row"
            spacing={1}
            useFlexGap
            sx={{ flexWrap: "wrap" }}
          >
            <Button type="submit" variant="outlined">
              Apply Filters
            </Button>
            <Button onClick={reset}>Reset Filters</Button>
          </Stack>
        </Stack>
      </Paper>
      {notice && <SuccessNotice message={notice} />}
      {(!current || stalePage) && (
        <LoadingState message="Loading saved registers…" />
      )}
      {current && !current.ok && (
        <ErrorState
          message="Saved registers could not be loaded."
          retry={{ label: "Retry", run: refresh }}
        />
      )}
      {data &&
        !stalePage &&
        (data.items.length ? (
          <>
            <Box
              sx={{
                display: "grid",
                gap: 2,
                gridTemplateColumns:
                  "repeat(auto-fit, minmax(min(100%, 300px), 1fr))",
              }}
            >
              {data.items.map((item) => (
                <SavedRegisterCard
                  key={item.id}
                  item={item}
                  open={() => open(item.id)}
                  edit={() => {
                    setTarget({ id: item.id, mode: "edit" });
                    setNotice("");
                  }}
                  remove={() => {
                    setDeletion(item);
                    setNotice("");
                  }}
                />
              ))}
            </Box>
            <Stack
              component="nav"
              aria-label="Register pages"
              direction="row"
              spacing={1.5}
              useFlexGap
              sx={{ flexWrap: "wrap", alignItems: "center" }}
            >
              <Button
                disabled={data.pagination.page <= 1}
                onClick={() => changeQuery({ ...query, page: query.page - 1 })}
              >
                Previous
              </Button>
              <Typography role="status">
                Page {data.pagination.page} of {data.pagination.totalPages} ·{" "}
                {data.pagination.total} registers
              </Typography>
              <Button
                disabled={data.pagination.page >= data.pagination.totalPages}
                onClick={() => changeQuery({ ...query, page: query.page + 1 })}
              >
                Next
              </Button>
            </Stack>
          </>
        ) : (
          <Stack spacing={1} sx={{ alignItems: "start" }}>
            <EmptyState
              title={
                filtered
                  ? "No matching registers"
                  : "No saved OT registers found."
              }
              description={
                filtered
                  ? "No registers match the applied filters."
                  : "Create a register to start recording duties."
              }
            />
            <Button onClick={filtered ? reset : create}>
              {filtered ? "Reset Filters" : "New Register"}
            </Button>
          </Stack>
        ))}
      <ConnectionFeedback {...connection} />
      {target?.mode === "edit" && matchingRecord ? (
        <EditRegisterDetails
          record={record.data}
          close={() => setTarget(undefined)}
          saved={editSaved}
          reconcile={() => {
            setTarget({ id: target.id, mode: "review" });
            refresh();
          }}
        />
      ) : (
        target && (
          <Dialog
            open
            fullWidth
            maxWidth="sm"
            onClose={() => setTarget(undefined)}
            aria-labelledby="saved-record-dialog"
          >
            <DialogTitle id="saved-record-dialog">
              {target.mode === "review"
                ? "Review current register"
                : "Edit Register Details"}
            </DialogTitle>
            <DialogContent>
              {!record && <LoadingState message="Loading register details…" />}
              {record && !matchingRecord && (
                <ErrorState
                  message={
                    !record.ok && record.error.code === "REGISTER_NOT_FOUND"
                      ? "This register no longer exists."
                      : "Register details could not be loaded."
                  }
                  retry={{
                    label: "Retry",
                    run: () => setTarget({ ...target }),
                  }}
                />
              )}
              {matchingRecord && target.mode === "review" && (
                <Stack spacing={1}>
                  <Typography>
                    The previous save is unconfirmed. Compare the persisted
                    details with the intended changes before editing again.
                  </Typography>
                  <RegisterDetails record={record.data} />
                </Stack>
              )}
            </DialogContent>
            <DialogActions>
              <Button
                autoFocus
                onClick={() => {
                  setTarget(undefined);
                  if (record && !matchingRecord) refresh();
                }}
              >
                Close
              </Button>
            </DialogActions>
          </Dialog>
        )
      )}
      {deletion && (
        <RegisterDeleteDialog
          key={deletion.id}
          item={deletion}
          close={() => setDeletion(undefined)}
          deleted={() => {
            setDeletion(undefined);
            setNotice("Register deleted.");
            refresh();
          }}
          refresh={() => {
            setDeletion(undefined);
            refresh();
          }}
        />
      )}
    </Stack>
  );
}
