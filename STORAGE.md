# Journal storage and recovery

**Before upgrading**, save edits and export an encrypted backup from each device with unsynced changes. Keep each backup and its original recovery key or Password until you have verified recovery. Update all devices and close old tabs. Old clients cannot read the new local index and may reject larger Drive files.

## Recovery keys

**New journals.** Choose a Password of at least six characters. A browser-only journal can be created and unlocked offline. You can skip recovery setup. Without an enrolled device that holds the protected key or a working online reset, a forgotten Password cannot be reset.

**Existing journals.** The Password field accepts your previous credential or generated recovery key. Enter old recovery keys with their hyphens. After unlocking, enroll under **Settings → Privacy & Security → Google recovery** and set up Face ID on each compatible device you want to use. Earlier Google-only enrollments cannot reset a Password on the current service. Their encrypted recovery files can remain in private Google app data.

**Reset a forgotten Password.** Choose **Forgot password?**. Use fresh Face ID verification on a device that still holds the protected journal key, or sign in to the linked Google account and answer one of your security questions. A browser-only journal needs the original browser data. A synced journal also needs access to the original Drive account and files. Set the new Password, restore Face ID as needed and export a fresh backup. Earlier backups still require the credential they were saved with.

**Manage questions.** Add, edit or remove up to three custom questions under **Settings → Privacy & Security → Google recovery**. Verify with your Password or fresh Face ID first. Removing every question disables online reset for that journal copy. Menumoir stores the question text, salted answer verifiers and a wrapped journal key for online reset. Browser-only meal data stays in your browser. [Privacy and data use](src/privacy.html#drive)

**Interrupted setup.** If saving your first questions was interrupted, keep this browser’s data and reopen Google recovery while connected. Check which questions were saved before trying again. Deleting the journal also checks for an unfinished setup.

**Change your Password.** Sync each device, verify a backup and close other versions and tabs. In **Settings → Privacy & Security → Change password**, enter the current and new Password. Face ID will need to be restored. A browser-only copy and a synced copy have separate recovery settings. Changing one copy does not change the other.

**Interruption.** Local saves switch the active pointer after the new encrypted data is ready. Drive commits a v1 access record, then rewrites current journal replicas, synced chats and separate provider credentials. If writing stops partway, keep site data and both credentials. Lock, connect the original Drive account and try the new Password first. If the access record was never written, use the previous Password. After the encrypted journal changes, your device updates online recovery for the new version. Keep the browser data and reconnect if that update is pending. An offline reset cannot update the old online recovery record until the device reconnects. It protects the new local copy with the new Password immediately.

Run `node --test test/password-recovery.test.mjs test/journal-passphrase.test.mjs test/cloud.test.mjs test/passkey.test.mjs test/renewal.test.mjs` for synthetic checks.

## What changes on save

- [AI usage and budget metadata](docs/ai-usage.md) sync with the journal and appear in encrypted backups and readable JSON. Each request creates an inactive metadata pair before dispatch and another at completion under the same random ID. Restoring repeated snapshots counts that ID once. A separate reserved ID stores budget history. Older readers retain these v1 revisions without treating them as active schedules. Update every device for budget enforcement.

- Small journals keep the original encrypted v1 snapshot in local storage. When the encrypted file exceeds 2,000,000 characters or the browser rejects a write for lack of space, the app tries IndexedDB. The first save can be an automatic local summary.
- [Local storage](src/local-journal.mjs) groups up to 128 revisions in each encrypted block. It reuses unchanged blocks, reads new blocks back and then replaces the encrypted index in local storage. Both stores are necessary to reopen a segmented journal. Keep all site data intact.
- **Forgot password?** can copy a locked journal without opening it. A small journal gives the usual v1 file. A larger one gives its encrypted index and blocks in [one checked file](docs/portability.md#locked-copy-of-a-large-journal). After a new journal replaces the locked one, the app removes the old blocks. If that is interrupted, the next start finishes it. Blocks that another saved copy in this browser may still need stay until that copy is gone.
- **Settings → Storage & sync** shows the encrypted size and warns at 80% of the 96 MiB journal limit. Quotas, memory, browser eviction and space needed during a save can limit storage earlier. The app keeps revision history. It does not compact it automatically.
- Encrypted journal exports and dated Drive backups contain the complete journal in one v1 file. A normal Drive sync can also use a small encrypted v1 file with the changed revisions and their parents. The app reads the union of all linked journal files. Keep every file together. Large Drive writes use an upload session and readback verification. A sync retry inventories and merges the remote versions again. It never resumes an interrupted request blindly.
- Yummary can save a new local version when meal changes affect the period or its comparison. Earlier local and AI versions remain in encrypted history. While meal conflicts are unresolved or the journal cannot save, current local statistics can be shown without archiving them. This recalculation makes no AI request.

## Browser API keys

The default key lives in tab memory. **Save encrypted in this browser** stores a separate authenticated ciphertext for this journal and provider. The journal key unlocks it locally. A browser copy takes precedence over a synced key at unlock. Locking or logging out clears the open session. To delete a saved copy use **Remove browser key** or **Remove Drive key** under **Settings → AI → Provider & model**. Removing one leaves the other intact. Revoke compromised credentials at the provider.

A journal key change invalidates the browser copy. Re-enter it after a Password change or reset. Earlier copies of the app ignore this storage. Update again to manage or remove it. Journal and chat backups, transfers and readable exports exclude credentials.

## Google Drive location

New visible journals use **My Drive / OpenDoers / Menumoir**. Keep both folders private. Use **Settings → Storage & sync → Open in Google Drive** to find your current journal. Menumoir never creates the outer **OpenDoers** folder. If another app created it, Google’s file-specific access can hide it from Menumoir. When prompted, choose **Choose folder** and select that same folder in the Google tab using the connected Google account. If this is your first setup, check **My Drive** and create **OpenDoers** directly there only if it is missing. Canceling pauses setup without uploading the journal.

The selection uses a separate Google authorization for file access. The callback receives the selected folder ID and a temporary code. Menumoir checks the Google account and verifies the private top-level folder before creating a journal there. New Menumoir folders store the selected parent ID in private Drive metadata. If access lapses, grant access to the same folder again. Restore a moved or trashed folder to its original location and retry **Sync now**. If multiple OpenDoers folders appear, check their contents and any other apps using them before making changes. Never delete a folder to troubleshoot sync.

Starting over after deleting your data or account uses a fresh Menumoir journal under the same OpenDoers folder. Earlier journal folders may remain because they can contain unrelated files. Keep using the verified link to identify the active journal. Hidden app data stays separate.

### A lost Drive copy

Menumoir never replaces missing Drive files silently. A lost folder can also be a moved folder, another account or data you removed on purpose.

- **In Trash.** Choose **Put it back from Trash**. Every file in the folder returns. Google empties Trash after 30 days. If you restore it in Google Drive yourself, Menumoir looks again when you return to it.
- **Gone for good, with the journal in this browser.** Choose **Make a new copy**. Menumoir creates the folder again, uploads the full encrypted journal, reads it back and then says **Synced**. Synced chats follow. Drive backups that were in the folder are not restored. If only some files are gone, **Add what is missing** keeps the rest.
- **Gone for good, without a copy here.** Open Menumoir on your other devices first. One of them may still have your meals. Otherwise start a new journal and import a backup file.
- **On another device.** A device that returns later adds its own meals to the new copy. If Drive now holds a new journal with another Password, the two stay apart until you enter that Password and agree to join them.

A journal removed with **Delete all personal data** is never offered for repair. After **Log out**, **Open the copy in this browser** opens it with its Password without Google.

Older journals keep their original folder and file IDs. After unlock, sync moves an original top-level **Menumoir** folder as a unit only when it can verify one private **OpenDoers** destination. If the destination is unavailable or Drive declines the move, sync can continue in the original folder. Renamed or already nested older journals stay in place.

## Incremental Drive sync

After local saves, the app merges the device histories before choosing what to upload. A small edit can update only the writing device’s changes file. Each file uses the existing authenticated journal format. A larger update can write a new full snapshot. Older clients can still merge the files and may upload larger copies. Keep all files, including earlier snapshots. An individual file can omit recent changes or contain only part of the journal.

A foreground journal checks for changes to visible journal file versions between full checks. A version change triggers the regular inventory, authentication and merge. The lightweight check cannot mark an edit synced or authorize a write. Returning to the app, coming back online and **Sync now** still request a full check. Chats, Drive credentials and legacy private files follow the full check.

For a complete copy, wait for sync and export a journal backup. If only individual Drive files remain, follow [local recovery](docs/portability.md) and import all of them. Do not discard a file just because another one has a newer date.

## Local activity

In **Settings → Privacy & Security → Data activity**, recording starts off for each journal in this browser. Recording requires Web Locks so that all tabs serialize changes to the same log. Without them you can still turn recording off or clear existing entries. Closing the tab, losing storage access or concurrent writes can leave gaps. A logged AI dispatch or download cannot establish completion or cost.

| Source and trigger | Destination and form | Retention and removal | Evidence |
| --- | --- | --- | --- |
| Successful unlock, completed journal or chat Drive check, verified Drive backup or requested download | The current browser journal's local storage, encrypted with its journal key and bound to the storage slot. Minute and action only. | Latest 50 events across all types. Clear activity or change the journal key to discard entries. | [App hooks](src/app.mjs), [activity store](src/privacy-activity.mjs) |
| Google sign-in requests, renewals, account checks and Yummary reservations | Local action and outcome where observed. Membership sends the Google account identifier and email through the service. A period reservation includes a hash. No identifiers enter this log. | Same limit. Events before unlock or after account changes can be absent. | [Membership](src/membership.mjs), [authorization](src/offline-auth.mjs) |
| Background retrieval, deletion, transfer and app updates | Fixed labels only. The browser records requests and available acknowledgments. A reload request cannot prove the next launch succeeded. | Same limit. A provider acknowledgment does not establish its internal retention. | [Cleanup](src/background.mjs), [version choices](src/updates.mjs) |
| AI dispatch, including temporary chat | The same encrypted list adds feature, provider route and two flags for photos and context. No content, credentials, identifiers or raw errors. | Same limit. Turning off recording keeps earlier entries. Clearing has no effect on AI usage or provider retention. | [Isolation, clear and rotation tests](test/privacy-activity.test.mjs) |
| Enable, disable or clear | The local on/off setting and random version marker stay outside the ciphertext. Changing the version invalidates queued writes. | Clearing while enabled keeps recording on. Clear while disabled to remove the setting too. | [Activity store](src/privacy-activity.mjs) |

The log never enters journal revisions, synced chat history, Drive files, encrypted backups or readable exports. Run `node --test test/privacy-activity.test.mjs test/privacy-summary.test.mjs test/cloud.test.mjs` with synthetic data.

## Overview and Trends preferences

Opening a journal without preferences uses defaults and adds no layout revisions. [Layout storage](src/overview.mjs) reserves separate IDs for Overview and Trends outside the meal and setting ID ranges. Trends stores an ordered list of metric keys. The time window and temporary selection stay in memory. A changed layout adds two revisions in one atomic save. The first carries versioned metadata in a v1-compatible schedule object. The second immediately marks that ID inactive. This keeps older v1 readers from rejecting an unknown setting kind or applying the metadata as a schedule. Never persist either revision separately or prune the parent. The actual report schedule has a different ID and history.

New clients compare the inactive heads for each ID before saving. Identical layouts agree. Different layouts can be reconciled in **Overview → Customize** or **Trends → Customize** without blocking meals or reports. Very early clients can show concurrent inactive revisions as conflicting deletions. Use an updated client to choose the layout. Unknown layout versions remain in history and cannot be overwritten here. Encrypted backups include these revisions. Readable exports exclude them.

Run `node --test test/overview.test.mjs test/trends.test.mjs test/cloud.test.mjs test/journal-sync.test.mjs` for isolated layout and simulated Drive checks. For a trusted Git archive extracted as below, run `node test/overview-legacy.mjs "$previous/$revision"` against 56787f9, 8dd19a3 or f14d3f9. Expect one PASS per version after a failed save, retry, legacy read, meal edit and encrypted round trip.

## Ranges for daily targets

Clients up to 1.17 discard every target when a nutrient that used to take one amount holds a range. They also pause new summaries. [Range storage](src/target-ranges.mjs) therefore keeps the low end of the range in the targets setting. The full range goes into an inactive record with its own reserved ID, as for the layouts above, and all three revisions are saved together. The record names the targets revision it belongs to. Reports keep the low end in `targetSnapshot` and the full range in `targetRanges`. Soluble fiber and EPA + DHA have always been ranges and stay in the targets setting.

An older client shows the low end as the target. If it changes another target, the range stays. If it changes the amount of a nutrient with a range, the new amount replaces the range. Earlier revisions keep both. When two devices choose different ranges with the same low end, a current client shows both for comparison. An older client shows matching amounts, and one of the two ranges then applies on every device. A record with an invalid range is ignored and the saved amount applies.

Run `node --test test/target-ranges.test.mjs`. For a trusted Git archive extracted as below, run `node test/target-ranges-legacy.mjs "$previous/$revision"`. It was checked against 41295b6 (1.17), 4f6900b (1.16) and 026b274 (1.15). Expect one PASS after an encrypted round trip, a legacy read and two legacy edits.

## Recover a journal

If a local save fails, keep the page open and copy unsaved edits separately. An export includes only committed changes. If local summaries fail to save, check storage and reopen to retry. Missing blocks prevent opening a journal. Keep the affected installation intact and use an independent backup or a verified Drive copy on another updated installation.

An older client can omit a meal's original description, follow-ups and manual protections when copying a revision. Drive sync or encrypted backup import can restore those details from an available copy of the same revision. The import preview lists how many existing revisions will regain details, even when the backup adds no revisions. The app reads back and verifies the merged journal after you confirm. Older copies that already lost the details need a copy that still contains them. Distinct edits and deletions remain separate choices in **Meal conflict**.

For a restore rehearsal, create a separate browser-only journal in a clean profile. Choose **Settings → Backups & export → Import** and open the encrypted backup with its original recovery key or Password. Verify the latest meal, daily totals and report archive again after reloading. Import merges revisions. Never test a restore in a live journal. To roll back to an older client, use a compatible pre-upgrade backup in an isolated profile and retain the updated installation for later edits.

See [Local recovery](docs/portability.md) to verify v1 files, read them offline and recover [saved chats](CHAT.md#take-saved-chats-with-you) separately.

## Verify with synthetic data

Run `node --test test/large-journal.test.mjs test/cloud.test.mjs test/journal-sync.test.mjs test/report-reliability.test.mjs`. All tests should pass without accounts or paid requests. The ten-year fixture contains 10,956 meals. Two offline clients compute local reports, merge their histories and verify a v1 backup restore. This exercises simulated storage and Drive. It cannot predict device capacity or verify a live provider.

Run `node --test test/follow-up-storage.test.mjs test/meal-conflict.test.mjs` to check same-revision recovery, verified local and Drive storage, and comparison and resolution of competing edits and deletions.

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

Expect six PASS lines per revision and zero failed tests. The first public PWA and the pre-upgrade release each generate their own fictional v1 journals. The rehearsal checks edits, deletions, pending meals, known zeros, targets, drafts, reports and settings. It simulates failed block readback and quota exhaustion at the index write. The previous file must remain readable by the previous release. It also restores a larger encrypted export into independent stores under a new Password. All revisions must match, with 713 active meals and no additions on repeat import.

### Recovery decisions

- **A setting or report is incompatible.** Recognized v1 payloads stay in encrypted history. The app excludes unusable current values from the active view and pauses new summaries. Export a backup first. For an invalid schedule, review and save a valid schedule. If an archived report remains incompatible, retain the backup for a compatible reader. Readable exports omit excluded items. Invalid meals, unknown setting types, broken revision links and damaged ciphertext still block opening.
- **Migration failed.** Keep the original site data and the page open. Verify the last saved copy and preserve uncommitted changes separately. Free space elsewhere before retrying. Never remove the local index or IndexedDB blocks to force a downgrade.
- **Restore a file.** In a separate browser-only journal, select **Settings → Backups & export → Import**, enter its original recovery key or Password and choose **Review backup**. Check the meals and days, versions to choose and warnings. Cancel if anything is unexpected. Choose **Add to journal** only after review. Reload and unlock with the destination recovery key or Password. Verify totals, pending entries, deletions, drafts and archived reports. Journal backups exclude separate chat history, API keys and recovery settings.
- **Roll back a client.** Stop edits and keep every updated installation intact. Export again to preserve post-upgrade edits. The previous build cannot open a segmented local index or import files above 3,500,000 bytes. Use a clean, isolated profile with a compatible v1 backup and verify the restored state. An older backup alone will omit later edits. If a current export exceeds that limit, retain it for an updated reader. Do not connect the downgraded client to newer Drive snapshots. Prefer a forward fix when the old client cannot represent all changes.

### Local verification record, 2026-12-22

Both historical revisions passed the isolated rehearsal. A desktop and 375 CSS pixel browser check used a synthetic backup supplied in place of the native file picker. A wrong Password and cancellation left the destination empty. Merging 15 revisions and reopening retained two active meals, 210 recorded kcal, a pending estimate and the original daily report. An invalid schedule was flagged and excluded. Native file selection did not complete reliably in the embedded browser. Drive tests used mocks. No live account, real journal, deployment or production rollback was involved.
