import { useEffect, useRef, useState } from "react";
import type {
  TrainLookupRequest,
  TrainLookupResult,
} from "../../../../../shared/types/train/online-lookup.js";
import { trainLookupRequest } from "../../../../../shared/validations/train/online-lookup.js";
import { createOnlineLookupApi } from "../../train/common/online-lookup-api.js";

type Api = ReturnType<typeof createOnlineLookupApi>;
type LookupState = { kind: "loading" } | TrainLookupResult;
let nextRequestId = 0;

export function scheduleTrainLookup(
  api: Api,
  identity: Omit<TrainLookupRequest, "requestId">,
  publish: (value: LookupState) => void,
  delay = 500,
) {
  const request = trainLookupRequest.safeParse({
    ...identity,
    requestId: "train-" + ++nextRequestId,
  });
  if (!request.success) return () => {};
  let active = true;
  let inFlight = false;
  const timer = setTimeout(() => {
    inFlight = true;
    publish({ kind: "loading" });
    void api.lookup(request.data).then((result) => {
      inFlight = false;
      if (active) publish(result);
    });
  }, delay);
  return () => {
    active = false;
    clearTimeout(timer);
    if (inFlight) void api.cancel(request.data.requestId);
  };
}

export function useOnlineTrainLookup(trainNumber: string, date: string) {
  const [bridge] = useState(() =>
    typeof window === "undefined" ? undefined : window.otTa?.onlineTrain,
  );
  const [api] = useState(() => createOnlineLookupApi(bridge));
  const [checkingCapability, setCheckingCapability] = useState(true);
  const [capability, setCapability] = useState({
    available: false,
    configured: false,
  });
  const [credentialBusy, setCredentialBusy] = useState(false);
  const [manualRefreshRequired, setManualRefreshRequired] = useState(false);
  const [version, setVersion] = useState(0);
  const [received, setReceived] = useState<{
    identity: string;
    value: LookupState;
  }>();
  const [dismissed, setDismissed] = useState("");
  const running = useRef<(() => void) | null>(null);
  const mounted = useRef(false);
  const valid = trainLookupRequest.safeParse({
    requestId: "validate",
    trainNumber,
    originServiceDate: date,
  }).success;
  const identity = JSON.stringify([trainNumber, date, version]);
  const result =
    capability.configured &&
    !credentialBusy &&
    dismissed !== identity &&
    received?.identity === identity
      ? received.value
      : undefined;

  useEffect(() => {
    mounted.current = true;
    let active = true;
    void api.capability().then(async (state) => {
      const configured =
        state.available && (await api.credential("credentialStatus"));
      if (active) {
        setCapability({ ...state, configured });
        setCheckingCapability(false);
      }
    });
    return () => {
      active = false;
      mounted.current = false;
    };
  }, [api]);

  useEffect(() => {
    if (
      !valid ||
      !capability.available ||
      !capability.configured ||
      manualRefreshRequired ||
      credentialBusy ||
      dismissed === identity
    )
      return;
    const cancel = scheduleTrainLookup(
      api,
      { trainNumber, originServiceDate: date },
      (value) => setReceived({ identity, value }),
    );
    running.current = cancel;
    return () => {
      cancel();
      running.current = null;
    };
  }, [
    api,
    capability.available,
    capability.configured,
    credentialBusy,
    date,
    dismissed,
    identity,
    manualRefreshRequired,
    trainNumber,
    valid,
  ]);

  async function credential(action: "selectCredential" | "clearCredential") {
    if (!capability.available || credentialBusy) return;
    running.current?.();
    setCredentialBusy(true);
    setReceived(undefined);
    setManualRefreshRequired(
      capability.configured && action === "selectCredential",
    );
    const configured = await api.credential(action);
    if (!mounted.current) return;
    setCapability({ available: true, configured });
    setCredentialBusy(false);
    setVersion((value) => value + 1);
  }

  const retryAfter = api.rateLimit()?.retryAfterSeconds;
  const [, refreshClock] = useState(0);
  useEffect(() => {
    if (!retryAfter) return;
    const timer = setTimeout(
      () => refreshClock((value) => value + 1),
      retryAfter * 1000,
    );
    return () => clearTimeout(timer);
  }, [retryAfter, result]);
  const refreshBlocked =
    !valid ||
    credentialBusy ||
    result?.kind === "loading" ||
    (result?.kind === "error" && result.code === "quota") ||
    !!retryAfter;

  return {
    ...capability,
    hasDesktopBridge: Boolean(bridge),
    checkingCapability,
    retryAfter,
    refreshBlocked,
    manualRefreshRequired,
    credentialBusy,
    valid,
    result,
    identity,
    load: () => void credential("selectCredential"),
    clear: () => void credential("clearCredential"),
    refresh: () => {
      if (refreshBlocked || api.rateLimit()) return;
      running.current?.();
      setManualRefreshRequired(false);
      setVersion((value) => value + 1);
    },
    dismiss: () => setDismissed(identity),
  };
}
