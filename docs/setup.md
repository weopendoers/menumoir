# Setup and verification

Start with the [local instructions](../README.md). The public checkout omits production client configuration, secrets and database identifiers. Build and test from a clean directory. Use Node.js 24.13.0. Run the test suite with no external credentials. Node may report an experimental SQLite warning.

## Test without external accounts

Run `node test/restart.mjs` and open [the isolated rehearsal](http://127.0.0.1:47945/). Choose a simulated account and an invented passphrase. Sync and check that **Your data** shows the sample account, a verified folder and one encrypted journal. Save a backup and check the receipt. File IDs are simulated. The Google Drive link cannot open a real folder in this rehearsal. The server keeps remote files in memory. Use a disposable browser profile and discard it afterwards.

The tests use synthetic records and mocked providers. A passing run has zero failures. Check [cloud tests](../test/cloud.test.mjs) for recovery, passphrase rotation, isolated API keys and multi-device behavior. [Export tests](../test/exports.test.mjs) check Unicode, CSV escaping and omission of drafts. A successful model call should return editable quantities and require review. Live service responses and availability can vary.

## Storage behavior

Each writing installation has an independent snapshot. The browser merges immutable revisions and excludes unresolved conflicts from totals. The encrypted journal limit is 96 MiB. Browser eviction, quotas and memory can limit storage earlier. Keep offline backups and follow the [upgrade and recovery instructions](../STORAGE.md).

Existing hidden journals require new consent. Sync old devices first and download a backup. Reconnect one updated device to the original account. After unlock the app creates a dated backup, writes a visible encrypted journal and checks it by readback and discovery. Verify the location and meal totals before reconnecting other devices. Earlier snapshots remain linked. Private app data also holds file references, optional encrypted API keys and protection settings. Never clear it as a troubleshooting step.

The app identifies its own files by private properties. A same-named folder cannot claim a journal. Restore missing files from Trash before retrying. Multiple root folders, sharing and inaccessible files can pause sync. A dated backup retains the passphrase used at creation. Test recovery into a separate browser-only profile. Readable exports contain current data and cannot restore full revision history.

## Optional hosting

1. Use your own HTTPS origins, Google Cloud project and OAuth web client. Enable the Drive API. Request only `drive.file` and `drive.appdata`. Register the exact origins and the relay origin followed by `/oauth-return`. The [Google scope guide](https://developers.google.com/workspace/drive/api/guides/api-specific-auth) covers consent. Changing OAuth projects changes the app data namespace.
2. Replace the two hostnames consistently in the sign-in client, callback, Pages functions, tests, manifest links, service links and privacy notice. Keep the relay first and the primary host second in the origin arrays. The primary and VIP routes share an origin. Never relay an authorization code to a user-supplied destination. Use your own branding and support contact.
3. Set the public `GOOGLE_CLIENT_ID` in the build environment and in the Pages runtime. Set `GOOGLE_CLIENT_SECRET` only as a Pages secret. Rotation affects trusted sessions and recovery. Never publish secret values. For a browser-only local build leave the client ID unset.
4. Build with `node build.mjs`. For Cloudflare Pages, create your own project and run `npx wrangler@4.176.0 pages deploy dist --project-name YOUR_PROJECT --branch main` from the root. Wrangler includes the functions directory. Deploy only the built assets and functions. Check both sign-in paths on the chosen origins with a test account. Confirm the folder opens in Drive, download a backup and test import. Check offline readiness and the checksum list after release. The manifest covers static files, not the host or server.
5. Personal OpenAI and Gemini calls use the selected user key. Test with mocks first. A live test can incur charges. Hosting and storage quotas vary by provider. Review costs before enabling managed access.

## Optional invitation service

The Pages membership endpoint is inactive without configuration. Drive AI summaries require this endpoint for cross-device reservations even when using a personal key. Local summaries and direct meal estimates work independently. For managed OpenAI access, provision a separate Cloudflare Worker using `vip/worker.mjs`, bind a D1 database as `DB` and initialize it with [schema.sql](../vip/schema.sql) and [yummary.sql](../vip/yummary.sql). Use a dedicated high-entropy `MEMBERSHIP_SECRET` in both environments. Store `OPENAI_API_KEY` only as a Worker secret. Configure `MEMBERSHIP_SERVICE` as the Worker HTTPS origin without a trailing slash and `ADMIN_EMAIL` as the designated administrator in Pages. Use a dedicated budget and monitor usage. Invitations are single use. Keep them private. The service receives selected requests and associates membership with an account hash. Run the synthetic membership tests before granting access.
