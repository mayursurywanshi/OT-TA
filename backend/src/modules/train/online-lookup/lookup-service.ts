import type { TrainLookupResult } from "../../../../../shared/types/train/online-lookup.js";
import {
  trainLookupRequest,
  trainLookupResult,
} from "../../../../../shared/validations/train/online-lookup.js";
import { lookupError, type TrainLookupProvider } from "./provider.js";

export const lookupServiceDeadlineMs = 25_000;
const activeLimit = 2;
const outstandingLimit = 4;

type Job = {
  result: Promise<TrainLookupResult>;
  retire: (code: "cancelled" | "timeout") => void;
  listeners: number;
};

export function createLookupService(provider: TrainLookupProvider) {
  const jobs = new Map<string, Job>();
  // Includes retired operations until the underlying provider settles.
  const outstanding = new Set<AbortController>();

  return async (
    input: unknown,
    signal: AbortSignal,
  ): Promise<TrainLookupResult> => {
    const request = trainLookupRequest.safeParse(input);
    if (!request.success) return lookupError("invalid-request");
    if (signal.aborted) return lookupError("cancelled");
    const key = request.data.trainNumber + ":" + request.data.originServiceDate;
    let job = jobs.get(key);
    if (!job) {
      if (jobs.size >= activeLimit || outstanding.size >= outstandingLimit)
        return lookupError("busy");

      const controller = new AbortController();
      let finished = false;
      let settle!: (result: TrainLookupResult) => void;
      const created: Job = {
        result: new Promise((resolve) => {
          settle = resolve;
        }),
        retire: (code) => {
          if (finish(lookupError(code))) controller.abort();
        },
        listeners: 0,
      };
      function finish(result: TrainLookupResult) {
        if (finished) return false;
        finished = true;
        clearTimeout(timer);
        if (jobs.get(key) === created) jobs.delete(key);
        settle(result);
        return true;
      }

      // Leave room for a dated request and one optional 12-second fallback.
      const timer = setTimeout(
        () => created.retire("timeout"),
        lookupServiceDeadlineMs,
      );
      jobs.set(key, created);
      outstanding.add(controller);
      void Promise.resolve()
        .then(async () => {
          if (finished) return;
          const response = await provider.lookup(
            request.data,
            controller.signal,
          );
          if (finished) return;
          const value = trainLookupResult.safeParse(response);
          if (
            !value.success ||
            (value.data.kind === "found" &&
              (value.data.trainNumber !== request.data.trainNumber ||
                value.data.originServiceDate !==
                  request.data.originServiceDate))
          ) {
            finish(lookupError("invalid-response"));
          } else finish(value.data);
        })
        .catch(() => finish(lookupError("provider-unavailable")))
        .finally(() => outstanding.delete(controller));
      job = created;
    }

    job.listeners++;
    let cancel: (() => void) | undefined;
    try {
      return await Promise.race([
        job.result,
        new Promise<TrainLookupResult>((resolve) => {
          cancel = () => resolve(lookupError("cancelled"));
          signal.addEventListener("abort", cancel, { once: true });
        }),
      ]);
    } finally {
      if (cancel) signal.removeEventListener("abort", cancel);
      if (--job.listeners === 0) job.retire("cancelled");
    }
  };
}
