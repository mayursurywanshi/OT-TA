import { periodFrom } from "../../../../../shared/validations/ot/register.js";

export const employeeFields = {
  employeeName: "Employee Name",
  designation: "Designation",
  pfNumber: "P.F. Number",
  accountOrTicketNumber: "Account / Ticket Number",
  headquarters: "Headquarters",
  shedOrYard: "Shed / Yard",
} as const;

export type RegisterFormValues = Record<
  keyof typeof employeeFields | "periodFrom",
  string
>;

export const emptyRegister: RegisterFormValues = {
  employeeName: "",
  designation: "",
  pfNumber: "",
  accountOrTicketNumber: "",
  headquarters: "",
  shedOrYard: "",
  periodFrom: "",
};

export function previewPeriod(from: string) {
  if (!periodFrom.safeParse(from).success) return null;
  // UTC arithmetic on a civil date avoids local offsets and daylight-saving transitions.
  const end = new Date(from + "T00:00:00Z");
  end.setUTCDate(end.getUTCDate() + 13);
  return {
    to: end.toISOString().slice(0, 10),
    month: Number(from.slice(5, 7)),
    year: Number(from.slice(0, 4)),
  };
}

export function registerInput(values: RegisterFormValues) {
  return {
    periodFrom: values.periodFrom,
    employeeName: values.employeeName.trim() || undefined,
    designation: values.designation.trim() || undefined,
    pfNumber: values.pfNumber.trim() || undefined,
    accountOrTicketNumber: values.accountOrTicketNumber.trim() || undefined,
    headquarters: values.headquarters.trim() || undefined,
    shedOrYard: values.shedOrYard.trim() || undefined,
  };
}

export function definitiveSaveError(code: string): string | undefined {
  switch (code) {
    case "REQUEST_ERROR":
    case "INVALID_REGISTER_PERIOD":
      return "The register was rejected. Check the form and try again.";
    case "REGISTER_CONSTRAINT":
      return "The register could not be created because it conflicts with a database rule.";
    case "DATABASE_BUSY":
      return "The database is busy. Wait a moment and try saving again.";
  }
}
