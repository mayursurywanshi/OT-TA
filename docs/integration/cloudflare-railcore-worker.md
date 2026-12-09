# Cloudflare-hosted RailCore evaluation

The Worker in `workers/railcore/index.ts` reuses the RailCore Live/Schedule adapter and the existing lookup contract. It accepts one fixed POST request containing the train number and IST origin date. The RailCore key is a Worker secret. OT-TA sends a separate session token, and the Worker compares its SHA-256 digest in constant time. Responses are bounded, schema-checked, redacted by omission, and marked `no-store`. The Worker does not log requests or hold duty records. It preserves the distinction between reported and estimated times. OT-TA continues to calculate duty rows, Late Memo and hours using the existing engine.

## Production readiness

On 9 December 2026, the owner verified the existing OT-TA key is active on RailCore Free, with 500 requests per month and 478 remaining at inspection. Enabled scopes are `stations:read`, `trains:read`, `schedule:read`, `live:read`, `journeys:read` and `fares:read`. Any IP is allowed and HMAC is off. The existing Worker uses the Live and Schedule scopes with header-key authentication. Keep the existing key and its permissions.

RailCore Free permits evaluation and personal projects. The intended office workflow still needs an entitlement that permits that use under the current terms. The terms provide an exception for retained API data forming part of a user's own activity record and permit exporting their own results. Confirm that these provisions cover the intended duty records and PDFs and that the authenticated hosted application is within permitted use. [RailCore API terms](https://railcore.tech/legal/api-terms)

Node.js 24.24.0 is prepared for the build. Electron 45.7.0 is published with component backports and still embeds Node.js 24.23.0. It passed the restricted Windows evaluation, while Windows PDFium, printing and applicable December Node security coverage remain open for production. Hosted lookup uses Chromium networking. Windows release clearance remains pending a supported stable Electron with the applicable December Node patches or documented backports, and completion of the native-component applicability review. [Electron releases](https://releases.electronjs.org/) · [Node.js 24.24.0 security release](https://nodejs.org/en/blog/release/v24.24.0)

## Consolidated activation after approval

Use the existing conditional authorization for secret provisioning, enabling the production route and Windows x64 packaging only after entitlement and runtime clearance are documented. Run the following from the repository root in the authenticated Wrangler 4.172.1 shell with Node.js 24.24.0 available. First check `wrangler whoami` and `wrangler deployments list --config workers/railcore/wrangler.toml`. For first deployment, the expected result of the latter is that the Worker does not exist. Stop on an unexpected existing deployment or account.

Provision the production Worker while its route and lookup remain disabled. Keep the separate application session token outside the repository and installer, and send only its digest to Cloudflare. Use the existing provider key file as standard input after approval.

```bash
(
  set -e
  set +x
  umask 077
  cfg=workers/railcore/wrangler.toml
  key_file="$HOME/.otta-secrets/railcore.key"
  test -f "$key_file" && test ! -L "$key_file" && test -O "$key_file" &&
    test -r "$key_file" && test -s "$key_file" &&
    test "$(stat -f '%Lp' "$key_file")" = 600 || exit 1
  mkdir "$HOME/.otta-secrets/cloudflare-production"
  token_file="$HOME/.otta-secrets/cloudflare-production/client.key"
  node -e 'const fs = require("node:fs"); const {randomBytes} = require("node:crypto"); fs.writeFileSync(process.argv[1], "otta-gateway-" + randomBytes(32).toString("base64url"), {flag:"wx",mode:0o600});' "$token_file"
  wrangler deploy --config "$cfg" --autoconfig=false
  wrangler secret put OTTA_GATEWAY_TOKEN_SHA256 --config "$cfg" < <(shasum -a 256 "$token_file" | cut -d ' ' -f 1)
  wrangler secret put RAILCORE_API_KEY --config "$cfg" < "$key_file"
  wrangler secret list --config "$cfg"
)
```

Verify that the list shows both secret names. Then create a temporary deployment configuration beside the original so relative paths still resolve. This preserves the repository default. The production name remains `otta-railcore` and preview URLs stay disabled.

```bash
(
  set -e
  umask 077
  cfg=workers/railcore/wrangler.toml
  active_cfg=$(mktemp workers/railcore/.wrangler-production.XXXXXX)
  trap 'rm -f "$active_cfg"' EXIT
  sed -e 's/^workers_dev = false$/workers_dev = true/' \
    -e 's/^OTTA_LOOKUP_APPROVED = "0"$/OTTA_LOOKUP_APPROVED = "1"/' \
    "$cfg" > "$active_cfg"
  mv "$active_cfg" "$active_cfg.toml"
  active_cfg="$active_cfg.toml"
  grep -qx 'workers_dev = true' "$active_cfg"
  grep -qx 'preview_urls = false' "$active_cfg"
  grep -qx 'OTTA_LOOKUP_APPROVED = "1"' "$active_cfg"
  wrangler deploy --config "$active_cfg" --autoconfig=false
)
```

Verify that Wrangler reports `https://otta-railcore.ot-ta.workers.dev` and that an unauthenticated POST returns 401 before using the production integration. The following launcher template belongs beside the final `win-unpacked` folder after clearance. It provides one double-click startup with the public endpoint preconfigured, independent of the MacBook and without per-launch terminal commands or endpoint entry.

```bat
@echo off
setlocal
set "OTTA_HOSTED_LOOKUP_GATEWAY_ORIGIN=https://otta-railcore.ot-ta.workers.dev"
set "OTTA_LOOKUP_GATEWAY_ORIGIN="
set "PORTABLE_EXECUTABLE_DIR="
set "NODE_OPTIONS="
set "ELECTRON_RUN_AS_NODE="
start "" /wait "%~dp0win-unpacked\OT-TA.exe"
exit /b %ERRORLEVEL%
```

Provision the separate gateway access token privately once. The existing picker loads that token for the current app session and clears it at exit. Reopening the application still requires selecting that token if lookup is needed. The launcher stores no credential. Unattended authentication across restarts would require a separately approved secure Windows credential design.

The eight HP live evaluation checks have already passed on the Electron 45.7.0 candidate. Use its evidence for the unchanged workflows and verify only changes in the final approved build. Recheck public-route authentication without consuming RailCore requests. Use the documented Cloudflare CPU policy and manual fallback. To disable lookup and its route, deploy the original `workers/railcore/wrangler.toml` with `--autoconfig=false`. [Cloudflare Secrets](https://developers.cloudflare.com/workers/configuration/secrets/) · [workers.dev routing](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/)

Expected hosting cost is $0 within the Free plan. Current limits are 100,000 incoming requests per day, 10 ms CPU per invocation, 128 MB memory and 50 external subrequests per invocation. A duty lookup makes one upstream request, with at most one schedule fallback. The configured approximate limit is six upstream calls per minute per Cloudflare location. It is not a global quota or a substitute for the provider's limits. Neither a database nor paid Cloudflare services are configured. A publicly reachable Worker can still consume Free requests on denied traffic. Keep production release and Electron runtime approval separate from technical compatibility. [Cloudflare limits](https://developers.cloudflare.com/workers/platform/limits/) · [Cloudflare pricing](https://developers.cloudflare.com/workers/platform/pricing/) · [Rate limiting](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)
