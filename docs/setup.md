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

For a manual check, use two fresh local origins and the [recovery steps](portability.md#restore-into-a-separate-browser). Test a wrong key or Password, Cancel, a successful merge, reload, repeat import and a deleted conversation. Check both entry routes, keyboard focus and narrow layouts. The [automated check](../test/chat-backup.test.mjs) uses two same-named chats and one deletion, verifies the reopened destination with different keys, and joins exported meal IDs to saved context across a clock change.

## Test without external accounts

Run `node test/restart.mjs` and open [the isolated rehearsal](http://127.0.0.1:47945/). Choose a simulated account and set a fictional journal Password. Sync and check that **Settings → Storage & sync** shows the sample account, a verified folder and one encrypted journal. Save a backup and check the receipt. File IDs are simulated. The Google Drive link cannot open a real folder in this rehearsal. The server keeps remote files in memory. Use a disposable browser profile and discard it afterwards.

Run `node test/local-first-preview.mjs --self-test` to rehearse returning to a journal during a Drive outage. For a manual check, omit `--self-test`, open the printed fixture URL and use the fictional credentials shown there. Save the key encrypted in this browser. Enter `pause` in the terminal, reload and unlock, then request an estimate and a Chat reply. Enter `status` to confirm AI requests ran while Drive was waiting and no keys were written to Drive. Enter `resume` and verify that saved edits sync. The buttons under **Prepared journals** replace the journal with one that a second device edited or a newer version saved. Each press prepares it again. Keep one journal per port. Some browser panes cancel every native yes/no box, so the fixture answers them itself. Choose Cancel or OK on the fixture page. Each question appears at the top of the app. **Reset everything** clears the journal, chats, settings, fictional Drives and Google trouble of that port.

The same page rehearses accounts and accidents with a fictional Google. Sign-in and folder choice open practice pages with two fictional accounts, **Cancel** and no password. Each account has its own Drive, shown under **Look at the practice My Drive**. Choose an account on the fixture page, then:

- **In Google Drive:** move the Menumoir folder, the journal file or the OpenDoers folder to Trash, delete the Menumoir folder for good, or put everything back from Trash.
- **Trouble that stays until you switch it off:** a full Drive, a Google that does not answer or answers slowly, no internet, or access removed in the Google account. Signing in again also restores removed access.
- **A second device:** turn this browser into a new device, or let another device add a lunch or delete a meal. If you set another journal Password, enter it in the field there.

Press **Open Menumoir as it is now** to continue with the current state. **Google and Drive right now** describes that state. The page cannot show Google’s real pages, a real Face ID prompt or an installed app starting offline.

The tests use synthetic records and mocked providers. A passing run has zero failures. Check [cloud tests](../test/cloud.test.mjs) for recovery, Password rotation, isolated API keys and multi-device behavior. [Export tests](../test/exports.test.mjs) check Unicode, CSV escaping and omission of drafts. A successful model call should return editable quantities and require review. Live service responses and availability can vary.

For a local target review with no external provider, run `MENUMOIR_QA=1 PORT=47933 node server.mjs` on a fresh local port. Open [the sandbox](http://127.0.0.1:47933/sandbox/) or its [second entry](http://127.0.0.1:47933/sandbox/vip/). Both links redirect to the separate loopback port printed at startup. If an old sandbox worker intercepts the link, open the printed URL directly. The port can change on restart. Look for the simulated API banner. The two paths share a disposable browser journal separate from the normal preview. Use only invented data and a placeholder made of `sk-` followed by 32 lowercase x characters. The sandbox simulates OpenAI daily targets and blocks other requests, Google login and worker installation. The separate `/qa/` rehearsal can contact real services.

## Storage behavior

Each writing installation can maintain a snapshot and a bounded changes file. Keep all journal files together when recovering from Drive. The browser merges immutable revisions and excludes unresolved conflicts from totals. The encrypted journal limit is 96 MiB. Browser eviction, quotas and memory can limit storage earlier. Keep offline backups and follow the [upgrade and recovery instructions](../STORAGE.md).

Existing hidden journals require new consent. Sync old devices first and download a backup. Reconnect one updated device to the original account. After unlock the app creates a dated backup, writes a visible encrypted journal and checks it by readback and discovery. Verify the location and meal totals before reconnecting other devices. Earlier snapshots remain linked. Private app data also holds file references, optional encrypted API keys and protection settings. Never clear it as a troubleshooting step.

The app identifies its own files by private properties. A same-named folder cannot claim a journal. Restore missing files from Trash before retrying. Multiple root folders, sharing and inaccessible files can pause sync. A dated backup retains the recovery key or Password used at creation. Test recovery into a separate browser-only profile. Readable exports contain current data and cannot restore full revision history.

Online Password recovery requires the approved client and Pages recovery service. Browser-only recovery uses the private app-data scope and a short-lived grant. Drive sync uses its existing two scopes and renewal ticket. See the [recovery rollout and rehearsal](password-recovery.md) for the database binding, legacy denial and client update order.

## App release verification

See [local signature verification](verify-in-app.md) for the saved release and [independent builds](independent-release.md) for the fixed personal edition and witness records.

Follow the [versioning rules](versioning.md). Before each release append a numbered entry in [release notes](../src/release-notes.json) with user-visible changes, privacy implications and costs. Keep earlier entries in increasing order. Increase the compatibility number **before** an incompatible journal or storage change. This updater blocks switching between different formats. Plan a separately reviewed and verified migration for that boundary.

The build writes a deterministic `release.txt` JSON manifest for the offline app. It contains the build ID, full Git commit for clean source inputs, compatibility number, release history and SHA-256 digest and size for each file. Edited, customized or unversioned source can show no commit. The app displays the SHA-256 of this manifest. Compare it with the `release.txt` row in `checksums.txt` from the **same** build. The live host may already offer a different version. Use the same commit, public OAuth ID and Node version to reproduce it. The existing checksum list also covers the service worker and online-only static pages. Neither list authenticates the host, runtime services or a future worker.

The browser controls the initial page and worker installation. A worker predating version choices upgrades once after old windows close. Its legacy cache cannot serve as a verified rollback. Installations that already support version choices keep serving the selected build, even when the browser replaces the worker. A deployment cannot rewrite the text of an open tab or saved build. For the first manual upgrade from a build that offers **Use on next launch** but lacks **Update & Reload**, schedule the switch, close every Menumoir window and reopen. Test that path separately from a fresh installation.

Each installation keeps the current build, at most one previous build and one pending download in scope-specific Cache Storage. Allow room for a replacement download. Limits are 256 files, 4 MiB per file, 16 MiB per app, 256 KiB per manifest and 256 release notes. Checks on open or return use a five-minute minimum interval. An explicit check bypasses it.

### Verify an immediate switch

The `app-choice-v1` protocol keeps the final state or error response for older pages. Only requests with `progress: true` receive intermediate `checking`, `downloading` or `verifying` messages with completed and total counts on the same port. Files already verified in the cache may need no further download. Progress and file verification alone do not establish which version is running.

**Update & Reload** requests the exact pending manifest hash, including when that download is already scheduled. The page checks for unfinished work before asking the worker and again before navigating. The worker verifies the choice and returns a short-lived, single-use reload ticket. The tab records the target build, release number and manifest hash in session storage. Only a matching entry navigation within the worker’s scope can use that ticket to switch the stored selection. The page removes the temporary `mm-reload` parameter on startup. Check the original route and fragment, then compare the running build and current manifest hash with the intended target. Never record ticket values in screenshots or logs.

If another app window is open, save work there, close it and retry. If verification fails, keep site data intact. Check storage permissions and free space, cancel a queued change if necessary and check again online. If loading fails, try `/update.html` in the same installation to cancel a scheduled change or choose a compatible previous build. This requires intact cached recovery files. Keep encrypted backups and seek help if no working version remains. Reverting app code cannot undo journal edits or server changes.

### Rehearse updates without accounts

Run `node --test test/pwa.test.mjs test/update*.test.mjs` for synthetic checks. For an interactive rehearsal start `node test/update-preview.mjs` on a fresh loopback origin. The terminal accepts fixture numbers `1`, `2`, `3` and `offline`. Fixture numbers are independent of release numbers. Use [the main route](http://127.0.0.1:48519/) and [the VIP route](http://127.0.0.1:48519/vip/). Repeat at phone and desktop widths with keyboard navigation.

1. Wait for **Ready offline** and expand **Current version** to record the build and manifest hash. Enter `2`, choose **Check for updates**, review progress and select **Skip this version**. Close all windows and reopen. The original build should still run without prompting for the skipped version.
2. Enter `3` and check again. Confirm both fictional changes appear. Schedule the switch, then choose **Cancel version change**. Open the other entry route in a second window. **Update & Reload** must leave the current app running while that window remains open.
3. Close the other window. Retry **Update & Reload** with a route fragment such as `#daily`. Check that **Menumoir updated** names the intended release. Confirm the build and hash under **Current version** match the reviewed download, the fragment survives and the temporary parameter is gone.
4. Enter `offline`. Choose **Verify saved files**. Under **Previous version**, choose **Use previous version on next launch**, close all windows and reopen. Expect the original build and manual checks. An offline check should explain how to retry. Enter `3` to reconnect and check again. Stop the server with Ctrl+C. Repeat from a fresh origin with the other entry route as the initiating window.

## Optional hosting

Enable the Google Picker API in the same Cloud project as the Drive client. Keep the existing web client and registered callback. Folder selection uses the [Google Picker redirect flow](https://developers.google.com/workspace/drive/picker/guides/desktop-mobile-picker) with only `drive.file` in a separate tab. The initiating tab must stay open in the same browser profile. The callback passes the one-time code and selected ID over a short-lived BroadcastChannel. The app verifies the account, then checks the folder with the original Drive session. No additional browser API key is bundled.

Before rollout, test on both desktop and an installed phone app using a disposable account. Start with an empty My Drive and verify that the first sync makes one OpenDoers folder with Menumoir inside, without a prompt, and that a restart keeps using both. To test the selection, use a journal whose OpenDoers folder Menumoir can no longer see. Check the wrong account, expired selection and blocked tabs. Confirm that the selected ID arrives with the code and that the original Drive grant sees it. Keep the current release if the provider or browser cannot complete the handoff. Versions 1.15 to 1.19 ask for the folder instead of making it.

1. Use your own HTTPS origins, Google Cloud project and OAuth web client. Enable the Drive API. Request only `drive.file` and `drive.appdata`. Register the primary HTTPS origin and its exact `/oauth-return` URI. The [Google scope guide](https://developers.google.com/workspace/drive/api/guides/api-specific-auth) covers consent. Changing OAuth projects changes the app data namespace.
2. Set the primary host consistently in the client, callback, Pages functions, tests, manifest links, service links and privacy notice. Adjust the two temporary entry redirects for your hosting alias in the build. The primary and VIP routes share one callback. Allow only fixed return paths. Use your own branding and support contact.
3. Set the public `GOOGLE_CLIENT_ID` in the build environment and in the Pages runtime. Set `GOOGLE_CLIENT_SECRET` only as a Pages secret. Rotation affects trusted sessions and recovery. Never publish secret values. For a browser-only local build leave the client ID unset.
4. Build with `node build.mjs`. For Cloudflare Pages, create your own project and run `npx wrangler@4.176.0 pages deploy dist --project-name YOUR_PROJECT --branch main` from the root. Wrangler includes the functions directory. Deploy only the built assets and functions. Check both entry routes on the primary origin with a test account. Confirm the folder opens in Drive, download a backup and test import. Check offline readiness and the checksum list after release. The manifest covers static files, not the host or server.
5. Personal OpenAI and Gemini calls use the selected user key. Test with mocks first. A live test can incur charges. Hosting and storage quotas vary by provider. Review costs before enabling managed access.

### Google callback and rollback

Use `https://menumoir.weopendoers.org/oauth-return` for both Google authorization and code exchange. Version 1.14.2 (sequence 32) is the earliest supported build for new sign-ins on the official site. Earlier saved apps can still open offline. Update them without clearing storage. A browser that still has a working session may renew without testing sign-in.

Deploy the matching client and Functions. Test the main and VIP routes, including cancellation. The official callback returns 303 to the expected route. The same request on the hosting alias must return 404 without a Location header. Only ordinary entry pages have temporary redirects. They cannot move local data between origins. Retain existing origin-bound renewal and data controls. After checking device upgrades, pending sign-ins and live behavior, remove only the retired redirect from the same Google client and verify the saved list.

For an authorized reversal, restore the recorded 1.14.2 Pages deployment with its Functions first. Recheck both callbacks with synthetic cancellations. If older sign-in is needed, add the prior hosting alias followed by `/oauth-return` back to the same client alongside the official URI. Read both back and allow for propagation. Verify sign-in again. Keep the current secrets, scopes, bindings, data and JavaScript origins intact. Follow the release record for Worker revisions. Saved clients can remain on their current build. For a forward fix publish a higher sequence and preserve existing release history.

## Optional invitation service

The Pages membership endpoint is inactive without configuration. Drive AI summaries require this endpoint for cross-device reservations even when using a personal key. Local summaries and direct meal estimates work independently. For managed OpenAI access, provision a separate Cloudflare Worker using `vip/worker.mjs`, bind a D1 database as `DB` and initialize it with [schema.sql](../vip/schema.sql) and [yummary.sql](../vip/yummary.sql). Use a dedicated high-entropy `MEMBERSHIP_SECRET` in both environments. Store `OPENAI_API_KEY` only as a Worker secret. Configure `MEMBERSHIP_SERVICE` as the Worker HTTPS origin without a trailing slash and `ADMIN_EMAIL` as the designated administrator in Pages. Use a dedicated budget and monitor usage. Invitations are single use. Keep them private. The service receives selected requests and associates membership with an account hash. Run the synthetic membership tests before granting access.

### VIP request privacy

Keep Worker observability disabled (`"observability":{"enabled":false}` in the external Wrangler config). The GitHub release config sets this explicitly. Check the active Worker and Pages settings separately after release. Do not attach request capture, trace exports or log drains that record bodies, credentials, account identifiers or query strings. Diagnose failures with synthetic requests, status codes and aggregate metrics. Never paste live payloads into logs or support tickets. Provider and platform retention policies still apply.

Run `node --test test/vip.test.mjs test/members.test.mjs test/chat.test.mjs test/release.test.mjs` to check the proxy, error handling and generated config with synthetic data.

## Deployment configuration

The main and VIP routes use a single client. Build the client, Pages Functions and invitation Worker from the same revision. The standalone VIP client is retired. Do not maintain a separate operator checkout.

Before deploying account deletion, apply [deletion.sql](../vip/deletion.sql) to the existing membership D1 database after the base invitation and Yummary schemas. Apply the updated [password-recovery.sql](../functions/password-recovery.sql) to the existing recovery database. These additive migrations preserve existing records. Configure both storage origins to consult the same membership Worker and use the same recovery database. The production job does not run these migrations. Rehearse with disposable databases and accounts before approving a production release. Keep the generation-aware authorization checks active after deletion becomes available, including during rollback. Older browser builds may continue to open offline copies.

| Location | Values |
| --- | --- |
| Build environment | Only the public OAuth web client ID, `GOOGLE_CLIENT_ID`. It is visible in client.mjs. Omit it for local-only use. |
| Pages production variables | The same `GOOGLE_CLIENT_ID`, the HTTPS origin `MEMBERSHIP_SERVICE` and the verified administrator address `ADMIN_EMAIL` |
| Pages secrets | `GOOGLE_CLIENT_SECRET` and `MEMBERSHIP_SECRET`. `PASSWORD_RECOVERY_SECRET` protects online Password recovery. |
| Pages D1 bindings | `PASSWORD_RECOVERY_DB` with the [recovery schema](../functions/password-recovery.sql) and `FEEDBACK_DB` with the [feedback schema](../functions/feedback.sql) |
| Invitation Worker | Existing D1 binding `DB`, rate limiter `LIMIT`, and the secrets `MEMBERSHIP_SECRET` and `OPENAI_API_KEY` |

Older Workers may also have the encrypted `VIP_ACCESS` secret. Leave it in Cloudflare. New installations do not need it. The release check rejects duplicate names, unknown bindings and plaintext substitutes for secrets.

Keep deployment variables and binding identifiers outside Git. Set the runtime variables before deploying the Pages package. Preserve existing secrets, OAuth project, callback, database and rate limiter. The Worker and Pages share the membership secret. Keep the recovery secret stable and independent of the OAuth secret. OAuth renewal tickets still depend on the OAuth secret. Never pass server secrets into the browser build. Do not initialize a new database for an upgrade.

### Set up the feedback database

For the first feedback deployment, create a dedicated D1 database named `menumoir-feedback` in the Cloudflare account. Initialize it with [the feedback schema](../functions/feedback.sql). In the Menumoir Pages project, choose **Settings → Bindings** and add the database as `FEEDBACK_DB` for Production. Preview deployments can use a separate test database. The release preflight requires the production binding to differ from the recovery and membership databases.

Open the database in the Cloudflare dashboard to review submissions. The public endpoint accepts submissions only and has a shared write limit. Keep the database restricted to authorized maintainers. Exclude submission bodies and email addresses from logs and public issues. Review older feedback periodically and remove records once they are no longer needed. The app does not schedule deletions. Keep the database and binding during app rollback so submitted messages stay available.

Store the approved Cloudflare-verified destination address as the `FEEDBACK_ALERT_TO` secret in the GitHub production environment. The release job configures a scheduled `menumoir-feedback-alerts` Worker with public URLs disabled. It uses the same feedback database and an Email Service binding limited to `feedback@weopendoers.org` and the verified destination. Use the existing Email Routing domain and a verified destination. Sends to verified destinations are free. The scheduled Worker checks for new feedback every minute and reads the category for the alert. The email contains the category and a link to this database's authenticated Dashboard console.

The database's `alert_state` tracks provider acceptance. A submission is successful once stored. Mail delivery is independent. The Worker makes bounded retries of confirmed temporary rejections. Inspect `failed` and `unconfirmed` rows in the dashboard. Check the Email Service delivery record before resending a notification with an uncertain outcome. Use the private console to read the report instead. Keep Worker observability off and keep the alert worker and its cron running for pending submissions during app rollback.

Use fictional text to verify the welcome and Settings forms after deploying. Confirm each success appears once in the intended database, that a blank reply email is stored as NULL and that the matching alert was received with only the category and dashboard link. Submit with a fictional email in an isolated test database. For the API, schema and alert checks without Cloudflare credentials, run `node --test test/feedback.test.mjs`.

Before any authorized dashboard upload, [check the disclosure](release-verification.md#prepare-a-disclosure-after-integration) against the previous upstream revision. Manual uploads do not produce upstream attestations. For a dashboard upload, start in a clean checkout with the public ID exported and Wrangler 4.176.0 on PATH. Run the verification commands in the [README](../README.md) first. Build the standalone Pages handler and Worker separately.

```sh
out=$(mktemp -d)
wrangler pages functions build functions --outdir="$out/functions" --compatibility-date=2026-12-01 --minify
cp -R dist "$out/site"
cp "$out/functions/index.js" "$out/site/_worker.js"
(cd "$out/site" && shasum -a 256 -c checksums.txt && zip -q -X -r "$out/pages.zip" .)
wrangler deploy vip/worker.mjs --config "$WORKER_CONFIG" --keep-vars --dry-run --outdir "$out/vip"
```

Use an external Wrangler config with bindings and no entry point. The positional entry point comes from this repository. The dry run does not change production. For an authorized release, publish the reviewed Worker with its existing bindings first, then upload only the contents of the Pages package to production. Verify the Worker revision, client build on the privacy page, published checksums, both entry routes, official callback and preview rejection. Roll back to the recorded deployments if checks fail. Keep deployment archives and operational evidence private.

## Approved GitHub releases

[Verify Menumoir](../.github/workflows/verify.yml) requires a [privacy and security disclosure](release-verification.md#prepare-a-disclosure-after-integration) for covered changes and runs tests, a static rebuild comparison, checksums and both Cloudflare bundle checks without deployment credentials. Only a push to the upstream `main` can request production access. Pull requests and forks cannot start this deployment job.

1. Under **Settings → Environments → production**, require the maintainer as reviewer, disable administrator bypass and allow only the branch `main`. A sole maintainer needs permission to review their own pushes. Keep Cloudflare Git builds disconnected.
2. Add `CLOUDFLARE_API_TOKEN` as an environment secret with Pages Write and Workers Scripts Write on the hosting account. These permissions cover other projects in the account. Rotate the token in Cloudflare and replace the GitHub secret before revoking the old token. Keep application secrets in Cloudflare. Set environment variables `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_PROJECT_NAME`, `VIP_WORKER_NAME` and `GOOGLE_CLIENT_ID`. Existing Worker settings supply the database and rate limit bindings. No database setup or migration runs.
3. In **Actions → Verify Menumoir**, review the latest successful checks, commit, [disclosure](privacy-review.json) and workflow changes. Resolve any privacy, permissions, migration and cost decisions with the owner before approval. Choose **Review deployments → production → Approve and deploy** only for an authorized release. Cancel obsolete runs. After approval the job builds the exact SHA with Node 24.13.0 and locked Wrangler 4.176.0. It checks the live targets and the remote tip before publishing. Releases run one at a time.
4. The Worker goes first, followed by the Pages package including Functions. Check the job result for both revisions, both manifests, both entry pages, the privacy page, service worker, sign-in module and official redirects and preview rejection. Record the versions and check offline readiness privately. No real sign-in or AI call runs in CI.
5. Check the separate signing job and [verify the release independently](release-verification.md#check-a-release-independently). Record the public manifest digest and attestation result. Signing happens after deployment. If it fails, report the release as unverified and inspect both live revisions before any retry.

Publishing the two services is not atomic. On failure inspect both Cloudflare deployment histories before retrying. The version message records the short Git SHA and prior Pages and Worker IDs. If recovery is authorized, restore any changed Pages deployment first, then the previous Worker version at full traffic. Recheck both entry routes, official callback, preview rejection, build and checksums. Preserve data and bindings.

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
