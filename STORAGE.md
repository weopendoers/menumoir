# Journal storage and recovery

**Before upgrading**, save edits and export an encrypted backup from each device with unsynced changes. Keep each backup and its passphrase until you have verified recovery. Update all devices and close old tabs. Old clients cannot read the new local index and may reject larger Drive files.

## What changes on save

- [AI usage and budget metadata](docs/ai-usage.md) sync with the journal and appear in encrypted backups and readable JSON. Each request creates an inactive metadata pair before dispatch and another at completion under the same random ID. Restoring repeated snapshots counts that ID once. A separate reserved ID stores budget history. Older readers retain these v1 revisions without treating them as active schedules. Update every device for budget enforcement.

- Small journals keep the original encrypted v1 snapshot in local storage. When the encrypted file exceeds 2,000,000 characters or the browser rejects a write for lack of space, the app tries IndexedDB. The first save can be an automatic local summary.
- [Local storage](src/local-journal.mjs) groups up to 128 revisions in each encrypted block. It reuses unchanged blocks, reads new blocks back and then replaces the encrypted index in local storage. Both stores are necessary to reopen a segmented journal. Keep all site data intact.
- **Settings → Storage & sync** shows the encrypted size and warns at 80% of the 96 MiB journal limit. Quotas, memory, browser eviction and space needed during a save can limit storage earlier. The app keeps revision history. It does not compact it automatically.
- Exports and Drive snapshots still use one complete encrypted v1 file. Large Drive writes use an upload session and readback verification. A sync retry inventories and merges the remote versions again. It never resumes an interrupted request blindly.

## Local activity

In **Settings → Privacy & Security → Local activity**, recording starts off for each journal in this browser. It is a convenience history. Closing the tab, losing storage access or concurrent writes can leave gaps. A logged AI dispatch or download cannot establish completion or cost.

| Source and trigger | Destination and form | Retention and removal | Evidence |
| --- | --- | --- | --- |
| Successful unlock, completed journal or chat Drive check, verified Drive backup or requested download | The current browser journal's local storage, encrypted with its journal key and bound to the storage slot. Minute and action only. | Latest 50 events across all types. Clear activity or change the journal key to discard entries. | [App hooks](src/app.mjs), [activity store](src/privacy-activity.mjs) |
| AI dispatch, including temporary chat | The same encrypted list adds feature, provider route and two flags for photos and context. No content, credentials, identifiers or raw errors. | Same limit. Turning off recording keeps earlier entries. Clearing has no effect on AI usage or provider retention. | [Isolation, clear and rotation tests](test/privacy-activity.test.mjs) |
| Enable, disable or clear | The local on/off setting and random version marker stay outside the ciphertext. Changing the version invalidates queued writes. | Clearing while enabled keeps recording on. Clear while disabled to remove the setting too. | [Activity store](src/privacy-activity.mjs) |

The log never enters journal revisions, synced chat history, Drive files, encrypted backups or readable exports. Run `node --test test/privacy-activity.test.mjs test/privacy-summary.test.mjs test/cloud.test.mjs` with synthetic data.

## Overview preferences

Opening a journal without preferences uses defaults and adds no layout revisions. [Overview storage](src/overview.mjs) reserves a separate ID outside the meal and setting ID ranges. A changed layout adds two revisions in one atomic save. The first carries versioned metadata in a v1-compatible schedule object. The second immediately marks that ID inactive. This keeps older v1 readers from rejecting an unknown setting kind or applying the metadata as a schedule. Never persist either revision separately or prune the parent. The actual report schedule has a different ID and history.

New clients compare the inactive heads for this ID before saving. Identical layouts agree. Different layouts can be reconciled in **Overview → Customize** without blocking meals or reports. Very early clients can show concurrent inactive revisions as conflicting deletions. Use an updated client to choose the layout. Unknown layout versions remain in history and cannot be overwritten here. Encrypted backups include these revisions. Readable exports exclude them.

Run `node --test test/overview.test.mjs test/cloud.test.mjs` for isolated layout and simulated Drive checks. For a trusted Git archive extracted as below, run `node test/overview-legacy.mjs "$previous/$revision"` against 56787f9, 8dd19a3 or f14d3f9. Expect one PASS per version after a failed save, retry, legacy read, meal edit and encrypted round trip.

## Recover a journal

If a local save fails, keep the page open and copy unsaved edits separately. An export includes only committed changes. If local summaries fail to save, check storage and reopen to retry. Missing blocks prevent opening a journal. Keep the affected installation intact and use an independent backup or a verified Drive copy on another updated installation.

For a restore rehearsal, create a separate browser-only journal in a clean profile. Choose **Settings → Backups & export → Import** and open the encrypted backup with its original passphrase. Verify the latest meal, daily totals and report archive again after reloading. Import merges revisions. Never test a restore in a live journal. To roll back to an older client, use a compatible pre-upgrade backup in an isolated profile and retain the updated installation for later edits.

See [Local recovery](docs/portability.md) to verify v1 files, read them offline and recover [saved chats](CHAT.md#take-saved-chats-with-you) separately.

## Verify with synthetic data

Run `node --test test/large-journal.test.mjs test/cloud.test.mjs test/journal-sync.test.mjs test/report-reliability.test.mjs`. All tests should pass without accounts or paid requests. The ten-year fixture contains 10,956 meals. Two offline clients compute local reports, merge their histories and verify a v1 backup restore. This exercises simulated storage and Drive. It cannot predict device capacity or verify a live provider.

## Upgrade and rollback rehearsal

Use Node 24.13 or later on the 24 line. From the public checkout with full history, run the following in a shell with Git and tar. These commands extract only tracked code under temporary directories. The [rehearsal](test/upgrade-rehearsal.mjs) executes earlier code, so use trusted revisions only.

```sh
set -eu
previous=$(mktemp -d)
for revision in 56787f9 8dd19a3
do
  mkdir "$previous/$revision"
  git archive "$revision" | tar -x -C "$previous/$revision"
  node test/upgrade-rehearsal.mjs "$previous/$revision"
done
node --test test/history-compat.test.mjs test/backup-restore.test.mjs test/large-journal.test.mjs
```

Expect six PASS lines per revision and zero failed tests. The first public PWA and the pre-upgrade release each generate their own fictional v1 journals. The rehearsal checks edits, deletions, pending meals, known zeros, targets, drafts, reports and settings. It simulates failed block readback and quota exhaustion at the index write. The previous file must remain readable by the previous release. It also restores a larger encrypted export into independent stores under a new passphrase. All revisions must match, with 713 active meals and no additions on repeat import.

### Recovery decisions

- **A setting or report is incompatible.** Recognized v1 payloads stay in encrypted history. The app excludes unusable current values from the active view and pauses new summaries. Export a backup first. For an invalid schedule, review and save a valid schedule. If an archived report remains incompatible, retain the backup for a compatible reader. Readable exports omit excluded items. Invalid meals, unknown setting types, broken revision links and damaged ciphertext still block opening.
- **Migration failed.** Keep the original site data and the page open. Verify the last saved copy and preserve uncommitted changes separately. Free space elsewhere before retrying. Never remove the local index or IndexedDB blocks to force a downgrade.
- **Restore a file.** In a separate browser-only journal, select **Settings → Backups & export → Import**, enter its original backup passphrase and choose **Review backup**. Check revision counts, conflicts and warnings. Cancel if anything is unexpected. Choose **Merge backup** only after review. Reload and unlock with the destination passphrase. Verify totals, pending entries, deletions, drafts and archived reports. Journal backups exclude separate chat history, API keys and recovery settings.
- **Roll back a client.** Stop edits and keep every updated installation intact. Export again to preserve post-upgrade edits. The previous build cannot open a segmented local index or import files above 3,500,000 bytes. Use a clean, isolated profile with a compatible v1 backup and verify the restored state. An older backup alone will omit later edits. If a current export exceeds that limit, retain it for an updated reader. Do not connect the downgraded client to newer Drive snapshots. Prefer a forward fix when the old client cannot represent all changes.

### Local verification record, 2026-12-22

Both historical revisions passed the isolated rehearsal. A desktop and 375 CSS pixel browser check used a synthetic backup supplied in place of the native file picker. A wrong passphrase and cancellation left the destination empty. Merging 15 revisions and reopening retained two active meals, 210 recorded kcal, a pending estimate and the original daily report. An invalid schedule was flagged and excluded. Native file selection did not complete reliably in the embedded browser. Drive tests used mocks. No live account, real journal, deployment or production rollback was involved.
