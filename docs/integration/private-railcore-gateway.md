# Private RailCore lookup

OT-TA uses one authenticated HTTPS operation to retrieve a normalized train journey. The RailCore key stays on the Node.js host. The desktop has its own revocable access token, which stays in main-process memory for the current session. The desktop contains no RailCore endpoint or provider credential.

The Fastify listener in `backend/src/train-lookup-server.ts` binds only to loopback or an RFC 1918 IPv4 address. Its only route accepts the existing train number and IST origin-date contract. It checks authentication before input parsing, caps request size, limits concurrency and provider calls, and refuses public addresses, arbitrary destinations and redirects. It returns only the normalized train result. The gateway does not open SQLite or accept employee information. Provider response bodies and secrets are excluded from server logs.

## Deploy on an existing approved host

Before starting the service, verify that the existing RailCore entitlement covers this user's office use through this narrow application service and retention/export of reviewed duty-record values. An HTTP 200 from the live endpoint is evidence of the tested endpoint scope only. Confirm `schedule:read` separately, along with the approved office HTTPS route. Keep the gateway off public ingress. Limit access to the intended Windows client using the existing private network and firewall policy. A private interface alone does not establish the firewall policy. [RailCore API terms](https://railcore.tech/legal/api-terms)

On the existing host, use the verified Node.js **24.24.0**, the existing lockfile and `npm run build:backend`. Launch `node dist/backend/backend/src/train-lookup-server.js` with these deployment settings:

| Setting                             | Value                                                                                                 |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `OTTA_GATEWAY_ENTITLEMENT_APPROVED` | `1` only after the existing entitlement and retention rights are established                          |
| `OTTA_GATEWAY_HOST`                 | Host's approved private IPv4 address                                                                  |
| `OTTA_GATEWAY_PORT`                 | Approved port, default 8443                                                                           |
| `OTTA_GATEWAY_TLS_CERT`             | Certificate chain trusted by the Windows client, with the private IPv4 address in the certificate SAN |
| `OTTA_GATEWAY_TLS_KEY`              | Protected path to the corresponding private key                                                       |
| `OTTA_GATEWAY_TOKEN_SHA256`         | Hex SHA-256 of the session token text without a trailing newline                                      |
| `OTTA_RAILCORE_KEY_FILE`            | Existing protected RailCore credential file on the host, outside the checkout and application package |

Generate the separate token from 32 cryptographically random bytes encoded as unpadded base64url, with an `otta-gateway-` prefix. Store the token on the intended Windows user's account in a protected `.key` or `.txt` file and deliver it over an approved private channel. Keep the digest on the server for authentication. Rotate it if the file is lost or exposed. Protect both server secret files with mode 600 on Unix or equivalent restricted ACLs on Windows.

Set `OTTA_LOOKUP_GATEWAY_ORIGIN` for the Windows application to the approved `https://<private-ip>:<port>` origin. Launch OT-TA normally and use **Load lookup access token for this session** in a train row. Use the separate access-token file there. Enter the IST origin date and train number. No search button is needed. Without the address, token, or usable connection, manual entry remains available.

## Verification and security disposition

The tested Node security build runs the outbound RailCore HTTPS request. The gateway accepts TLS 1.3. The Windows application's new network connection uses Electron's Chromium network stack, so the lookup path does not use the embedded Node TLS or HTTP/2 APIs for transport. Standard certificate verification stays enabled, and the client is disabled when Electron's global certificate-ignore switch is present. This narrows reachability of the relevant Node network defects. It does not clear unrelated embedded runtime or PDF/native component findings. Electron 45.6.1 is used for the gateway integration candidate under the previous test-runtime approval. [Node.js December security release](https://github.com/nodejs/node/releases/tag/v24.24.0) · [Electron security releases](https://releases.electronjs.org/)

A one-request authenticated RailCore evaluation and a separate TLS listener verification are recorded in the gateway test output. Live lookup is still pending in the Windows application. After clearance, use a completed journey with independent actual timestamps. Verify automatic stations, both reported actuals, continuation, signing, Late Memo and duty totals before saving. If an actual is missing, keep it missing until independently confirmed.
