import {
  Button,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useEffect, useState } from "react";
import type { RegisterBridge } from "../../../../../shared/types/ipc/register.js";
import {
  ErrorState,
  LoadingState,
} from "../../../components/common/feedback.js";
import { formatCivilDate } from "../../../utils/civil-format.js";
import { registerApi } from "../register/register-api.js";

type Result = Awaited<ReturnType<RegisterBridge["list"]>>;

export function PreviewRegisterSelector({
  load,
  savedRegisters,
  create,
  loadingId,
}: {
  load: (id: number) => void;
  savedRegisters: () => void;
  create: () => void;
  loadingId?: number;
}) {
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [selection, setSelection] = useState("");
  const [response, setResponse] = useState<{
    page: number;
    revision: number;
    result: Result;
  }>();
  const result =
    response?.page === page && response.revision === revision
      ? response.result
      : undefined;
  const data = result?.ok ? result.data : undefined;
  const selected = data?.items.find((item) => String(item.id) === selection);

  useEffect(() => {
    let active = true;
    void registerApi.list({ page: String(page) }).then((result) => {
      if (!active) return;
      if (result.ok && page > Math.max(1, result.data.pagination.totalPages)) {
        setPage(Math.max(1, result.data.pagination.totalPages));
        return;
      }
      setResponse({ page, revision, result });
    });
    return () => {
      active = false;
    };
  }, [page, revision]);

  function move(to: number) {
    setSelection("");
    setPage(to);
  }

  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Stack spacing={1.5}>
        {!result && <LoadingState message="Loading saved registers…" />}
        {result && !result.ok && (
          <ErrorState
            message="Saved registers could not be loaded."
            retry={{
              label: "Retry register list",
              run: () => setRevision((value) => value + 1),
            }}
          />
        )}
        {data && !data.items.length && (
          <>
            <Typography>No saved OT registers found.</Typography>
            <Stack
              direction="row"
              useFlexGap
              spacing={1}
              sx={{ flexWrap: "wrap" }}
            >
              <Button onClick={create}>New OT Register</Button>
              <Button onClick={savedRegisters}>Saved OT Registers</Button>
            </Stack>
          </>
        )}
        {data && data.items.length > 0 && (
          <>
            <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
              <TextField
                select
                label="Select OT Register"
                value={selected ? selection : ""}
                fullWidth
                slotProps={{
                  inputLabel: { shrink: true },
                  select: { displayEmpty: true },
                }}
                onChange={(event) => setSelection(event.target.value)}
              >
                <MenuItem value="">Choose a register</MenuItem>
                {data.items.map((item) => (
                  <MenuItem key={item.id} value={String(item.id)}>
                    {`${formatCivilDate(item.period.from)} – ${formatCivilDate(item.period.to)}${item.employeeName ? ` · ${item.employeeName}` : ""}`}
                  </MenuItem>
                ))}
              </TextField>
              <Button
                variant="contained"
                disabled={!selected || selected.id === loadingId}
                onClick={() => {
                  if (selected) load(selected.id);
                }}
                sx={{ whiteSpace: "nowrap" }}
              >
                Load Preview
              </Button>
            </Stack>
            <Stack
              direction="row"
              spacing={1}
              useFlexGap
              sx={{ flexWrap: "wrap", alignItems: "center" }}
            >
              <Button disabled={page <= 1} onClick={() => move(page - 1)}>
                Previous Registers
              </Button>
              <Typography role="status">
                Page {data.pagination.page} of {data.pagination.totalPages}
              </Typography>
              <Button
                disabled={page >= data.pagination.totalPages}
                onClick={() => move(page + 1)}
              >
                Next Registers
              </Button>
            </Stack>
          </>
        )}
      </Stack>
    </Paper>
  );
}
