import { formatCivilDate } from "../../../utils/civil-format.js";
import {
  Autocomplete,
  Box,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useEffect, useState } from "react";
import {
  ClockField,
  DateField,
} from "../../../components/common/civil-fields.js";

import { inRouteClassification } from "../../../../../shared/validations/ot/duty-entry.js";
import { inRouteLabels, type InRouteClassification } from "./duty-form-data.js";

export function InRouteClassificationField({
  value,
  change,
}: {
  value: InRouteClassification;
  change: (value: InRouteClassification) => void;
}) {
  return (
    <TextField
      select
      label="In Route classification"
      value={value}
      helperText="Choose Full Transit Day for a complete transit day, or Partial Day with signing times."
      onChange={(event) => {
        const next = inRouteClassification.safeParse(event.target.value);
        if (next.success) change(next.data);
      }}
    >
      {inRouteClassification.options.map((option) => (
        <MenuItem key={option} value={option}>
          {inRouteLabels[option]}
        </MenuItem>
      ))}
    </TextField>
  );
}

export const fieldGrid = {
  display: "grid",
  gap: 2,
  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 215px), 1fr))",
};

export function DutyDateSelect({
  label,
  dates,
  value,
  change,
}: {
  label: string;
  dates: string[];
  value: string;
  change: (value: string) => void;
}) {
  return (
    <TextField
      select
      required
      label={label}
      value={value}
      onChange={(event) => change(event.target.value)}
    >
      {value && !dates.includes(value) && (
        <MenuItem value={value} disabled>
          {formatCivilDate(value)} (outside period)
        </MenuItem>
      )}
      {dates.map((date) => (
        <MenuItem key={date} value={date}>
          {formatCivilDate(date)}
        </MenuItem>
      ))}
    </TextField>
  );
}

export function CivilDateTime({
  label,
  value,
  change,
}: {
  label: string;
  value: string;
  change: (value: string) => void;
}) {
  const [date = "", time = ""] = value.split("T");
  return (
    <Box sx={fieldGrid}>
      <DateField
        label={`${label} date`}
        value={date}
        onChange={(date) => change(date || time ? `${date}T${time}` : "")}
      />
      <ClockField
        label={`${label} time`}
        value={time}
        onChange={(event) =>
          change(
            `${date}T${event.target.value}` === "T"
              ? ""
              : `${date}T${event.target.value}`,
          )
        }
      />
    </Box>
  );
}

export type LookupOption = { key: string; title: string };
type LookupSearch = (value: string) => Promise<LookupOption[] | null>;

export function LookupField({
  label,
  value,
  search,
  change,
  choose,
}: {
  label: string;
  value: string;
  search: LookupSearch;
  change: (value: string) => void;
  choose: (option: LookupOption) => void;
}) {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<{
    query: string;
    options: LookupOption[] | null;
  }>();
  const term = query.trim();
  useEffect(() => {
    if (!term) return;
    let current = true;
    const timer = setTimeout(() => {
      void search(term).then((options) => {
        if (current) setResult({ query: term, options });
      });
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [search, term]);
  const options = term && result?.query === term ? result.options : undefined;
  return (
    <Stack spacing={0.5}>
      <Autocomplete<LookupOption, false, false, true>
        freeSolo
        options={options ?? []}
        getOptionLabel={(option) =>
          typeof option === "string" ? option : option.key
        }
        getOptionKey={(option) =>
          typeof option === "string" ? option : option.key
        }
        filterOptions={(items) => items}
        inputValue={value}
        onInputChange={(_, input, reason) => {
          if (reason === "input" || reason === "clear") {
            setQuery(input);
            change(input);
          }
        }}
        onChange={(_, candidate) => {
          if (candidate && typeof candidate !== "string") {
            choose(candidate);
            setQuery("");
          }
        }}
        loading={Boolean(term && options === undefined)}
        renderOption={(props, option) => {
          const { key, ...attributes } = props;
          return (
            <li key={key} {...attributes}>
              {option.key} · {option.title}
            </li>
          );
        }}
        renderInput={(params) => (
          <TextField
            {...params}
            label={label}
            helperText="Type a code or name to search locally, or enter manually."
          />
        )}
      />
      {term && (
        <Typography role="status" variant="caption">
          {options === undefined
            ? "Searching local records…"
            : options === null
              ? "Local lookup unavailable. Manual entry is available."
              : !options.length
                ? "No local matches. Manual entry is available."
                : `${options.length} local matches`}
        </Typography>
      )}
    </Stack>
  );
}
