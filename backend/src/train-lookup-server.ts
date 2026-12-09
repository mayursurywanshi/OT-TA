import { Buffer } from "node:buffer";
import { lstat, readFile } from "node:fs/promises";
import Fastify from "fastify";
import { createCredentialSession } from "./electron/ipc/train/online-lookup.credential.js";
import { mockableRailTransport } from "./modules/train/online-lookup/https-transport.js";
import { createLookupService } from "./modules/train/online-lookup/lookup-service.js";
import { registerPrivateTrainLookup } from "./modules/train/online-lookup/private-gateway.js";
import { limitRailRequests } from "./modules/train/online-lookup/rate-limit.js";
import { railCoreProvider } from "./modules/train/online-lookup/railcore-adapter.js";

import { isPrivateGatewayAddress } from "../../shared/validations/train/online-lookup.js";

async function start() {
  const {
    OTTA_GATEWAY_ENTITLEMENT_APPROVED: approved,
    OTTA_GATEWAY_HOST: host,
    OTTA_GATEWAY_PORT: portText,
    OTTA_GATEWAY_TLS_CERT: certificate,
    OTTA_GATEWAY_TLS_KEY: privateKey,
    OTTA_GATEWAY_TOKEN_SHA256: tokenHash,
    OTTA_RAILCORE_KEY_FILE: railCoreKeyFile,
  } = process.env;
  const port = Number(portText ?? "8443");
  if (
    process.versions.node !== "24.24.0" ||
    approved !== "1" ||
    process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0" ||
    !host ||
    !isPrivateGatewayAddress(host) ||
    !Number.isInteger(port) ||
    port < 1024 ||
    port > 65535 ||
    !certificate ||
    !privateKey ||
    !tokenHash ||
    !/^[a-f0-9]{64}$/i.test(tokenHash) ||
    !railCoreKeyFile
  )
    throw new Error("Gateway configuration rejected.");

  for (const path of [railCoreKeyFile, privateKey]) {
    const stat = await lstat(path);
    if (
      !stat.isFile() ||
      stat.nlink !== 1 ||
      (process.platform !== "win32" &&
        (stat.uid !== process.getuid?.() || (stat.mode & 0o777) !== 0o600))
    )
      throw new Error("Unsafe gateway secret file permissions.");
  }
  const credentials = createCredentialSession(async () => railCoreKeyFile);
  await credentials.select();
  const credential = credentials.current();
  if (!credential) throw new Error("Gateway credential unavailable.");

  const app = Fastify({
    logger: false,
    requestTimeout: 10_000,
    connectionTimeout: 30_000,
    https: {
      cert: await readFile(certificate),
      key: await readFile(privateKey),
      minVersion: "TLSv1.3",
    },
  });
  const provider = createLookupService(
    railCoreProvider(
      limitRailRequests(
        mockableRailTransport(fetch, credential.key, (reason) => {
          console.warn("Train lookup diagnostic: railcore/" + reason);
        }),
      ),
    ),
  );
  registerPrivateTrainLookup(
    app,
    {
      lookup: (input, signal) =>
        provider(input, AbortSignal.any([signal, credential.signal])),
    },
    Buffer.from(tokenHash, "hex"),
    credential.key,
  );
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.once(signal, () => {
      credentials.clear();
      void app.close().catch(() => {
        process.exitCode = 1;
      });
    });
  }
  await app.listen({ host, port });
  console.log("OT-TA private train lookup ready.");
}

void start().catch(() => {
  console.error(
    "Private lookup could not start. Check the approved runtime, entitlement, private address, TLS and credential files.",
  );
  process.exitCode = 1;
});
