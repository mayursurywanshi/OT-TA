import { registerListQuery } from "../../../../../shared/validations/ot/register.js";

export const months = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export const emptyFilters = { month: "", year: "", fromDate: "", toDate: "" };
export type RegisterFilters = typeof emptyFilters;
export type SavedRegisterQuery = { filters: RegisterFilters; page: number };

export const initialSavedRegisterQuery: SavedRegisterQuery = {
  filters: emptyFilters,
  page: 1,
};

export function toRegisterQuery(filters: RegisterFilters, page: number) {
  return {
    page: String(page),
    month: filters.month || undefined,
    year: filters.year.trim() || undefined,
    fromDate: filters.fromDate || undefined,
    toDate: filters.toDate || undefined,
  };
}

export function validateFilters(filters: RegisterFilters) {
  const result = registerListQuery.safeParse(toRegisterQuery(filters, 1));
  if (result.success) return "";
  const field = result.error.issues[0]?.path[0];
  switch (field) {
    case "year":
      return "Enter a year from 1 to 9999, or leave it blank for all years.";
    case "fromDate":
    case "toDate":
      return "Enter a valid date in DD/MM/YYYY.";
    case "month":
      return "Choose a month from the list.";
    default:
      return "From Date must be on or before To Date.";
  }
}
