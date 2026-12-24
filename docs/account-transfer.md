# Move a journal to another Google account

Use **Settings → Backups & export → Move to another account**. You can also move between browsers without connecting Google Drive. Keep both journals and their separate recovery keys or passphrases until you have checked the result.

1. **Export from the source.** Finish edits, sync the journal and saved chats, and close other devices. Choose **Export transfer file**. Check Downloads for the `.transfer.enc` file. Store it separately from the original key. The file contains the saved history available in this browser. Offline changes elsewhere need to sync first.
2. **Open the destination.** Choose **Switch Google account**, then select the other Google account. Check the account shown before continuing. Unlock an existing journal with its own key or create and verify a new recovery key for an empty account. Back up an existing destination before merging. For another browser, open the destination there and move the encrypted file privately.
3. **Review.** Return to the same settings panel and choose **Import transfer file**. Enter the *source* recovery key or passphrase. Check the destination, counts, matching records, deletions, conflicts and chat sync status. Cancel to leave the data unchanged. If the combined chat history exceeds the destination limit, increase it in Chat history and review again.
4. **Merge and verify.** Choose **Merge transfer**. Menumoir saves with the destination key and reads back the encrypted journal and chats. A repeated import with no changes offers **Verify copies**. Resolve competing edits before relying on totals. Review Overview, budget, Chat context and automatic Yummary settings. Check Drive and chat sync separately, then reopen the destination to confirm the records you expect.
5. **Return to the source.** Switch Google account again or lock the journal and choose **Back to saved journal** or **Open original saved journal** if available. You may need to reconnect Drive. The source remains intact. Switching back leaves the merged destination in place.

## What travels

- All journal revisions, including edits, deletions, saved drafts, meal follow-ups, nutrient values, goals, targets, Yummary reports, model preferences, schedule history, Overview, budgets and usage metadata.
- Saved conversation text, context selections, photo counts and deletion markers. Deleted conversations stay deleted, including when a destination has an older copy. Chat capacity and sync follow the destination's settings.
- API credentials, Google grants, membership, recovery material, device trust, AI approvals, local privacy activity, photo files and temporary conversations stay out. Private information typed into notes or messages remains part of that text.

A merge with changes clears local automatic AI approval. Active schedules receive a new paused revision, preserving the original history. Competing revisions stay unresolved. Review the schedule before opting in again. The transfer makes no AI request. Normal Drive sync can send the merged encrypted data and deletions to the destination account.

## Interrupted transfers

The journal and chats use separate stores. A journal save may succeed before a chat failure. Keep the file, close other tabs, correct any storage or chat capacity issue, reopen the destination and import the same file. The preview matches immutable revisions and chat IDs so retrying can finish the missing work. A complete copy of a meal revision can restore follow-up details or manual protections omitted by older clients. Other inconsistencies in the same revision or chat turn block the merge. Keep both backups if this happens.

Local verification covers saved browser data. It cannot confirm that a download reached disk or that Google received a copy. The transfer file limit is 192 MiB. Each store still has its own capacity and browser quota. Large files may require a device with more memory.

## Implementation and isolated checks

The [transfer module](../src/portable.mjs) uses the existing authenticated v1 envelope with the distinct purpose `Menumoir:account-transfer:v1`. Its encrypted payload holds version 1, journal events, projected chats and chat deletion IDs. Only the destination journal and chat stores receive re-encrypted data. Existing single-store backups retain their formats.

Run `node --test test/portable*.test.mjs` with Node 24.13+. Synthetic keys, mock storage and local chat controls exercise account return, preview, fresh and existing destinations, conflicting edits, changed keys, stale writes, consent, partial retry, readback failure, segmented history and both bundled entry routes.
