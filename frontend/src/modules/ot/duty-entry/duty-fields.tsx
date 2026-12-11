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
import { lookupTrainNumber } from "../../../../../shared/validations/train/online-lookup.js";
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
  disabled,
  placeholder,
  value,
  change,
}: {
  label: string;
  dates: string[];
  disabled?: boolean;
  placeholder?: string;
  value: string;
  change: (value: string) => void;
}) {
  return (
    <TextField
      select
      required
      disabled={disabled}
      fullWidth={Boolean(placeholder)}
      label={label}
      slotProps={
        placeholder
          ? {
              inputLabel: { shrink: true },
              select: {
                displayEmpty: true,
                renderValue: () =>
                  value ? formatCivilDate(value) : placeholder,
                sx: {
                  "& .MuiSelect-select": {
                    overflow: "visible",
                    textOverflow: "clip",
                  },
                },
              },
            }
          : undefined
      }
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
  defaultDate = "",
  change,
}: {
  label: string;
  value: string;
  defaultDate?: string;
  change: (value: string) => void;
}) {
  const [date = "", time = ""] = value.split("T");
  const visibleDate = value ? date : defaultDate;
  return (
    <Box sx={fieldGrid}>
      <DateField
        label={`${label} date`}
        value={visibleDate}
        onChange={(date) => change(date || time ? `${date}T${time}` : "")}
      />
      <ClockField
        label={`${label} time`}
        value={time}
        onChange={(event) =>
          change(
            event.target.value ? `${visibleDate}T${event.target.value}` : "",
          )
        }
      />
    </Box>
  );
}

export type LookupOption = {
  key: string;
  title: string;
  from?: string | null;
  to?: string | null;
};
type LookupSearch = (value: string) => Promise<LookupOption[] | null>;

export function LookupField({
  label,
  value,
  search,
  change,
  choose,
  fixed = [],
  display,
  compact = false,
  placeholder,
  disabled = false,
  submitLookup,
  showOptionTitle = true,
}: {
  label: string;
  value: string;
  search: LookupSearch;
  change: (value: string) => void;
  choose: (option: LookupOption) => void;
  fixed?: LookupOption[];
  display?: string;
  compact?: boolean;
  placeholder?: string;
  disabled?: boolean;
  submitLookup?: () => void;
  showOptionTitle?: boolean;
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
        disabled={disabled}
        forcePopupIcon
        openOnFocus
        options={[...fixed, ...(options ?? [])]}
        onKeyDown={(event) => {
          if (
            !submitLookup ||
            event.key !== "Enter" ||
            event.nativeEvent.isComposing
          )
            return;
          event.preventDefault();
          if (lookupTrainNumber.safeParse(value).success) {
            event.defaultMuiPrevented = true;
            submitLookup();
          }
        }}
        getOptionLabel={(option) =>
          typeof option === "string" ? option : option.key
        }
        getOptionKey={(option) =>
          typeof option === "string" ? option : option.key
        }
        filterOptions={(items) => items}
        inputValue={display ?? value}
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
              {option.key}
              {showOptionTitle && option.title ? ` · ${option.title}` : ""}
            </li>
          );
        }}
        renderInput={(params) => (
          <TextField
            {...params}
            label={placeholder ? undefined : label}
            placeholder={placeholder}
            sx={
              placeholder
                ? {
                    "& .MuiInputBase-input::placeholder": {
                      opacity: 1,
                      color: "text.secondary",
                    },
                  }
                : undefined
            }
            slotProps={
              placeholder
                ? {
                    ...params.slotProps,
                    htmlInput: {
                      ...params.slotProps.htmlInput,
                      "aria-label": label,
                    },
                  }
                : params.slotProps
            }
            helperText={
              compact
                ? undefined
                : "Type a code or name to search locally, or enter manually."
            }
          />
        )}
      />
      {!compact && term && (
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
