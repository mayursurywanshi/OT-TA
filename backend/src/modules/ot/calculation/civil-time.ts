import { dutyDate } from "../../../../../shared/validations/ot/duty-entry.js";

const minutesPerDay = 1_440;
const maxYear = 9_999;
const monthLengths = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function requireInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value))
    throw new RangeError(`${label} must be a safe integer.`);
}

export function isLeapYear(year: number): boolean {
  if (!Number.isInteger(year) || year < 1 || year > maxYear)
    throw new RangeError("Year must be within 0001–9999.");
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

export function daysInMonth(year: number, month: number): number {
  const leap = isLeapYear(year);
  if (!Number.isInteger(month) || month < 1 || month > 12)
    throw new RangeError("Month must be within 1–12.");
  return month === 2 && leap ? 29 : monthLengths[month - 1]!;
}

export function isCivilDate(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length === 10 &&
    dutyDate.safeParse(value).success
  );
}

export function isCivilTime(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length === 5 &&
    /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)
  );
}

export function isCivilDateTime(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length === 16 &&
    value[10] === "T" &&
    isCivilDate(value.slice(0, 10)) &&
    isCivilTime(value.slice(11))
  );
}

// Number of whole days before January 1 in the proleptic Gregorian calendar.
function daysBeforeYear(year: number): number {
  const previous = year - 1;
  return (
    previous * 365 +
    Math.floor(previous / 4) -
    Math.floor(previous / 100) +
    Math.floor(previous / 400)
  );
}

function dayCoordinate(date: string): number {
  if (!isCivilDate(date)) throw new RangeError("Invalid civil date.");
  const [year, month, day] = date.split("-").map(Number) as [
    number,
    number,
    number,
  ];
  let coordinate = daysBeforeYear(year) + day - 1;
  for (let m = 1; m < month; m++) coordinate += daysInMonth(year, m);
  return coordinate;
}

const totalDays = daysBeforeYear(maxYear + 1);

function civilDateFromDay(day: number): string {
  if (day < 0 || day >= totalDays)
    throw new RangeError("Civil calendar overflow.");

  let lower = 1;
  let upper = maxYear + 1;
  while (upper - lower > 1) {
    const middle = Math.floor((lower + upper) / 2);
    if (daysBeforeYear(middle) <= day) lower = middle;
    else upper = middle;
  }

  let month = 1;
  let dayOfMonth = day - daysBeforeYear(lower) + 1;
  while (dayOfMonth > daysInMonth(lower, month)) {
    dayOfMonth -= daysInMonth(lower, month);
    month++;
  }
  return [
    String(lower).padStart(4, "0"),
    String(month).padStart(2, "0"),
    String(dayOfMonth).padStart(2, "0"),
  ].join("-");
}

export function toCivilMinutes(value: string): number {
  if (!isCivilDateTime(value)) throw new RangeError("Invalid civil datetime.");
  return (
    dayCoordinate(value.slice(0, 10)) * minutesPerDay +
    Number(value.slice(11, 13)) * 60 +
    Number(value.slice(14))
  );
}

export function fromCivilMinutes(coordinate: number): string {
  requireInteger(coordinate, "Civil-minute coordinate");
  if (coordinate < 0 || coordinate >= totalDays * minutesPerDay)
    throw new RangeError("Civil calendar overflow.");

  const day = Math.floor(coordinate / minutesPerDay);
  const { hours, minutes } = splitDurationMinutes(coordinate % minutesPerDay);
  return `${civilDateFromDay(day)}T${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

export function addCivilMinutes(value: string, minutes: number): string {
  requireInteger(minutes, "Minute offset");
  return fromCivilMinutes(toCivilMinutes(value) + minutes);
}

export function subtractCivilMinutes(value: string, minutes: number): string {
  requireInteger(minutes, "Minute offset");
  return addCivilMinutes(value, -minutes);
}

export function signedCivilMinutes(
  value: string | null,
  reference: string | null,
): number | null {
  const target = value === null ? null : toCivilMinutes(value);
  const origin = reference === null ? null : toCivilMinutes(reference);
  return target === null || origin === null ? null : target - origin;
}

export function elapsedCivilMinutes(
  start: string | null,
  end: string | null,
): number | null {
  const elapsed = signedCivilMinutes(end, start);
  if (elapsed !== null && elapsed < 0)
    throw new RangeError("Civil interval runs backwards.");
  return elapsed;
}

export function addCalendarDays(date: string, days: number): string {
  requireInteger(days, "Calendar-day offset");
  return civilDateFromDay(dayCoordinate(date) + days);
}

export function compareCivilDates(left: string, right: string): -1 | 0 | 1 {
  const difference = dayCoordinate(left) - dayCoordinate(right);
  return difference < 0 ? -1 : difference > 0 ? 1 : 0;
}

export function isMidnight(value: string): boolean {
  return toCivilMinutes(value) % minutesPerDay === 0;
}

export function nextMidnight(value: string): string {
  const day = Math.floor(toCivilMinutes(value) / minutesPerDay);
  return fromCivilMinutes((day + 1) * minutesPerDay);
}

export function toDurationMinutes(hours: number, minutes: number): number {
  requireInteger(hours, "Duration hours");
  requireInteger(minutes, "Duration minute component");
  if (hours < 0 || minutes < 0 || minutes > 59)
    throw new RangeError(
      "Duration requires nonnegative hours and a minute component of 0–59.",
    );
  const duration = hours * 60 + minutes;
  requireInteger(duration, "Total duration");
  return duration;
}

export function splitDurationMinutes(total: number): {
  hours: number;
  minutes: number;
} {
  requireInteger(total, "Total duration");
  if (total < 0) throw new RangeError("Duration cannot be negative.");
  return { hours: Math.floor(total / 60), minutes: total % 60 };
}
