import { useEffect, useState } from "react";
import { getBackendHealth } from "./api.js";

export type ConnectionStatus = "checking" | "connected" | "unavailable";

export function useBackendConnection() {
  const [status, setStatus] = useState<ConnectionStatus>("checking");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(5000),
    ]);
    void getBackendHealth(signal).then(
      () => {
        if (!controller.signal.aborted) setStatus("connected");
      },
      () => {
        if (!controller.signal.aborted) setStatus("unavailable");
      },
    );
    return () => controller.abort();
  }, [attempt]);

  return {
    status,
    retry: () => {
      setStatus("checking");
      setAttempt((previous) => previous + 1);
    },
  };
}
