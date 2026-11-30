import {
  Box,
  IconButton,
  InputAdornment,
  SvgIcon,
  TextField,
} from "@mui/material";
import { useRef } from "react";
import type { ChangeEventHandler, FocusEventHandler, Ref } from "react";

import {
  clockPattern,
  formatCivilDate,
  parseCivilDate,
} from "../../utils/civil-format.js";

type FieldProps = {
  label: string;
  name?: string;
  value: string;
  onChange?: ChangeEventHandler<HTMLInputElement | HTMLTextAreaElement>;
  onBlur?: FocusEventHandler<HTMLInputElement | HTMLTextAreaElement>;
  inputRef?: Ref<HTMLInputElement>;
  readOnly?: boolean;
  required?: boolean;
  disabled?: boolean;
  error?: boolean;
  helperText?: string;
};

type DateFieldProps = Omit<FieldProps, "onChange"> & {
  onChange?: (date: string) => void;
};

export function DateField({
  readOnly,
  onChange,
  value,
  disabled,
  label,
  ...props
}: DateFieldProps) {
  const picker = useRef<HTMLInputElement>(null);
  const display = formatCivilDate(value) || value;
  function openCalendar() {
    try {
      picker.current?.showPicker?.();
    } catch {
      // Keyboard entry is always available if the platform blocks its picker.
    }
  }

  return (
    <Box sx={{ position: "relative", minWidth: 0 }}>
      <TextField
        {...props}
        fullWidth
        label={label}
        disabled={disabled}
        value={display}
        onChange={(event) => {
          const draft = event.target.value.replace(/[^0-9/]/g, "").slice(0, 10);
          onChange?.(parseCivilDate(draft) ?? draft);
        }}
        slotProps={{
          inputLabel: { shrink: true },
          input: {
            readOnly,
            endAdornment: !readOnly && (
              <InputAdornment position="end">
                <IconButton
                  disabled={disabled}
                  aria-label={`Open calendar for ${label}`}
                  onClick={openCalendar}
                  edge="end"
                >
                  <SvgIcon>
                    <path
                      d="M5 4h14v16H5z M5 9h14 M8 2v4 M16 2v4"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    />
                  </SvgIcon>
                </IconButton>
              </InputAdornment>
            ),
          },
          htmlInput: {
            inputMode: "numeric",
            placeholder: readOnly ? undefined : "DD/MM/YYYY",
            maxLength: 10,
            className: "tabular-value",
          },
        }}
      />
      {!readOnly && (
        <Box
          component="input"
          type="date"
          tabIndex={-1}
          aria-hidden="true"
          ref={picker}
          value={formatCivilDate(value) ? value : ""}
          disabled={disabled}
          min="0001-01-01"
          max="9999-12-31"
          onChange={(event) => onChange?.(event.target.value)}
          sx={{
            position: "absolute",
            right: 0,
            bottom: 0,
            width: "1px",
            height: "1px",
            opacity: 0,
            pointerEvents: "none",
          }}
        />
      )}
    </Box>
  );
}

export function ClockField({ readOnly, helperText, ...props }: FieldProps) {
  return (
    <TextField
      {...props}
      type="text"
      helperText={helperText ?? "24-hour time (HH:MM)"}
      slotProps={{
        inputLabel: { shrink: true },
        input: { readOnly },
        htmlInput: {
          pattern: clockPattern,
          placeholder: "HH:MM",
          maxLength: 5,
          className: "tabular-value",
        },
      }}
    />
  );
}
