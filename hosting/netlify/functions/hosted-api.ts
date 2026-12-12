import { getStore } from "@netlify/blobs";
import pg from "pg";
import { renderInNetlify } from "../backend/chromium-runtime.js";
import { createHostedTrainLookup } from "../backend/train-lookup.js";
import { handleHostedApi } from "../backend/api.js";

export const config = { path: ["/api", "/api/*"] };

let pool: pg.Pool | undefined;
const trainLookup = createHostedTrainLookup(() => ({
  enabled: process.env.OTTA_HOSTED_TRAIN_LOOKUP_ENABLED,
  origin: process.env.OTTA_HOSTED_GATEWAY_URL,
  token: process.env.OTTA_HOSTED_GATEWAY_TOKEN,
}));

export default function handler(
  request: Request,
  context: { user?: { email?: string } },
) {
  return handleHostedApi(
    request,
    context.user,
    {
      origin: process.env.OTTA_HOSTED_ORIGIN,
      email: process.env.OTTA_HOSTED_ALLOWED_NETLIFY_EMAIL,
    },
    {
      trainLookup,
      pool() {
        const connectionString = process.env.NETLIFY_DB_URL;
        if (!connectionString)
          throw Error("Hosted database is not configured.");
        if (!pool) {
          const verifiedUrl = new URL(connectionString);
          verifiedUrl.searchParams.set("sslmode", "verify-full");
          pool = new pg.Pool({
            connectionString: verifiedUrl.href,
            max: 2,
            connectionTimeoutMillis: 5000,
            statement_timeout: 5000,
            lock_timeout: 4000,
          });
          pool.on("error", () =>
            console.error("Hosted database idle connection failed."),
          );
        }
        return pool;
      },
      ...(process.env.OTTA_HOSTED_PDF_ENABLED === "true" && {
        renderPdf: renderInNetlify,
      }),
      blobs: () =>
        getStore({ name: "otta-private-pdfs", consistency: "strong" }),
    },
  );
}
