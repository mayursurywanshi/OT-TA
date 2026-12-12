import { expect, test } from "vitest";
import { provisionalJourneyDays } from "./web-provisional-journey.js";

const period = { from: "2026-01-01", to: "2026-01-14" };
const departure = "2026-01-03T10:00";
const scheduledArrival = "2026-01-06T08:00";

test("projects intervening dates and a separate provisional destination date", () => {
  expect(
    provisionalJourneyDays(departure, scheduledArrival, null, period),
  ).toEqual([
    { date: "2026-01-04", destination: false },
    { date: "2026-01-05", destination: false },
    { date: "2026-01-06", destination: true },
  ]);
});

test("leaves verified arrivals and same-day journeys to the existing engine", () => {
  expect(
    provisionalJourneyDays(
      departure,
      scheduledArrival,
      "2026-01-06T08:16",
      period,
    ),
  ).toEqual([]);
  expect(
    provisionalJourneyDays(departure, "2026-01-03T14:00", null, period),
  ).toEqual([]);
});

test("clips provisional rows to the register period without inventing a destination date", () => {
  expect(
    provisionalJourneyDays(departure, scheduledArrival, null, {
      ...period,
      to: "2026-01-04",
    }),
  ).toEqual([{ date: "2026-01-04", destination: false }]);
});
