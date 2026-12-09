import type {
  TrainLookupErrorCode,
  TrainLookupDiagnostic,
  TrainLookupRequest,
  TrainLookupResult,
} from "../../../../../shared/types/train/online-lookup.js";

export interface TrainLookupProvider {
  lookup(
    request: TrainLookupRequest,
    signal: AbortSignal,
  ): Promise<TrainLookupResult>;
}

export function lookupError(
  code: TrainLookupErrorCode,
  diagnostic?: TrainLookupDiagnostic,
): TrainLookupResult {
  return { kind: "error", code, ...(diagnostic && { diagnostic }) };
}

// Convert Chromium and Node/Undici failures to fixed categories. Never return
// the exception text, URL, headers, or provider response.
export function networkFailure(
  error: unknown,
): TrainLookupDiagnostic["reason"] {
  const codes = [error, error instanceof Error ? error.cause : undefined]
    .filter((value): value is Error => value instanceof Error)
    .flatMap((value) => [
      "code" in value && typeof value.code === "string" ? value.code : "",
      ...Array.from(
        value.message.matchAll(/\bnet::(ERR_[A-Z_]+)\b/g),
        (match) => match[1] ?? "",
      ),
    ]);
  if (
    codes.some((code) =>
      /^(ERR_(CERT_|SSL_|TLS_)|CERT_|UNABLE_TO_(VERIFY|GET)_|SELF_SIGNED_CERT|DEPTH_ZERO_SELF_SIGNED_CERT)/.test(
        code,
      ),
    )
  )
    return "tls";
  if (
    codes.some((code) =>
      [
        "ERR_PROXY_CONNECTION_FAILED",
        "ERR_TUNNEL_CONNECTION_FAILED",
        "ERR_NO_SUPPORTED_PROXIES",
        "ERR_MANDATORY_PROXY_CONFIGURATION_FAILED",
      ].includes(code),
    )
  )
    return "proxy";
  if (
    codes.some((code) =>
      [
        "ERR_NAME_NOT_RESOLVED",
        "ERR_NAME_RESOLUTION_FAILED",
        "ENOTFOUND",
        "EAI_AGAIN",
      ].includes(code),
    )
  )
    return "dns";
  if (
    codes.some((code) =>
      ["ERR_CONNECTION_REFUSED", "ECONNREFUSED"].includes(code),
    )
  )
    return "refused";
  if (
    codes.some((code) =>
      [
        "ERR_TIMED_OUT",
        "ERR_CONNECTION_TIMED_OUT",
        "ETIMEDOUT",
        "UND_ERR_CONNECT_TIMEOUT",
        "UND_ERR_HEADERS_TIMEOUT",
        "UND_ERR_BODY_TIMEOUT",
      ].includes(code),
    )
  )
    return "timeout";
  return "connection";
}
