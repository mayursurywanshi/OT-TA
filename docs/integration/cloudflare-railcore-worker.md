# Cloudflare-hosted RailCore evaluation

The Worker in `workers/railcore/index.ts` reuses the RailCore Live/Schedule adapter and the existing lookup contract. It accepts one fixed POST request containing the train number and IST origin date. The RailCore key is a Worker secret. OT-TA sends a separate session token, and the Worker compares its SHA-256 digest in constant time. Responses are bounded, schema-checked, redacted by omission, and marked `no-store`. The Worker does not log requests or hold duty records. It preserves the distinction between reported and estimated times. OT-TA continues to calculate duty rows, Late Memo and hours using the existing engine.

## Production readiness

OT-TA is the private, non-commercial personal project described in [AGENTS.md](../../AGENTS.md). It has one user, the owner's father, and no sales, advertising, monetization, commercial distribution, shared service or subscription. Automatic real train timings are required for final delivery. The owner confirmed revocation of the exposed evaluation key. Do not repeat revocation or reuse that key.

OT-TA requests one dated journey at a time and does not maintain a provider-response cache or a railway dataset. Worker responses use `no-store`. The lookup shows the retrieval timestamp in IST, labels completed journeys as historical, and prevents automatic application when RailCore explicitly marks a report stale. The provider's cache limits are 24 hours for live data and 30 days for reference data. Saved selected values are attached to personal duty records under the own-activity exception where applicable. A retrieval timestamp is the app's receipt time, separate from the time a train was reported.

On 9 December 2026, the owner verified the existing OT-TA key is active on RailCore Free, with 500 requests per month and 478 remaining at inspection. Enabled scopes are `stations:read`, `trains:read`, `schedule:read`, `live:read`, `journeys:read` and `fares:read`. Any IP is allowed and HMAC is off. The existing Worker uses the Live and Schedule scopes with header-key authentication. This records the historical evaluation permissions. The exposed evaluation key is excluded from production and should be revoked now.

Retain the existing RailCore account and Free plan. If the father is the existing account holder, his exclusive use does not raise the other-user concern. If someone else holds the existing account, the father triggering live lookups through the Worker falls under the Section 4 restriction unless the applicable account terms authorize the arrangement. Keeping the key server-side does not change who triggers the lookup. Section 2 permits personal projects and evaluation on Free and excludes commercial products and services run for a business. A privately developed, unpaid tool for recording his own duties supports the personal-project interpretation. The terms do not establish whether recurring railway employment records qualify. Sections 3 and 4 support retention of selected values as part of his own activity record and his own-result PDF exports under their stated conditions. This does not establish an unlimited archive or permission for other users to call through his key. Section 11 treats RailCore data as informational, so official timings must be independently verified when used for official records. [RailCore API terms](https://railcore.tech/legal/api-terms)

Node.js 24.24.0 is prepared for the build. Electron 45.7.0 is published with component backports and still embeds Node.js 24.23.0. It passed the restricted Windows evaluation, while Windows PDFium, printing and applicable December Node security coverage remain open for production. Hosted lookup uses Chromium networking. Windows release clearance remains pending a supported stable Electron with the applicable December Node patches or documented backports, and completion of the native-component applicability review. [Electron releases](https://releases.electronjs.org/) · [Node.js 24.24.0 security release](https://nodejs.org/en/blog/release/v24.24.0)

## Revoke and securely replace the exposed key

1. The owner confirmed the old key has been revoked. Proceed to replacement only after the intended use is permitted.
2. In the existing account, open **Dashboard → Developer → API keys** and create a dedicated replacement with only `live:read` and `schedule:read`. Keep the free plan and current header-key authentication. Do not create extra accounts or keys to increase quota. Save the one-time plaintext directly into the account holder's private password manager.
3. If a file is needed for approved Cloudflare provisioning, use a local terminal with the following masked prompt. Keep the old revoked key separate. The new file is created outside the repository with permission 600, and an existing file is never overwritten.

```bash
(
  set +x
  set -C
  umask 077
  dir="$HOME/.otta-secrets"
  mkdir -p "$dir" || exit 1
  test ! -L "$dir" && test -O "$dir" || exit 1
  chmod 700 "$dir" || exit 1
  printf 'Paste the replacement RailCore key, then press Enter: ' >&2
  IFS= read -r -s key || exit 1
  printf '\n' >&2
  test -n "$key" || exit 1
  printf '%s\n' "$key" > "$dir/railcore-production.key" || exit 1
  unset key
  stat -f 'Replacement file permissions: %Lp' "$dir/railcore-production.key"
)
```

Never paste the replacement into chat, the repository, the USB package or the Windows launcher. The launcher only uses the distinct gateway session token selected in the app. [RailCore key management](https://railcore.tech/docs/authentication#lifecycle) · [Dashboard navigation](https://railcore.tech/docs/quickstart)

## Consolidated activation after approval

The father owns the existing RailCore Free account and is the sole intended user. The owner authorized provisioning and activation of the authenticated gateway separately from Windows release clearance, with one verification lookup. Windows release still requires runtime clearance. Run the following from the repository root in the authenticated Wrangler 4.172.1 shell with Node.js 24.24.0 available. First check `wrangler whoami` and `wrangler deployments list --config workers/railcore/wrangler.toml`. For first deployment, the expected result of the latter is that the Worker does not exist. Stop on an unexpected existing deployment or account.

Provision the production Worker while its route and lookup remain disabled. Keep the separate application session token outside the repository and installer, and send only its digest to Cloudflare. Use the rotated provider key file as standard input. Keep the Windows candidate out of production use until runtime clearance.

```bash
(
  set -e
  set +x
  umask 077
  cfg=workers/railcore/wrangler.toml
  key_file="$HOME/.otta-secrets/railcore-production.key"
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

On the final Windows package, select the separate gateway access token once while signed in as the intended Windows user. The production origin uses Electron safeStorage with Windows DPAPI to encrypt that token into the USB application profile. Normal restart on the same Windows account and computer restores it automatically. **Remove lookup access token** deletes the encrypted copy. If Windows cannot decrypt it, lookup remains unconfigured and manual entry remains available. The launcher contains no credential. The RailCore API key stays on Cloudflare. Use the one-time selection again on a different computer or account, then remove the plaintext transfer file after confirming restart. Verify native DPAPI restoration on the approved Windows package before release. [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage)

The eight HP live evaluation checks have already passed on the Electron 45.7.0 candidate. Use its evidence for the unchanged workflows and verify only changes in the final approved build. Recheck public-route authentication without consuming RailCore requests. Use the documented Cloudflare CPU policy and manual fallback. To disable lookup and its route, deploy the original `workers/railcore/wrangler.toml` with `--autoconfig=false`. [Cloudflare Secrets](https://developers.cloudflare.com/workers/configuration/secrets/) · [workers.dev routing](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/)

Expected hosting cost is $0 within the Free plan. Current limits are 100,000 incoming requests per day, 10 ms CPU per invocation, 128 MB memory and 50 external subrequests per invocation. A duty lookup makes one upstream request, with at most one schedule fallback. The configured approximate limit is six upstream calls per minute per Cloudflare location. It is not a global quota or a substitute for the provider's limits. Neither a database nor paid Cloudflare services are configured. A publicly reachable Worker can still consume Free requests on denied traffic. Keep production release and Electron runtime approval separate from technical compatibility. [Cloudflare limits](https://developers.cloudflare.com/workers/platform/limits/) · [Cloudflare pricing](https://developers.cloudflare.com/workers/platform/pricing/) · [Rate limiting](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)

## Final packaging execution

After both gates clear, build from a fresh isolated source export using verified Node 24.24.0 and the approved lockfile. Resolve only the sanctioned Electron update, verify the vendor archive against the official checksum, and keep installation scripts disabled while restoring build dependencies from the approved cache. In the isolated environment, use the existing packaging entry points:

```bash
npm run build:desktop
node scripts/packaging/verify.mjs --startup-only --release
node scripts/packaging/build-windows.mjs dir --release \
  "--config.electronVersion=$approved_electron" \
  "--config.electronDist=$verified_windows_x64_zip" \
  --config.directories.output=packaging-output/final-production
node scripts/packaging/verify.mjs packaging-output/final-production/win-unpacked --release
```

Place the credential-free launcher next to the verified application folder and generate the final per-file SHA-256 manifest. Keep the existing acceptance and evaluation packages intact. The final package excludes evaluation flags, fixtures and tokens. Verify the changed package and runtime only.
