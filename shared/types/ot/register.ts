import type { AuditTimestamps, CivilDate } from "./common.js";

export interface RegisterPeriod {
  from: CivilDate;
  to: CivilDate;
  month: number | null;
  year: number | null;
}

export interface RegisterEmployee {
  name: string | null;
  designation: string | null;
  pfNumber: string | null;
  accountOrTicketNumber: string | null;
  headquarters: string | null;
  shedOrYard: string | null;
}

export interface OtRegister extends AuditTimestamps {
  id: number;
  period: RegisterPeriod;
  employee: RegisterEmployee;
}
