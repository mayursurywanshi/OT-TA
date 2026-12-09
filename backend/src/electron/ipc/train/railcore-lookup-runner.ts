import { mockableRailTransport } from "../../../modules/train/online-lookup/https-transport.js";
import { createLookupService } from "../../../modules/train/online-lookup/lookup-service.js";
import { limitRailRequests } from "../../../modules/train/online-lookup/rate-limit.js";
import { railCoreProvider } from "../../../modules/train/online-lookup/railcore-adapter.js";
import type { RunLookup } from "./online-lookup.ipc.js";

export function createRailCoreLookupRunner(fetcher: typeof fetch): RunLookup {
  const sessions = new WeakMap<
    AbortSignal,
    ReturnType<typeof createLookupService>
  >();

  return (input, requestSignal, key, credentialLifetime) => {
    let lookup = sessions.get(credentialLifetime);
    if (!lookup) {
      lookup = createLookupService(
        railCoreProvider(
          limitRailRequests(mockableRailTransport(fetcher, key)),
        ),
      );
      sessions.set(credentialLifetime, lookup);
      credentialLifetime.addEventListener(
        "abort",
        () => sessions.delete(credentialLifetime),
        { once: true },
      );
    }
    return lookup(input, requestSignal);
  };
}
