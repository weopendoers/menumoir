# Journal storage and recovery

**Before upgrading**, save edits and export an encrypted backup from each device with unsynced changes. Keep each backup and its passphrase until you have verified recovery. Update all devices and close old tabs. Old clients cannot read the new local index and may reject larger Drive files.

## What changes on save

- Small journals keep the original encrypted v1 snapshot in local storage. When the encrypted file exceeds 2,000,000 characters or the browser rejects a write for lack of space, the app tries IndexedDB. The first save can be an automatic local summary.
- [Local storage](src/local-journal.mjs) groups up to 128 revisions in each encrypted block. It reuses unchanged blocks, reads new blocks back and then replaces the encrypted index in local storage. Both stores are necessary to reopen a segmented journal. Keep all site data intact.
- **Storage and AI** shows the encrypted size and warns at 80% of the 96 MiB journal limit. Quotas, memory, browser eviction and space needed during a save can limit storage earlier. The app keeps revision history. It does not compact it automatically.
- Exports and Drive snapshots still use one complete encrypted v1 file. Large Drive writes use an upload session and readback verification. A sync retry inventories and merges the remote versions again. It never resumes an interrupted request blindly.

## Recover a journal

If a local save fails, keep the page open and copy unsaved edits separately. An export includes only committed changes. If local summaries fail to save, check storage and reopen to retry. Missing blocks prevent opening a journal. Keep the affected installation intact and use an independent backup or a verified Drive copy on another updated installation.

For a restore rehearsal, create a separate browser-only journal in a clean profile. Choose **Storage and AI → Import** and open the encrypted backup with its original passphrase. Verify the latest meal, daily totals and report archive again after reloading. Import merges revisions. Never test a restore in a live journal. To roll back to an older client, use a compatible pre-upgrade backup in an isolated profile and retain the updated installation for later edits.

## Verify with synthetic data

Run `node --test test/large-journal.test.mjs test/cloud.test.mjs test/journal-sync.test.mjs test/report-reliability.test.mjs`. All tests should pass without accounts or paid requests. The ten-year fixture contains 10,956 meals. Two offline clients compute local reports, merge their histories and verify a v1 backup restore. This exercises simulated storage and Drive. It cannot predict device capacity or verify a live provider.
