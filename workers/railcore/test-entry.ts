import { cloudflareFetch } from "./cloudflare-fetch.js";
import { createWorker } from "./worker.js";

const testKey = "synthetic_provider_credential";

const intermediateStops = Array.from({ length: 96 }, (_, index) => ({
  stop_type: "INTERMEDIATE",
  station_code: "M" + index,
  station_name: "Synthetic intermediate station " + index,
  scheduled_departure: "2026-12-07T12:00:00+05:30",
  scheduled_arrival: "2026-12-07T11:55:00+05:30",
  actual_departure: "2026-12-07T12:02:00+05:30",
  actual_arrival: "2026-12-07T11:57:00+05:30",
  timing_basis: "reported",
  has_departed: true,
  has_arrived: true,
  is_diverted: false,
}));

const fixtureJson = JSON.stringify({
  success: true,
  data: {
    train_number: "00123",
    train_name: "Synthetic Gateway Express",
    journey_date: "2026-12-07",
    source_station_code: "AAA",
    destination_station_code: "BBB",
    status: "COMPLETED",
    stations: [
      {
        station_code: "AAA",
        station_name: "Synthetic Origin",
        stop_type: "ORIGIN",
        has_departed: true,
        timing_basis: "reported",
        scheduled_departure: "2026-12-07T09:00:00+05:30",
        actual_departure: "2026-12-07T09:05:00+05:30",
      },
      ...intermediateStops,
      {
        station_code: "BBB",
        station_name: "Synthetic Destination",
        stop_type: "DESTINATION",
        has_arrived: true,
        timing_basis: "reported",
        scheduled_arrival: "2026-12-08T21:00:00+05:30",
        actual_arrival: "2026-12-09T00:30:00+05:30",
      },
    ],
  },
});

export default createWorker(
  cloudflareFetch(async (request) => {
    // This entry point has no outbound fetch. Only a fixed, dated fixture is served.
    if (request.headers.get("X-RailCore-Key") !== testKey) {
      return new Response(null, { status: 401 });
    }
    if (
      request.url !==
      "https://ir.railcore.tech/v1/trains/00123/live?date=2026-12-07"
    ) {
      return Response.json(
        { success: false, error: { code: "NOT_FOUND" } },
        { status: 404 },
      );
    }
    return new Response(fixtureJson, {
      headers: { "Content-Type": "application/json" },
    });
  }),
);
