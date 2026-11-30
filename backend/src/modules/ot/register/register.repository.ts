import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import type {
  OtRegister,
  RegisterEmployee,
} from "../../../../../shared/types/ot/register.js";
import type { RegisterList } from "../../../../../shared/validations/ot/register.js";
import { transaction } from "../../../database/migrations.js";

type Row = Record<string, SQLOutputValue>;
type Header = {
  from: string;
  month: number | null;
  year: number | null;
  employee: RegisterEmployee;
};

function summary(row: Row) {
  return {
    id: row.id as number,
    period: {
      from: row.period_from as string,
      to: row.period_to as string,
      month: row.register_month as number | null,
      year: row.register_year as number | null,
    },
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

function map(row: Row): OtRegister {
  return {
    ...summary(row),
    employee: {
      name: row.employee_name as string | null,
      designation: row.designation as string | null,
      pfNumber: row.pf_number as string | null,
      accountOrTicketNumber: row.account_or_ticket_number as string | null,
      headquarters: row.headquarters as string | null,
      shedOrYard: row.shed_or_yard as string | null,
    },
  };
}

function values(header: Header) {
  const { employee } = header;
  return [
    header.from,
    header.month,
    header.year,
    employee.name,
    employee.designation,
    employee.pfNumber,
    employee.accountOrTicketNumber,
    employee.headquarters,
    employee.shedOrYard,
  ];
}

export function createRegisterRepository(database: DatabaseSync) {
  return {
    transaction: <T>(work: () => T) => transaction(database, work),
    get(id: number) {
      const row = database
        .prepare("SELECT * FROM ot_registers WHERE id = ?")
        .get(id);
      return row && map(row);
    },
    insert(header: Header) {
      const row = database
        .prepare(
          `
        INSERT INTO ot_registers (period_from, register_month, register_year, employee_name,
          designation, pf_number, account_or_ticket_number, headquarters, shed_or_yard)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *
      `,
        )
        .get(...values(header));
      if (!row) throw new Error("Register insert returned no row.");
      return map(row);
    },
    update(id: number, header: Header, updatedAt: string) {
      const row = database
        .prepare(
          `
        UPDATE ot_registers SET period_from = ?, register_month = ?, register_year = ?,
          employee_name = ?, designation = ?, pf_number = ?, account_or_ticket_number = ?,
          headquarters = ?, shed_or_yard = ?, updated_at = ? WHERE id = ? RETURNING *
      `,
        )
        .get(...values(header), updatedAt, id);
      if (!row) throw new Error("Register update returned no row.");
      return map(row);
    },
    hasDuty(id: number) {
      return (
        database
          .prepare(
            "SELECT 1 FROM ot_duty_entries WHERE register_id = ? LIMIT 1",
          )
          .get(id) !== undefined
      );
    },
    hasDutyOutside(id: number, from: string, to: string) {
      return (
        database
          .prepare(
            `
        SELECT 1 FROM ot_duty_entries WHERE register_id = ? AND duty_date NOT BETWEEN ? AND ?
        UNION ALL
        SELECT 1 FROM ot_duty_rows WHERE register_id = ? AND duty_date NOT BETWEEN ? AND ? LIMIT 1
      `,
          )
          .get(id, from, to, id, from, to) !== undefined
      );
    },
    delete(id: number) {
      database.prepare("DELETE FROM ot_registers WHERE id = ?").run(id);
    },
    list(query: RegisterList) {
      const { page, limit, year, month, fromDate, toDate } = query;
      const yearText =
        year === undefined ? null : String(year).padStart(4, "0");
      const monthText =
        month === undefined ? null : String(month).padStart(2, "0");
      const combined =
        yearText && monthText ? yearText + "-" + monthText : null;
      const where = `
        WHERE ($from IS NULL OR period_to >= $from) AND ($to IS NULL OR period_from <= $to)
        AND ($combined IS NULL OR $combined BETWEEN substr(period_from, 1, 7) AND substr(period_to, 1, 7))
        AND ($year IS NULL OR $year IN (substr(period_from, 1, 4), substr(period_to, 1, 4)))
        AND ($month IS NULL OR $month IN (substr(period_from, 6, 2), substr(period_to, 6, 2)))
      `;
      const params = {
        $from: fromDate ?? null,
        $to: toDate ?? null,
        $combined: combined,
        $year: combined ? null : yearText,
        $month: combined ? null : monthText,
      };
      return transaction(database, () => {
        const total = database
          .prepare("SELECT count(*) AS total FROM ot_registers " + where)
          .get(params)?.total as number;
        const rows = database
          .prepare(
            `
          SELECT id, period_from, period_to, register_month, register_year, employee_name, created_at, updated_at
          FROM ot_registers ${where} ORDER BY period_from DESC, id DESC LIMIT $limit OFFSET $offset
        `,
          )
          .all({ ...params, $limit: limit, $offset: (page - 1) * limit });
        return {
          items: rows.map((row) => ({
            ...summary(row),
            employeeName: row.employee_name as string | null,
          })),
          pagination: {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
          },
        };
      });
    },
  };
}
