import type { DatabaseSync } from "node:sqlite";
import type { RegisterEmployee } from "../../../../../shared/types/ot/register.js";
import {
  periodFrom,
  type CreateRegister,
  type RegisterList,
  type UpdateRegister,
} from "../../../../../shared/validations/ot/register.js";
import { RegisterError, registerOperation } from "../common/ot.errors.js";
import { recalculateConnectedDuties } from "../duty-entry/duty.calculation.js";
import { createDutyRepository } from "../duty-entry/duty.repository.js";
import { createRegisterRepository } from "./register.repository.js";

export function deriveRegisterPeriod(from: string) {
  if (!periodFrom.safeParse(from).success)
    throw new RegisterError("INVALID_REGISTER_PERIOD");
  const end = new Date(from + "T00:00:00Z");
  end.setUTCDate(end.getUTCDate() + 13);
  return {
    from,
    to: end.toISOString().slice(0, 10),
    year: Number(from.slice(0, 4)),
    month: Number(from.slice(5, 7)),
  };
}

function employeeFields(
  input: UpdateRegister,
  previous?: RegisterEmployee,
): RegisterEmployee {
  return {
    name:
      input.employeeName === undefined
        ? (previous?.name ?? null)
        : input.employeeName || null,
    designation:
      input.designation === undefined
        ? (previous?.designation ?? null)
        : input.designation || null,
    pfNumber:
      input.pfNumber === undefined
        ? (previous?.pfNumber ?? null)
        : input.pfNumber || null,
    accountOrTicketNumber:
      input.accountOrTicketNumber === undefined
        ? (previous?.accountOrTicketNumber ?? null)
        : input.accountOrTicketNumber || null,
    headquarters:
      input.headquarters === undefined
        ? (previous?.headquarters ?? null)
        : input.headquarters || null,
    shedOrYard:
      input.shedOrYard === undefined
        ? (previous?.shedOrYard ?? null)
        : input.shedOrYard || null,
  };
}

export function createRegisterService(database: DatabaseSync) {
  const repository = createRegisterRepository(database);
  const requireRegister = (id: number) => {
    const register = repository.get(id);
    if (!register) throw new RegisterError("REGISTER_NOT_FOUND");
    return register;
  };
  return {
    create: (input: CreateRegister) =>
      registerOperation(() =>
        repository.insert({
          ...deriveRegisterPeriod(input.periodFrom),
          employee: employeeFields(input),
        }),
      ),
    get: (id: number) => registerOperation(() => requireRegister(id)),
    list: (query: RegisterList) =>
      registerOperation(() => repository.list(query)),
    update: (id: number, input: UpdateRegister) =>
      registerOperation(() =>
        repository.transaction(() => {
          const current = requireRegister(id);
          const period =
            input.periodFrom && input.periodFrom !== current.period.from
              ? deriveRegisterPeriod(input.periodFrom)
              : current.period;
          if (
            period.from !== current.period.from &&
            repository.hasDutyOutside(id, period.from, period.to)
          ) {
            throw new RegisterError("REGISTER_PERIOD_CONFLICT");
          }
          const updatedAt = new Date(
            Math.max(Date.now(), Date.parse(current.updatedAt) + 1),
          ).toISOString();
          const updated = repository.update(
            id,
            { ...period, employee: employeeFields(input, current.employee) },
            updatedAt,
          );
          if (period.from !== current.period.from && repository.hasDuty(id)) {
            const duties = createDutyRepository(database);
            recalculateConnectedDuties(
              duties,
              id,
              duties.list(id).map((entry) => entry.continuousDutyId),
            );
          }
          return updated;
        }),
      ),
    delete: (id: number, confirmed: boolean) =>
      registerOperation(() =>
        repository.transaction(() => {
          requireRegister(id);
          if (!confirmed && repository.hasDuty(id))
            throw new RegisterError("REGISTER_DELETE_CONFIRMATION_REQUIRED");
          const duties = createDutyRepository(database);
          const groups = duties.list(id).map((entry) => entry.continuousDutyId);
          repository.delete(id);
          if (groups.some(Boolean))
            recalculateConnectedDuties(duties, id, groups);
        }),
      ),
  };
}
