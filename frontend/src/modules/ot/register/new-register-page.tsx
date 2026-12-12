import {
  Box,
  Button,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useRef, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { createRegisterBody } from "../../../../../shared/validations/ot/register.js";
import { DateField } from "../../../components/common/civil-fields.js";
import { ConfirmationDialog } from "../../../components/common/confirmation-dialog.js";
import { ErrorState, SaveStatus } from "../../../components/common/feedback.js";
import { PageHeading } from "../../../components/common/page-heading.js";
import { ApplicationLayout } from "../../../layouts/application-layout.js";
import { NavigationActions } from "../../../navigation/navigation-actions.js";
import { registerApi } from "./register-api.js";
import {
  definitiveSaveError,
  employeeFields,
  emptyRegister,
  previewPeriod,
  registerInput,
} from "./register-form-data.js";
import type { RegisterFormValues } from "./register-form-data.js";

const grid = {
  display: "grid",
  gap: 2,
  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 22rem), 1fr))",
};

export function NewRegisterPage({
  back,
  home,
  onBrandClick,
  created,
}: {
  back: () => void;
  home: () => void;
  onBrandClick?: () => void;
  created: (id: number) => void;
}) {
  const {
    control,
    register,
    handleSubmit,
    clearErrors,
    setError,
    reset,
    formState: { errors, isDirty },
  } = useForm<RegisterFormValues>({ defaultValues: emptyRegister });
  const start = useWatch({ control, name: "periodFrom" });
  const preview = previewPeriod(start);
  const submitLock = useRef(false);
  const uncertain = useRef(false);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState("");
  const [unknownPeriod, setUnknownPeriod] = useState("");
  const [checking, setChecking] = useState(false);
  const [recovery, setRecovery] = useState("");
  const [pendingLeave, setPendingLeave] = useState<{ run: () => void } | null>(
    null,
  );

  function leave(destination: () => void) {
    if (submitLock.current) return;
    if (isDirty) setPendingLeave({ run: destination });
    else destination();
  }

  async function save(values: RegisterFormValues) {
    if (submitLock.current || uncertain.current) return;
    clearErrors();
    setFailure("");
    const parsed = createRegisterBody.safeParse(registerInput(values));
    if (!parsed.success) {
      const issues = parsed.error.flatten().fieldErrors;
      const fields = [
        ...Object.keys(employeeFields),
        "periodFrom",
      ] as (keyof RegisterFormValues)[];
      const invalid = fields.filter((field) => issues[field]?.length);
      for (const [index, field] of invalid.entries()) {
        const message =
          field === "periodFrom"
            ? "Enter a valid start date in DD/MM/YYYY through 18/12/9999."
            : issues[field]?.[0];
        setError(
          field,
          { type: "validate", message },
          { shouldFocus: index === 0 },
        );
      }
      return;
    }

    submitLock.current = true;
    setSaving(true);
    let confirmed = false;
    try {
      const result = await registerApi.create(parsed.data);
      if (result.ok) {
        confirmed = true;
        reset(values);
        created(result.data.id);
        return;
      }
      const message = definitiveSaveError(result.error.code);
      if (message) {
        setFailure(message);
        return;
      }
    } catch {
      // A lost response can follow a committed write.
    } finally {
      if (!confirmed) {
        setSaving(false);
        submitLock.current = false;
      }
    }
    uncertain.current = true;
    setUnknownPeriod(parsed.data.periodFrom);
    setFailure(
      "The save could not be confirmed. Check for an existing register before starting another creation. This form will not resend the request.",
    );
  }

  async function checkExisting() {
    setChecking(true);
    setRecovery("");
    try {
      const result = await registerApi.list({
        fromDate: unknownPeriod,
        toDate: unknownPeriod,
        limit: "100",
      });
      if (!result.ok) {
        setRecovery(
          "Registers could not be checked. Restore the connection and check again.",
        );
        return;
      }
      const ids = result.data.items
        .filter((item) => item.period.from === unknownPeriod)
        .map((item) => item.id);
      setRecovery(
        ids.length
          ? `Registers starting on this date have IDs ${ids.join(", ")}. Verify the intended record before creating another.`
          : "No matching start date was found in the first 100 results. This check does not confirm that the original save failed.",
      );
    } finally {
      setChecking(false);
    }
  }

  return (
    <ApplicationLayout
      onBrandClick={onBrandClick && (() => leave(onBrandClick))}
      actions={
        <NavigationActions
          back={() => leave(back)}
          home={() => leave(home)}
          disabled={saving}
        />
      }
    >
      <Stack spacing={3} sx={{ maxWidth: "60rem" }}>
        <PageHeading
          title="New OT Register"
          description="Create a fourteen-day overtime duty register."
        />
        <Stack
          component="form"
          noValidate
          spacing={2.5}
          onSubmit={(event) => void handleSubmit(save)(event)}
        >
          <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
            <Stack spacing={2}>
              <Typography component="h2" variant="h3">
                Employee Information
              </Typography>
              <Typography color="text.secondary">
                Employee information is optional. You can save a draft with just
                the start date.
              </Typography>
              <Box sx={grid}>
                {(
                  Object.keys(employeeFields) as (keyof typeof employeeFields)[]
                ).map((name) => {
                  const { ref, ...field } = register(name);
                  return (
                    <TextField
                      key={name}
                      {...field}
                      inputRef={ref}
                      label={employeeFields[name]}
                      disabled={saving || Boolean(unknownPeriod)}
                      error={Boolean(errors[name])}
                      helperText={errors[name]?.message}
                      slotProps={{ htmlInput: { autoComplete: "off" } }}
                    />
                  );
                })}
              </Box>
            </Stack>
          </Paper>
          <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
            <Stack spacing={2}>
              <Typography component="h2" variant="h3">
                Duty Period
              </Typography>
              <Typography color="text.secondary">
                The period includes the start date and the next 13 calendar
                days.
              </Typography>
              <Box sx={grid}>
                <Controller
                  control={control}
                  name="periodFrom"
                  render={({ field: { ref, ...field } }) => (
                    <DateField
                      {...field}
                      inputRef={ref}
                      label="Period From"
                      required
                      disabled={saving || Boolean(unknownPeriod)}
                      error={Boolean(errors.periodFrom)}
                      helperText={errors.periodFrom?.message}
                    />
                  )}
                />
                <DateField
                  label="Period To"
                  value={preview?.to ?? ""}
                  readOnly
                />
                <TextField
                  label="Month"
                  value={preview?.month ?? ""}
                  slotProps={{
                    input: { readOnly: true },
                    inputLabel: { shrink: true },
                  }}
                />
                <TextField
                  label="Year"
                  value={preview?.year ?? ""}
                  slotProps={{
                    input: { readOnly: true },
                    inputLabel: { shrink: true },
                  }}
                />
              </Box>
            </Stack>
          </Paper>
          {failure && <ErrorState message={failure} />}
          {unknownPeriod && (
            <Stack spacing={1} sx={{ alignItems: "start" }}>
              <Button
                variant="outlined"
                loading={checking}
                onClick={() => void checkExisting()}
              >
                Check existing registers
              </Button>
              {recovery && <Typography role="status">{recovery}</Typography>}
            </Stack>
          )}
          <Stack
            direction="row"
            useFlexGap
            spacing={1.5}
            sx={{ alignItems: "center", flexWrap: "wrap" }}
          >
            <Button
              type="submit"
              variant="contained"
              loading={saving}
              disabled={Boolean(unknownPeriod)}
            >
              Save Register
            </Button>
            <Button
              variant="outlined"
              disabled={saving}
              onClick={() => leave(back)}
            >
              Cancel
            </Button>
            {(saving || failure || isDirty) && (
              <SaveStatus
                state={saving ? "saving" : failure ? "failed" : "dirty"}
              />
            )}
          </Stack>
        </Stack>
      </Stack>
      <ConfirmationDialog
        open={Boolean(pendingLeave)}
        title="Discard unsaved changes?"
        message="You have unsaved changes. Leaving this screen will discard them."
        cancelLabel="Continue Editing"
        confirmLabel="Discard Changes"
        destructive
        onCancel={() => setPendingLeave(null)}
        onConfirm={() => {
          const action = pendingLeave?.run;
          setPendingLeave(null);
          action?.();
        }}
      />
    </ApplicationLayout>
  );
}
