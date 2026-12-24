# Setup and verification

Start with the [local instructions](../README.md). The public checkout omits production client configuration, secrets and database identifiers. Build and test from a clean directory. Use Node.js 24.13.0. Run the test suite with no external credentials. Node may report an experimental SQLite warning.

## Community review

To run without a hosted service, [pin a local copy](portability.md#pin-a-local-copy). For a reproducibility check, review the code and [comparison script](../scripts/review-build.sh) first. Use an isolated checkout, Git, diff, shasum and Node.js 24.13.0. No credentials or package downloads are needed for this check. Run from the repository root with a trusted commit.

```sh
set -eu
revision=$(git rev-parse --verify 'HEAD^{commit}')
sh scripts/review-build.sh "$revision"
```

The script creates two independent Git repositories from local objects, with no network fetch. Each checks out the reviewed commit with a detached HEAD and verifies a clean tree. It builds both without deployment configuration, verifies each manifest and checks the commit in `release.txt` for revisions with release metadata. It compares every output byte and path, then runs synthetic journal, chat and local server recovery tests. Expect two matching builds, a manifest digest and zero failed tests. The comparison includes the manifest and hosting metadata such as `_headers` and `_routes.json` outside the checksum list. To compare a third static directory built from that same revision with the same empty configuration, run `sh scripts/review-build.sh "$revision" /path/to/dist`. Any difference fails the check. Start with an empty output directory to avoid stale files.

Share the full revision, tool versions, configuration type, manifest digest and synthetic test results with another reviewer. Repeating the check independently can expose missing tracked files or local dependencies. Matching builds alone establish neither authorship nor what a host serves. A production OAuth ID, release configuration or a bundled server function can change outputs. Never upload recovery files or personal data for comparison.

For a manual check, use two fresh local origins and the [recovery steps](portability.md#restore-into-a-separate-browser). Test a wrong key or passphrase, Cancel, a successful merge, reload, repeat import and a deleted conversation. Check both entry routes, keyboard focus and narrow layouts. The [automated check](../test/chat-backup.test.mjs) uses two same-named chats and one deletion, verifies the reopened destination with different keys, and joins exported meal IDs to saved context across a clock change.

## Test without external accounts

Run `node test/restart.mjs` and open [the isolated rehearsal](http://127.0.0.1:47945/). Choose a simulated account and verify a disposable offline copy of the generated recovery key. Sync and check that **Settings → Storage & sync** shows the sample account, a verified folder and one encrypted journal. Save a backup and check the receipt. File IDs are simulated. The Google Drive link cannot open a real folder in this rehearsal. The server keeps remote files in memory. Use a disposable browser profile and discard it afterwards.

The tests use synthetic records and mocked providers. A passing run has zero failures. Check [cloud tests](../test/cloud.test.mjs) for recovery, passphrase rotation, isolated API keys and multi-device behavior. [Export tests](../test/exports.test.mjs) check Unicode, CSV escaping and omission of drafts. A successful model call should return editable quantities and require review. Live service responses and availability can vary.

## Storage behavior

Each writing installation has an independent snapshot. The browser merges immutable revisions and excludes unresolved conflicts from totals. The encrypted journal limit is 96 MiB. Browser eviction, quotas and memory can limit storage earlier. Keep offline backups and follow the [upgrade and recovery instructions](../STORAGE.md).

Existing hidden journals require new consent. Sync old devices first and download a backup. Reconnect one updated device to the original account. After unlock the app creates a dated backup, writes a visible encrypted journal and checks it by readback and discovery. Verify the location and meal totals before reconnecting other devices. Earlier snapshots remain linked. Private app data also holds file references, optional encrypted API keys and protection settings. Never clear it as a troubleshooting step.

The app identifies its own files by private properties. A same-named folder cannot claim a journal. Restore missing files from Trash before retrying. Multiple root folders, sharing and inaccessible files can pause sync. A dated backup retains the recovery key or passphrase used at creation. Test recovery into a separate browser-only profile. Readable exports contain current data and cannot restore full revision history.

The updated browser requests a legacy wrapping key only after confirming that the selected Drive account still has a v1 recovery copy and the user chooses that path. The session function accepts the explicit legacy request with a renewal ticket. The older enrollment request no longer returns a wrapping key. Update the client and function together. The service verifies Google identity. Only the browser checks journal enrollment. It cannot open a migrated current key from its account-specific value alone. See [recovery keys](../STORAGE.md#recovery-keys) for old copies, interruptions and recovery boundaries.

## App release verification

Before each release append a numbered entry in [release notes](../src/release-notes.json) with user-visible changes, privacy implications and costs. Keep earlier entries in increasing order. Increase the compatibility number **before** an incompatible journal or storage change. This updater blocks switching between different formats. Plan a separately reviewed and verified migration for that boundary.

The build writes a deterministic `release.txt` JSON manifest for the offline app. It contains the build ID, full Git commit for clean source inputs, compatibility number, release history and SHA-256 digest and size for each file. Edited, customized or unversioned source can show no commit. The app displays the SHA-256 of this manifest. Compare it with the `release.txt` row in `checksums.txt` from the **same** build. The live host may already offer a different version. Use the same commit, public OAuth ID and Node version to reproduce it. The existing checksum list also covers the service worker and online-only static pages. Neither list authenticates the host, runtime services or a future worker.

The browser controls the initial page and worker installation. A worker predating these choices upgrades once after old windows close. That legacy cache cannot serve as a verified rollback. Later workers preserve the selected build in scope-specific Cache Storage. Only a complete, verified download can be scheduled. Navigation switches the stored selection after checking for open app windows and rechecking the files. Old tabs never receive a forced reload. Each installation retains the selected build, at most one previous build and one pending download. Allow extra room for a replacement download. Limits are 256 files, 4 MiB per file, 16 MiB per app, 256 KiB per manifest and 256 release notes. Checks on open or return use a five-minute minimum interval. An explicit check bypasses it.

If loading fails, try `/update.html` on the same installation to cancel a scheduled change or choose the verified previous build. Keep site storage intact. The recovery page also requires intact cached recovery files. If no compatible version remains, keep encrypted backups and obtain help before changing browser storage. Server-side rollback is a separate operation.

Run `node --test test/pwa.test.mjs test/update*.test.mjs` for synthetic cache, concurrency, UI and recovery checks. For an interactive rehearsal use `node test/update-preview.mjs` on a fresh loopback origin. Open [the main route](http://127.0.0.1:48519/) and [the VIP route](http://127.0.0.1:48519/vip/) in separate windows. No sign-in is needed. Repeat at a phone width and desktop width, including keyboard navigation and expanded hashes.

1. Wait for offline readiness. Enter `2` in the terminal and check for updates. Skip the release, close both windows and reopen. The same build should still run without prompting.
2. Enter `3`, check and confirm that both fictional changes appear. Schedule it. While one tab stays open, the other route should still show build 1. Enter `offline`, close both windows and reopen. Build 3 should run from cache.
3. Verify saved files, schedule the previous version and reopen offline. Build 1 should run with manual checks enabled. An explicit offline check should show a retry message. Stop the server with Ctrl+C.

## Optional hosting

1. Use your own HTTPS origins, Google Cloud project and OAuth web client. Enable the Drive API. Request only `drive.file` and `drive.appdata`. Register the exact origins and the relay origin followed by `/oauth-return`. The [Google scope guide](https://developers.google.com/workspace/drive/api/guides/api-specific-auth) covers consent. Changing OAuth projects changes the app data namespace.
2. Replace the two hostnames consistently in the sign-in client, callback, Pages functions, tests, manifest links, service links and privacy notice. Keep the relay first and the primary host second in the origin arrays. The primary and VIP routes share an origin. Never relay an authorization code to a user-supplied destination. Use your own branding and support contact.
3. Set the public `GOOGLE_CLIENT_ID` in the build environment and in the Pages runtime. Set `GOOGLE_CLIENT_SECRET` only as a Pages secret. Rotation affects trusted sessions and recovery. Never publish secret values. For a browser-only local build leave the client ID unset.
4. Build with `node build.mjs`. For Cloudflare Pages, create your own project and run `npx wrangler@4.176.0 pages deploy dist --project-name YOUR_PROJECT --branch main` from the root. Wrangler includes the functions directory. Deploy only the built assets and functions. Check both sign-in paths on the chosen origins with a test account. Confirm the folder opens in Drive, download a backup and test import. Check offline readiness and the checksum list after release. The manifest covers static files, not the host or server.
5. Personal OpenAI and Gemini calls use the selected user key. Test with mocks first. A live test can incur charges. Hosting and storage quotas vary by provider. Review costs before enabling managed access.

## Optional invitation service

The Pages membership endpoint is inactive without configuration. Drive AI summaries require this endpoint for cross-device reservations even when using a personal key. Local summaries and direct meal estimates work independently. For managed OpenAI access, provision a separate Cloudflare Worker using `vip/worker.mjs`, bind a D1 database as `DB` and initialize it with [schema.sql](../vip/schema.sql) and [yummary.sql](../vip/yummary.sql). Use a dedicated high-entropy `MEMBERSHIP_SECRET` in both environments. Store `OPENAI_API_KEY` only as a Worker secret. Configure `MEMBERSHIP_SERVICE` as the Worker HTTPS origin without a trailing slash and `ADMIN_EMAIL` as the designated administrator in Pages. Use a dedicated budget and monitor usage. Invitations are single use. Keep them private. The service receives selected requests and associates membership with an account hash. Run the synthetic membership tests before granting access.

### VIP request privacy

Keep Worker observability disabled (`"observability":{"enabled":false}` in the external Wrangler config). The GitHub release config sets this explicitly. Check the active Worker and Pages settings separately after release. Do not attach request capture, trace exports or log drains that record bodies, credentials, account identifiers or query strings. Diagnose failures with synthetic requests, status codes and aggregate metrics. Never paste live payloads into logs or support tickets. Provider and platform retention policies still apply.

Run `node --test test/vip.test.mjs test/members.test.mjs test/chat.test.mjs test/release.test.mjs` to check the proxy, error handling and generated config with synthetic data.

## Deployment configuration

The main and VIP routes use a single client. Build the client, Pages Functions and invitation Worker from the same revision. The standalone VIP client is retired. Do not maintain a separate operator checkout.

| Location | Values |
| --- | --- |
| Build environment | Only the public OAuth web client ID, `GOOGLE_CLIENT_ID`. It is visible in client.mjs. Omit it for local-only use. |
| Pages production variables | The same `GOOGLE_CLIENT_ID`, the HTTPS origin `MEMBERSHIP_SERVICE` and the verified administrator address `ADMIN_EMAIL` |
| Pages secrets | `GOOGLE_CLIENT_SECRET` and `MEMBERSHIP_SECRET` |
| Invitation Worker | Existing D1 binding `DB`, rate limiter `LIMIT`, and the secrets `MEMBERSHIP_SECRET` and `OPENAI_API_KEY` |

Older Workers may also have the encrypted `VIP_ACCESS` secret. Leave it in Cloudflare. New installations do not need it. The release check rejects duplicate names, unknown bindings and plaintext substitutes for secrets.

Keep deployment variables and binding identifiers outside Git. Set the runtime variables before deploying the Pages package. Preserve existing secrets, OAuth project, callback, database and rate limiter. The Worker and Pages share the membership secret. Never pass server secrets into the browser build. Do not initialize a new database for an upgrade.

Before any authorized dashboard upload, [check the disclosure](release-verification.md#prepare-a-disclosure-after-integration) against the previous upstream revision. Manual uploads do not produce upstream attestations. For a dashboard upload, start in a clean checkout with the public ID exported and Wrangler 4.176.0 on PATH. Run the verification commands in the [README](../README.md) first. Build the standalone Pages handler and Worker separately.

```sh
out=$(mktemp -d)
wrangler pages functions build functions --outdir="$out/functions" --compatibility-date=2026-12-01 --minify
cp -R dist "$out/site"
cp "$out/functions/index.js" "$out/site/_worker.js"
(cd "$out/site" && shasum -a 256 -c checksums.txt && zip -q -X -r "$out/pages.zip" .)
wrangler deploy vip/worker.mjs --config "$WORKER_CONFIG" --keep-vars --dry-run --outdir "$out/vip"
```

Use an external Wrangler config with bindings and no entry point. The positional entry point comes from this repository. The dry run does not change production. For an authorized release, publish the reviewed Worker with its existing bindings first, then upload only the contents of the Pages package to production. Verify the Worker revision, client build on the privacy page, published checksums, both entry routes and sign-in relay. Roll back to the recorded deployments if checks fail. Keep deployment archives and operational evidence private.

## Approved GitHub releases

[Verify Menumoir](../.github/workflows/verify.yml) requires a [privacy and security disclosure](release-verification.md#prepare-a-disclosure-after-integration) for covered changes and runs tests, a static rebuild comparison, checksums and both Cloudflare bundle checks without deployment credentials. Only a push to the upstream `main` can request production access. Pull requests and forks cannot start this deployment job.

1. Under **Settings → Environments → production**, require the maintainer as reviewer, disable administrator bypass and allow only the branch `main`. A sole maintainer needs permission to review their own pushes. Keep Cloudflare Git builds disconnected.
2. Add `CLOUDFLARE_API_TOKEN` as an environment secret with Pages Write and Workers Scripts Write on the hosting account. These permissions cover other projects in the account. Rotate the token in Cloudflare and replace the GitHub secret before revoking the old token. Keep application secrets in Cloudflare. Set environment variables `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_PROJECT_NAME`, `VIP_WORKER_NAME` and `GOOGLE_CLIENT_ID`. Existing Worker settings supply the database and rate limit bindings. No database setup or migration runs.
3. In **Actions → Verify Menumoir**, review the latest successful checks, commit, [disclosure](privacy-review.json) and workflow changes. Resolve any privacy, permissions, migration and cost decisions with the owner before approval. Choose **Review deployments → production → Approve and deploy** only for an authorized release. Cancel obsolete runs. After approval the job builds the exact SHA with Node 24.13.0 and locked Wrangler 4.176.0. It checks the live targets and the remote tip before publishing. Releases run one at a time.
4. The Worker goes first, followed by the Pages package including Functions. Check the job result for both revisions, both manifests, both entry pages, the privacy page, service worker and synthetic OAuth redirect. Record the versions and check offline readiness privately. No real sign-in or AI call runs in CI.
5. Check the separate signing job and [verify the release independently](release-verification.md#check-a-release-independently). Record the public manifest digest and attestation result. Signing happens after deployment. If it fails, report the release as unverified and inspect both live revisions before any retry.

Publishing the two services is not atomic. On failure inspect both Cloudflare deployment histories before retrying. The version message records the short Git SHA and prior Pages and Worker IDs. If recovery is authorized, restore any changed Pages deployment first, then the previous Worker version at full traffic. Recheck both entry routes, relay, build and checksums. Preserve data and bindings.

Run the following from a clean checkout for a local rehearsal with no deployment credentials.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run verify
npm ci --prefix .github/deploy --ignore-scripts --no-audit --no-fund
export RUNNER_TEMP=$(mktemp -d)
bash .github/deploy/package.sh
node scripts/verify-static.mjs --package "$RUNNER_TEMP/menumoir/site"
.github/deploy/node_modules/.bin/wrangler deploy vip/worker.mjs --name example-vip --compatibility-date 2026-01-15 --dry-run
```

The [mock release tests](../test/release.test.mjs) cover stale approvals, split traffic, missing bindings, partial failures and live checks. The rehearsal should exit successfully without publishing either service.
