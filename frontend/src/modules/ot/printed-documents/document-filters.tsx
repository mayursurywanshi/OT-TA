import { useState } from "react";
import { Button, Paper, Stack, TextField, Typography } from "@mui/material";
import type { DocumentFilters as Filters } from "../../../../../shared/types/ipc/printed-documents.js";
import { parseCivilDate } from "../../../utils/civil-format.js";

export function DocumentFilters({
  apply,
  disabled,
}: {
  apply: (value: Filters) => void;
  disabled: boolean;
}) {
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [error, setError] = useState("");
  function submit() {
    const fromIso = from ? parseCivilDate(from) : undefined;
    const toIso = to ? parseCivilDate(to) : undefined;
    if (
      (from && !fromIso) ||
      (to && !toIso) ||
      (fromIso && toIso && fromIso > toIso)
    ) {
      setError("Enter a valid duty period in DD/MM/YYYY order.");
      return;
    }
    setError("");
    apply({ search, from: fromIso ?? undefined, to: toIso ?? undefined });
  }
  return (
    <Paper
      component="section"
      aria-labelledby="document-filters-title"
      variant="outlined"
      sx={{ p: 2 }}
    >
      <Stack spacing={2}>
        <Typography id="document-filters-title" component="h2" variant="h3">
          Filter Documents
        </Typography>
        <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
          <TextField
            label="Search Documents"
            disabled={disabled}
            value={search}
            helperText="Filename, duty period or register ID"
            onChange={(e) => setSearch(e.target.value)}
            slotProps={{ htmlInput: { maxLength: 100 } }}
          />
          <TextField
            label="From Date"
            placeholder="DD/MM/YYYY"
            disabled={disabled}
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
          <TextField
            label="To Date"
            placeholder="DD/MM/YYYY"
            disabled={disabled}
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </Stack>
        {error && <Typography role="alert">{error}</Typography>}
        <Stack direction="row" spacing={1}>
          <Button variant="contained" disabled={disabled} onClick={submit}>
            Apply Filters
          </Button>
          <Button
            disabled={disabled}
            onClick={() => {
              setSearch("");
              setFrom("");
              setTo("");
              setError("");
              apply({});
            }}
          >
            Reset
          </Button>
        </Stack>
      </Stack>
    </Paper>
  );
}
