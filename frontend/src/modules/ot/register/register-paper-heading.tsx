import { Box } from "@mui/material";
import type { OtRegister } from "../../../../../shared/types/ot/register.js";
import { formatCivilDate } from "../../../utils/civil-format.js";

function PaperField({
  label,
  value,
  accessibleLabel,
  underline = true,
  bold = false,
}: {
  label: string;
  value: string | null | undefined;
  accessibleLabel?: string;
  underline?: boolean;
  bold?: boolean;
}) {
  return (
    <Box
      component="span"
      aria-label={
        accessibleLabel ? `${accessibleLabel}: ${value ?? ""}` : undefined
      }
      sx={{ display: "flex", alignItems: "baseline", gap: 0.5, minWidth: 0 }}
    >
      <Box
        component="span"
        sx={{ flexShrink: 0, ...(bold && !underline && { fontWeight: 700 }) }}
      >
        {label}
      </Box>
      <Box
        component="span"
        sx={{
          flex: 1,
          borderBottom: underline ? "1px solid" : 0,
          paddingBottom: underline ? 0 : "1px",
          minWidth: 0,
          minHeight: "1.15em",
          overflowWrap: "anywhere",
          fontWeight: bold ? 700 : 400,
        }}
      >
        {value}
      </Box>
    </Box>
  );
}

export function RegisterPaperHeading({ record }: { record: OtRegister }) {
  const { employee, period } = record;
  const month =
    period.month == null
      ? ""
      : new Intl.DateTimeFormat("en-GB", {
          month: "long",
          timeZone: "UTC",
        }).format(Date.UTC(2000, period.month - 1, 1));
  return (
    <Box
      component="header"
      aria-labelledby="railway-register-title"
      sx={{
        px: 0.5,
        pt: 0.5,
        pb: 0.5,
        bgcolor: "background.paper",
        color: "text.primary",
        fontSize: "0.9375rem",
        lineHeight: 1.25,
        fontWeight: 600,
        minWidth: 0,
      }}
    >
      <Box
        sx={{
          display: "grid",
          columnGap: 1,
          alignItems: "start",
          gridTemplateColumns: "27% 30% 21% minmax(0, 1fr)",
        }}
      >
        <Box
          sx={{
            gridColumn: "2 / span 2",
            display: "flex",
            gap: 2,
            whiteSpace: "nowrap",
          }}
        >
          <PaperField
            label="Period"
            accessibleLabel="Period From"
            value={formatCivilDate(period.from)}
            underline={false}
            bold
          />
          <PaperField
            label="To"
            accessibleLabel="Period To"
            value={formatCivilDate(period.to)}
            underline={false}
            bold
          />
        </Box>
        <Box sx={{ gridColumn: 2, gridRow: 2, pl: "6%" }}>
          <PaperField
            label="P.F."
            accessibleLabel="PF No."
            value={employee.pfNumber}
            underline={false}
            bold
          />
        </Box>
        <Box sx={{ gridColumn: 1, gridRow: 3, pl: "15%" }}>S. C. Rly.</Box>
        <Box
          sx={{
            gridColumn: 4,
            gridRow: "2 / span 2",
            textAlign: "right",
            fontSize: "0.875rem",
          }}
        >
          G.R. 9/C
          <br /> and T. 432-B
        </Box>
      </Box>
      <Box
        component="h2"
        id="railway-register-title"
        sx={{
          textAlign: "center",
          fontSize: "1rem",
          lineHeight: 1.25,
          my: 0.75,
        }}
      >
        RUNNING STAFF HOURS OF DUTY REGISTER FOR THE MONTH OF{" "}
        <Box component="span" sx={{ borderBottom: "1px solid", px: 0.5 }}>
          {month}
        </Box>{" "}
        {period.year}
      </Box>
      <Box
        sx={{
          display: "grid",
          alignItems: "start",
          columnGap: 0.75,
          gridTemplateColumns: "1.18fr 0.95fr 1.05fr 0.95fr 0.87fr",
        }}
      >
        <PaperField label="Name" value={employee.name} bold />
        <PaperField label="Designation:" value={employee.designation} bold />
        <PaperField
          label="A/c or Ticket No.:"
          value={employee.accountOrTicketNumber}
        />
        <PaperField label="Headquarters:" value={employee.headquarters} bold />
        <PaperField label="Shed/Yard:" value={employee.shedOrYard} />
      </Box>
    </Box>
  );
}
