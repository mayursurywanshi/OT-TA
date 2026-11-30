import { formatCivilDate } from "../../../utils/civil-format.js";
import { Box, Paper, TextField, Typography } from "@mui/material";
import { Controller, useForm, useWatch } from "react-hook-form";
import type { OtRegister } from "../../../../../shared/types/ot/register.js";
import { updateRegisterBody } from "../../../../../shared/validations/ot/register.js";
import { DateField } from "../../../components/common/civil-fields.js";
import { fieldGrid } from "../duty-entry/duty-fields.js";
import { RegisterEditDialog } from "./register-edit-dialog.js";
import {
  employeeFields,
  emptyRegister,
  previewPeriod,
  registerInput,
} from "./register-form-data.js";
import type { RegisterFormValues } from "./register-form-data.js";
import { useRegisterMutation } from "./register-mutation.js";
import { registerApi } from "./register-api.js";

const keys = Object.keys(employeeFields) as (keyof typeof employeeFields)[];

function details(record: OtRegister): RegisterFormValues {
  return {
    ...emptyRegister,
    periodFrom: record.period.from,
    employeeName: record.employee.name ?? "",
    designation: record.employee.designation ?? "",
    pfNumber: record.employee.pfNumber ?? "",
    accountOrTicketNumber: record.employee.accountOrTicketNumber ?? "",
    headquarters: record.employee.headquarters ?? "",
    shedOrYard: record.employee.shedOrYard ?? "",
  };
}

export function RegisterDetails({ record }: { record: OtRegister }) {
  const values = details(record);
  const fields = {
    ...Object.fromEntries(
      keys.map((key) => [employeeFields[key], values[key]]),
    ),
    "Period From": formatCivilDate(record.period.from),
    "Period To": formatCivilDate(record.period.to),
    Month: record.period.month,
    Year: record.period.year,
  };
  return (
    <Paper variant="outlined" sx={{ p: 2.5 }}>
      <Typography component="h2" variant="h3">
        Register ID {record.id}
      </Typography>
      <Box component="dl" sx={{ ...fieldGrid, mb: 0 }}>
        {Object.entries(fields).map(([label, value]) => (
          <Box key={label} sx={{ minWidth: 0 }}>
            <Typography component="dt" variant="body2" color="text.secondary">
              {label}
            </Typography>
            <Typography component="dd" sx={{ m: 0, overflowWrap: "anywhere" }}>
              {value === "" || value == null ? "—" : value}
            </Typography>
          </Box>
        ))}
      </Box>
    </Paper>
  );
}

export function EditRegisterDetails({
  record,
  close,
  saved,
  reconcile,
}: {
  record: OtRegister;
  close: () => void;
  saved: (record: OtRegister) => void;
  reconcile: () => void;
}) {
  const initial = details(record);
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors, dirtyFields, isDirty },
  } = useForm<RegisterFormValues>({ defaultValues: initial });
  const period = previewPeriod(useWatch({ control, name: "periodFrom" }));
  const mutation = useRegisterMutation();
  function submit(values: RegisterFormValues) {
    const normalized = registerInput(values);
    const patch = Object.fromEntries(
      [...keys, "periodFrom" as const]
        .filter((key) => dirtyFields[key])
        .map((key) => [key, normalized[key] ?? null]),
    );
    const input = updateRegisterBody.safeParse(patch);
    if (!input.success) {
      const issues = input.error.flatten().fieldErrors;
      for (const key of [...keys, "periodFrom" as const]) {
        const message = issues[key]?.[0];
        if (message)
          setError(key, {
            type: "validate",
            message:
              key === "periodFrom"
                ? "Enter a valid register start date in DD/MM/YYYY."
                : message,
          });
      }
      return;
    }
    void mutation.submit(
      () => registerApi.update(record.id, input.data),
      saved,
    );
  }

  return (
    <RegisterEditDialog
      title="Edit Register Details"
      dirty={isDirty}
      mutation={mutation}
      onSubmit={(event) => void handleSubmit(submit)(event)}
      close={close}
      reconcile={reconcile}
    >
      <Box sx={fieldGrid}>
        {keys.map((key) => {
          const { ref, ...field } = register(key);
          return (
            <TextField
              key={key}
              {...field}
              inputRef={ref}
              label={employeeFields[key]}
              error={Boolean(errors[key])}
              helperText={errors[key]?.message}
              slotProps={{ htmlInput: { autoComplete: "off" } }}
            />
          );
        })}
        <Controller
          name="periodFrom"
          control={control}
          render={({ field: { ref, ...field } }) => (
            <DateField
              {...field}
              inputRef={ref}
              label="Period From"
              required
              error={Boolean(errors.periodFrom)}
              helperText={errors.periodFrom?.message}
            />
          )}
        />
        <DateField label="Period To" value={period?.to ?? ""} readOnly />
        <TextField
          label="Month"
          value={period?.month ?? ""}
          slotProps={{
            input: { readOnly: true },
            inputLabel: { shrink: true },
          }}
        />
        <TextField
          label="Year"
          value={period?.year ?? ""}
          slotProps={{
            input: { readOnly: true },
            inputLabel: { shrink: true },
          }}
        />
      </Box>
    </RegisterEditDialog>
  );
}
