# Privacy Center

Open **Settings → Privacy & Security**. Below **Face ID**, **Recovery options**, **Change password**, **Google recovery** and **Maximum Privacy**, expand **Where your data goes** to see the current journal, device access, available AI routes and automatic report status when applicable. Expand a recipient to see the relevant controls. Reviewing these settings uses local state. It costs no AI credits and makes no test request. Other work, including sync or an approved schedule, can continue independently.

A connected route describes the current configuration. It cannot establish that a key still works or that a service is reachable. See **This device & Google Drive** for the most recent membership and recovery checks. A missed key sync leaves the Drive copy unverified. Reconnect and sync before relying on it. A local storage error means the app could not inspect the setting.

## Access and retention

Open **Retention & deletion** for shortcuts. Choosing a shortcut opens the existing control. Read its scope before confirming a change.

| Data | Access and trigger | What you can remove and what may remain |
| --- | --- | --- |
| Journal and AI usage | This browser stores encrypted revisions. Drive sync copies them to writer files. Unlocked code can read the journal. | Deleting a meal hides it from active views. Previous revisions and AI usage, including temporary chat usage, can remain in history and backups. [Storage](../STORAGE.md) |
| Google address | With two or more journals in this browser, a shortened address such as `se…@example.org` is kept readable for each Google Drive journal. The locked page shows it. The full address is only kept encrypted. | It is removed with the journal, or when only one journal is left. **Log out** keeps it. [Accounts](../src/accounts.mjs) |
| Photos | The local cache stores compressed, encrypted photos when enabled. The provider receives images selected for a request. | **Photo cache → Clear photo cache** clears this journal’s cached images here. Originals, descriptions, in-memory attachments and submitted copies are separate. [Cache](../src/photo-cache.mjs) |
| Chats | Saved text and context are encrypted separately. Eligible chats sync with Drive. Temporary chats stay out of saved history. | **Chat history → Don’t save → Save** removes saved conversations after confirmation. Single deletions are available in Chat. Synced deletions propagate by ID. Old revisions, backups and offline devices may retain copies. [Chat](../CHAT.md) |
| Local activity | Optional, encrypted per journal in this browser. Events can be missing around lock, unlock and storage failures. | Turn off recording to stop new entries. **Review activity → Clear activity** clears earlier entries. It leaves usage and service records intact. [Local activity](../src/privacy-activity.mjs) |
| [Usage counts](../src/privacy.html#usage-counts) | Basic counts can start on for a first journal in parts of the US. Skip them during setup. The unlocked main app shares generic visit, referral, save and favorite counts with OpenDoers through Cloudflare. Daily totals also group device and browser types. Return visits require permission. | Turn off **Return visits** to clear local activity markers and permission, which expires after 180 days. Turn off **Basic usage counts** or choose **Keep counts off** to stop both. This browser remembers the refusal. Daily totals remain for up to 90 days. |
| Provider credentials | A personal key goes to its provider. The default is this tab. You can save a separate encrypted copy in this browser or opt in to Drive key sync. VIP uses a managed key. | Lock or reload to forget a tab key. Under **Provider & model** select the personal provider, then remove the browser copy here or the synced copy while connected to Drive. Older revisions can remain. Revoke an exposed key at its provider. [Key storage](../src/drive.mjs) |
| AI requests | Personal prompts go directly to the selected provider. VIP content passes through Menumoir to OpenAI. | Disabling background processing changes future requests. For stored OpenAI responses the client uses an in-memory response ID to request deletion. Interrupted work can miss cleanup. Even a successful acknowledgment covers only that response. Provider policies still apply. [Recovery and cleanup](../src/background.mjs) |
| Membership | Each authenticated membership call performs another Google Drive ID and email lookup. This includes status, invitations, VIP operations and Drive Yummary reservations even with a personal key. The Worker receives an account hash and admin flag. | D1 holds invitation and account hashes, redemption times and combined account/period hashes with reservation times. The app offers no automatic expiry or self-service deletion for these rows. Contact OpenDoers about records without including secrets. [Account check](../functions/oauth/member.js) · [Reservations](../vip/worker.mjs) |

## Before leaving

1. Save edits. Sync all devices and test separate encrypted journal and chat backups with the original secret in an isolated browser. See [restore instructions](portability.md).
2. Remove any browser or synced keys you no longer want. Use **Change password** to update the current journal. Open **Google recovery** to review or remove security questions. Earlier credentials can still work on old copies.
3. Stop sync on every device before removing Drive files. Check the Menumoir folder, Backups, Trash and hidden app data. Revoking Google access leaves existing files in place.
4. Review downloaded files and external copies. Clear site data only after checking every journal in this browser. This can destroy unsynced work. Logging out leaves encrypted files and may leave a system passkey.
5. After an error, check storage, reconnect and inspect the result before trying again. An offline device can still hold data. The client cannot certify erasure at Google, an AI service, D1 or in operational logs.

## Verify the build

The welcome screen, Privacy Center, App updates and [script-free notice](../src/privacy.html) link to the fixed upstream repository. **Current source** uses the full Git revision embedded by the [builder](../build.mjs) for that page. **Latest source** follows main and can differ. Local edits, archives or customized previews can leave the current revision unavailable. The links include no journal identifier, query or referrer. Opening one contacts GitHub.

Use the [privacy disclosure](privacy-review.json) and [signature verification guide](release-verification.md) at the intended revision. An attestation identifies a publishing workflow and digest. It does not establish the behavior of a live service, subsequent code or browser extensions.

## Synthetic checks

Run with Node 24.13.0 from the PWA root.

```sh
node --test test/transparency*.test.mjs test/privacy-summary.test.mjs test/privacy-activity.test.mjs test/photo-cache.test.mjs test/chat.test.mjs
```

Expect zero failures, no raw identifiers or errors in the overview, independent status reads after switching journals, working navigation on both routes and honest source fallbacks. During browser review, use fictional journals. Tab through each shortcut, return to settings, try a canceled cleanup and verify that the old data remains. Repeat with unavailable storage and a narrow viewport. These tests cannot verify a third party’s retention.
