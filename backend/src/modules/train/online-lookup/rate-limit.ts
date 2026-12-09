import type { RailTransport } from "./https-transport.js";

export function limitRailRequests(
  transport: RailTransport,
  now = Date.now,
): RailTransport {
  const attempts: number[] = [];
  let retryAt = 0;
  let quotaExhausted = false;
  return async (endpoint, signal) => {
    if (signal.aborted) return { ok: false, code: "cancelled" };
    if (quotaExhausted) return { ok: false, code: "quota" };
    const time = now();
    while (attempts[0] !== undefined && attempts[0] <= time - 86_400_000)
      attempts.shift();
    const minute = attempts.filter((stamp) => stamp > time - 60_000);
    const next = Math.max(
      retryAt,
      minute.length >= 10 ? minute[0]! + 60_000 : 0,
      attempts.length >= 100 ? attempts[0]! + 86_400_000 : 0,
    );
    if (next > time)
      return {
        ok: false,
        code: "rate-limited",
        retryAfterSeconds: Math.ceil((next - time) / 1000),
      };
    attempts.push(time);
    const result = await transport(endpoint, signal);
    if (!result.ok && result.code === "quota") quotaExhausted = true;
    if (
      !result.ok &&
      (result.retryAfterSeconds !== undefined || result.code === "rate-limited")
    )
      retryAt = Math.max(
        retryAt,
        now() + (result.retryAfterSeconds ?? 60) * 1000,
      );
    return result;
  };
}
