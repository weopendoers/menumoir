# Local recovery

You can keep using your journal without OpenDoers, Google or an AI provider. You need a trusted copy of the source, Node.js 24.13.0, the files below and their original recovery keys or Passwords. The reader runs without a browser, network, package install or sign-in.

## Before leaving a host

1. Finish edits. If you sync, wait for **Synced** and check **Chat history** separately on each device. Preserve files from any device with offline changes. A backup contains only committed records available here.
2. In **Settings → Backups & export**, choose **Export encrypted backup** for the journal and **Export encrypted chats** for saved conversations. Keep the files with their dates and store the original recovery keys or Passwords separately. A later key change leaves older files unchanged. Face ID and account recovery cannot unlock these downloads independently.
3. For a copy you can open in another tool, expand **Export readable data** for journal JSON or meal CSV. The reader below also produces chat JSON. Anyone with readable files can see their contents. Keep them on private encrypted storage, outside the repository and cloud-synced folders.
4. Test the files before clearing anything. Keep a second offline copy. If you only have downloaded Drive snapshots, preserve every Journal and Chats writer file. Check each individually, then merge all available files of each type in an isolated journal. A single file may contain only recent edits or may lack the latest changes. Include every changes file as well as every full snapshot. Hidden account data, recovery files and browser storage indexes are unsuitable for import.

## Pin a local copy

On a computer with Git and Node.js 24.13.0, use a trusted checkout of the [public source](https://github.com/weopendoers/menumoir). Review the exact commit before running its code. Save that independent checkout and a compatible Node installer while they are available. No package download is needed to run the app. From the repository root, use a new private directory outside the checkout. Replace the example revision and directory first.

```sh
set -eu
revision=$(git rev-parse --verify 'REVIEWED_COMMIT^{commit}')
location="$HOME/Menumoir-$revision"
mkdir -m 700 "$location"
git init -q --template= "$location/app"
GIT_ALLOW_PROTOCOL=file GIT_NO_LAZY_FETCH=1 git -C "$location/app" fetch --no-tags --depth=1 "$(pwd -P)" "$revision"
cd "$location/app"
git checkout --detach "$revision"
test "$(git rev-parse HEAD)" = "$revision"
git status --short
PORT=47932 node server.mjs --offline
```

The fetch reads only the local repository. This independent checkout keeps the exact commit for builds that display source information. Check that the status is clean. Open [the pinned local app](http://127.0.0.1:47932/). Use a dedicated port and profile. Stop the server with Ctrl+C. To restart, return to the same checkout and repeat the last command. Keep using the same hostname, port and profile. Browser data belongs to that origin. It is separate from the checkout, any other local port and the hosted journal. Keep exporting backups.

The server binds to loopback and serves only the built app. Offline mode leaves the Google client ID blank, disables rehearsal routes and restricts app connections to that origin. Create and unlock browser-only journals locally. The hosted app is required for online Password recovery. The offline reader below can still open existing backups with their original credential. It serves the same code until you replace the source. A hosted change cannot update this origin. Manual logging, charts, saved reports, saved chats and backup checks work without the internet. Sign-in, sync and AI require online services. External links can still navigate away. Disconnect the network for an isolated rehearsal. Never enter provider keys for this workflow.

A pinned copy misses later fixes. To test an upgrade, keep the old copy and port, check out the reviewed new revision separately, choose another unused port and restore copies of the backups. Never reuse the port for unrelated code. Browser storage and the offline cache can be evicted. Keep the source and verified backups independently.

## Verify or read a file offline

From the trusted source directory, substitute your filenames and enter the original recovery key or Password at the hidden terminal prompt. Do not pass secrets as arguments or environment variables.

```sh
node scripts/read-backup.mjs journal /path/to/journal.enc
node scripts/read-backup.mjs chats /path/to/history.chats.enc
```

A successful check authenticates and decodes that file and prints counts only. Compare them with what you expect. Nonzero conflict or incompatible counts need review in the app. No check can detect a missing newer snapshot or prove who supplied a file. Wrong type, wrong key or Password, unsupported data or damage can prevent reading. Keep the originals intact.

For **unencrypted UTF-8 JSON**, supply a new output filename explicitly. The reader refuses to overwrite a file. Journal conflicts block readable export until resolved.

```sh
node scripts/read-backup.mjs journal /path/to/journal.enc --write-json /private/location/meals.json
node scripts/read-backup.mjs chats /path/to/history.chats.enc --write-json /private/location/chats.json
```

## Restore into a separate browser

Use a fresh profile at the hosted app or in the isolated rehearsal with fictional data. On the welcome screen, expand **Restore a local backup**, choose **Create journal for restore**. Set a new journal Password for this browser. Keep the original key or Password to open the backup. Keep the original installation intact. In **Settings → Backups & export**, use **Import backup → Review backup → Add to journal** for journal files. If the preview shows recovered follow-up details, check the affected meals and their saved manual protections after reopening. Verify meals, pending entries, goals, daily totals, reports and conflicts. Check the imported schedule before enabling any paid AI.

Use **Import chats → Review backup → Merge chats** for conversations. Compare the counts and the destination shown. Cancel if anything looks unexpected. If needed, increase **Chat history → Save conversations** before merging. The default is five. Deleted IDs prevent an older backup from reviving conversations. Review an older copy separately using the offline reader if you need to see its text. Importing into a journal with chat sync enabled propagates changes and deletions to Drive. Browser-only imports stay local until you enable chat sync.

Lock, reload and unlock with the new journal Password. Compare the same records again. Import the same files a second time and expect no additions. A failed local write, changed tab or changed preview calls for a fresh review. Keep backups and free space elsewhere if storage runs low. The file limit is 96 MiB, or 192 MiB for a locked copy of a large journal. Drive chat sync has a smaller 3,500,000-byte limit.

## Understand the formats

[Account transfers](account-transfer.md) combine encrypted journal history and saved chats. Use them to merge into another journal. CSV can prefix a cell with an apostrophe to prevent a spreadsheet interpreting it as a formula. Use JSON to read original text.

| File | Contents and limits |
| --- | --- |
| Journal v1 `.enc` | Full revision history, including edits, deletions, settings, drafts, reports and usage metadata. Each revision has an immutable `rev`, stable record `id`, `parents`, `edited` and `value`. A null value marks deletion. Conflicting heads stay out of totals until resolved. |
| Locked copy of a large journal `.enc` | Made only by **Forgot password? → Download encrypted copy** when the browser keeps the journal in blocks, above about 2 MB. Holds the same history, still encrypted with the forgotten Password. See [the block format](#locked-copy-of-a-large-journal). |
| Journal JSON | Current resolved `entries`, `units`, `goalNote`, `goals`, `reportSchedule`, `reports` and optional `aiUsage`. Omits drafts, incompatible items, layout, history and deleted records. Meal CSV is a spreadsheet view with units in headers and no stable IDs. Use JSON for joins. |
| Chat v1 `.chats.enc` and chat JSON | Saved `chats` with IDs, titles, selection settings (`choice`), activity times and `turns`. Each turn carries its ID, time, question (`text`), answer, photo count and optional stopped flag. Older histories can have sequence numbers in place of millisecond timestamps. `deleted` contains IDs only. The file records the source limit, while import preserves the destination limit. |

Match selected meal IDs in `choice.ids` with `entries[].id`. A deleted or absent meal can leave a selection without a match. Use `local` with `offset` for the instant and `zone` for the recorded time zone. A missing or unknown offset can leave a repeated local hour ambiguous. Match `nutrients` keys to `units[key].unit`. Absent or null amounts are unknown. Zero is a measurement. The [round-trip test](../test/chat-backup.test.mjs) reconstructs two selected breakfasts totaling 52 kcal across a repeated clock hour.

Both encrypted files use the existing [v1 envelope](../src/core.mjs) with separate authenticated purposes for the [journal](../src/journal-backup.mjs) and [chats](../src/chat-backup.mjs). Chat import merges immutable turns by ID, rejects contradictory turn contents and uses independent rename and selection timestamps. Deletions win. Neither backup includes device trust, recovery material, saved API credentials, temporary conversations or photos. Text may describe images or contain anything you wrote. Usage metadata for temporary requests stays in the journal. Readable exports cannot restore revision history.

### Locked copy of a large journal

The app cannot join the encrypted blocks of a locked journal into one v1 file without its Password. It copies them as they are into one JSON object. **Forgot password? → Restore a backup**, **Import backup** and `read-backup.mjs journal` accept the file with the Password that was in use when it was made. An unlocked journal of any size still exports the v1 file.

| Field | Meaning |
| --- | --- |
| `type` | `menumoir-journal-blocks-v1` |
| `count`, `size` | Number of blocks, and the total characters of the index and all block texts |
| `hash` | SHA-256 in hex of the UTF-8 JSON array `[type, index, size, [[id, hash], ...]]`, with the blocks in file order |
| `index` | A v1 envelope as text, sealed for `Menumoir:journal-index:v1`. It decrypts to an ordered list of `{id, count, size}` |
| `blocks` | `{id, hash, data}`, sorted by `id`. `hash` is the SHA-256 of `data`, a v1 envelope as text sealed for `Menumoir:journal-part:v1:` followed by its `id` |

The file contains no key, Password, account or readable record. Block count, sizes and random IDs are visible. Readers check the limits, fields, order, count and every hash before trying the Password, then decrypt the index and its blocks in index order. Blocks the index does not name are leftovers of earlier saves or another local copy with the same key. They are ignored.

Versions without this format refuse the file as a wrong or invalid backup and change nothing. Use a current version or the reader above. Keep a copy of the source with the file if you plan to store it for long.

## Stop using a host

After verified recovery, pause sync on every device under **Storage & sync**. For removal, review your visible Drive folder, backups, Trash and hidden app data, then revoke the app's Google access. Clear old site data only after checking the destination and retaining the copies you want. Removing an installed shortcut alone can leave browser data. Check old downloads, other devices, password managers and provider accounts separately. An export, logout or revocation does not erase prior copies or requests. See [Storage and recovery](../STORAGE.md) and [Chat](../CHAT.md).
