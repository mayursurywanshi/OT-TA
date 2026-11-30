import { dutyDate } from "../../../shared/validations/ot/duty-entry.js";

export const clockPattern = "(?:[01][0-9]|2[0-3]):[0-5][0-9]";
const clock = new RegExp(`^${clockPattern}$`);

export function formatCivilDate(value: string | null | undefined) {
  if (!value || !dutyDate.safeParse(value).success) return "";
  return `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}`;
}

export function parseCivilDate(value: string) {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (!match) return null;
  const iso = `${match[3]}-${match[2]}-${match[1]}`;
  return dutyDate.safeParse(iso).success ? iso : null;
}

export function formatClock(value: string | null | undefined) {
  const time = value?.split("T").at(-1) ?? "";
  return clock.test(time) ? time : "";
}

export function formatCivilDateTime(value: string) {
  const [date = ""] = value.split("T");
  return [formatCivilDate(date), formatClock(value)].filter(Boolean).join(" ");
}

export function formatDuration(minutes: number | null | undefined) {
  if (minutes == null) return "";
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

export function parseDuration(value: string) {
  const input = value.trim();
  if (!input) return null;
  const parts = /^(\d+):([0-5]\d)$/.exec(input);
  if (!parts) return Number.NaN;
  const total = Number(parts[1]) * 60 + Number(parts[2]);
  return Number.isSafeInteger(total) ? total : Number.NaN;
}
