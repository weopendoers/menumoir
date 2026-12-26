# Menumoir

**A lifetime of meals, one day at a time.**

Keep a food journal on your phone or computer. Review an AI estimate from a photo or a few words, repeat a favorite meal or enter nutrients by hand. Track nutrients over time and revisit your meals in Yummary reports.

[Product overview](docs/product-overview.md) · [Chat and privacy controls](CHAT.md) · [Storage and recovery](STORAGE.md)

[Open Menumoir](https://menumoir.weopendoers.org/) · [Try sample meals](https://menumoir.weopendoers.org/demo) · [Privacy and data use](https://menumoir.weopendoers.org/privacy) · [About the project](https://weopendoers.org/everyday-ai/meet-menumoir/)

Menumoir is an installable web app maintained by [OpenDoers](https://weopendoers.org/). This repository contains the browser app, optional Google Drive sync, hosting functions, invitation service and synthetic tests. A browser-only journal can be created without a Google account. You can log meals without an AI key or Drive sync.

## Run locally

Use Node.js 24.13.0 or a later Node 24 release. The app has no runtime package dependencies. From the repository root, run

```sh
npm run verify
node server.mjs
```

`npm run verify` runs the synthetic tests, builds the app and checks the generated manifest with `shasum` on macOS or Linux. CI runs this command on pull requests and pushes to `main` without secrets or deployment access. A separate [production job](docs/setup.md#approved-github-releases) waits for approval after checks pass on `main`. A passing run has zero failed tests and all listed files pass checksum verification.

Open [the local app](http://127.0.0.1:47931/) to explore the sample. For journal setup and recovery, run `node test/restart.mjs` and open [the isolated rehearsal](http://127.0.0.1:47945/). Use a simulated Google account and fictional journal data. Stop either server with Ctrl+C.

To keep one version under your control, [pin an offline copy](docs/portability.md#pin-a-local-copy). [Community review](docs/setup.md#community-review) explains how to reproduce a build from a Git commit and test recovery with fictional records.

**Try the sample.** Open [the local sample](http://127.0.0.1:47931/demo) or choose **Explore with sample meals**. The [guest entry](src/sample.mjs) uses the same journal and interface with [90 days of fictional meals](src/sample-journal.mjs) in memory. Load it online. Update installed copies to 1.3 or later to preview Chat, meal photos and Settings. The sample accepts no credentials and sends no AI requests. Choose **Log food → Log again**, search past meals for “Apple and peanut butter” and save it. Today’s total goes from 1,470 to 1,660 kcal. Reload to start again. Run `node --test test/sample.test.mjs` to check the example and isolation.

**Repeat a meal.** Open **Log food → Log again**. Select the star next to a saved meal to keep it in **Favorites**. **Frequent** ranks repeated meals by distinct days in the last 30 days. Select a meal to review the copy before saving. [How reuse works](docs/product-overview.md#reuse-or-compare-a-meal)

**Try a first entry.** In a new journal, add “Test oats” with 185 kcal by hand. The daily calorie total should be 185 kcal. Change the entry to 210 kcal. The total should become 210 kcal. Reload, unlock and check that the edit persisted. The [two-device test](test/cloud.test.mjs) also exercises edits, conflicts and deletion.

Overview shows a dash for an unrecorded nutrient and `0` for a recorded zero. If you try to leave a meal with unsaved changes, choose **Keep editing** to return to the form or **Discard changes** to leave.

## Where your data lives

- **This browser only** keeps an encrypted journal in this browser profile. Clearing site data can erase it. Download an encrypted backup first.
- **Google Drive** synchronizes encrypted files between devices. Go to **Settings → Storage & sync → Open in Google Drive**. Look in **My Drive / OpenDoers / Menumoir** for journal snapshots, a README and a Backups folder. Menumoir makes these folders on the first sync. Keep both folders private and in place. See [Drive location and recovery](STORAGE.md#google-drive-location) for older journals. Moving or deleting a journal file can interrupt sync.
- **Saved chats** have a separate opt-in when you first merge a browser-only journal into Drive. The checkbox starts unchecked. You can enable chat sync later in **Chat history**.
- **Restore a local backup** on the welcome screen starts a new journal in this browser, also beside a journal kept with Google Drive. Set a Password for it and use the backup’s original Password or recovery key to review the merge.
- **Export encrypted backup** saves your revision history. **Import backup** merges it using the recovery key or Password in effect when the backup was made. **Export readable data** downloads plaintext JSON or CSV. Keep those files private. Synced provider credentials stay in separate private app storage.
- **Export encrypted chats** downloads saved conversations separately. **Import chats** previews the merge and any deletions. [Local recovery](docs/portability.md) explains how to verify both backups and read them without a hosted account.
- **Set a Password** creates an encrypted journal. Use at least six characters and keep it separate from backups. Turn on Face ID or link Google and add security questions if you want to reset a forgotten Password.

The browser can log meals and display local charts offline after installation. Sync, sign-in and AI require a connection. A closed app cannot guarantee scheduled work. Estimates vary with lighting, portions and ingredients. Review them before saving. The journal does not retain photos. Selected photos or text go to the chosen provider when you request an estimate. You can include up to three past meals as references, sharing their names, notes, nutrient amounts and manual field markers. Search and Log again run locally. Provider charges may apply.

### Choose app updates

Open **Settings → App updates & offline** or **Install & updates** on the welcome screen. **Current version** shows what you’re running. Expand **Version history** to read earlier notes. [Version numbers](docs/versioning.md) distinguish major changes, compatible additions and patches. **Ask before switching** is the default. Choose **Check for updates** to see progress as Menumoir checks for a release, downloads any new files and verifies them. Review the changes, privacy effects and costs.

To switch now, save your edits, finish pending work and close other Menumoir windows and tabs. Choose **Update & Reload** in the window you want to keep. Unlock again if asked, then check **Current version**. You can also defer, skip or schedule an update. See [version choices and recovery](docs/product-overview.md#app-updates-on-this-device) for offline use and rollback.

**First upgrade from an older version.** If the download offers **Use on next launch** but no **Update & Reload**, save your work, schedule the switch, close every Menumoir window and tab, then reopen. You’ll need this extra step once. A new release cannot change the buttons or wording in the version you’re already running.

### Review a meal estimate

Choose **Settings → AI → Meal guidance**. Quick skips optional questions. Balanced, the default, asks at most one question when the answer could substantially change the estimate. Detailed allows up to two. The preference travels with your encrypted journal. Changing models from an older client can reset it to Balanced.

For example, describe a bowl of oats. **Assumptions & uncertainty** may show an assumed serving size. Choose an assumption to correct it, pick a suggested answer or add a label photo. Review the text and photos before requesting an update. **Skip** hides the questions. **Save entry** saves the current estimate without another request. If AI cannot identify the food, add details or save the new meal as pending.

- **Adjust whole portion** scales the current estimate locally. Choose 50% for half of every item. Check the changes and undo if needed. Manual fields stay fixed and unknowns stay blank.
- **Choose photos** adds before photos or other references. **Leftovers** below **Estimate nutrients** adds after photos. The adjacent **References** button opens past meals. Submit both in one request or opt into sending earlier photos in a follow-up. Include the same plate and a similar angle. Leftover photos stay out of the local cache. Add them again for a fresh comparison.

### Follow up on a meal

Choose **Follow up** while reviewing an estimate or reopen a saved meal. Describe a change, add photos or do both. For example, try “I also had an apple” followed by “I only ate half the oats.” By default, **Update estimate** opens a review. If Food Log review is off, it sends the update directly. Earlier photos are optional and count toward the eight-photo limit. To estimate the meal again from them alone, check **Include earlier photos** and leave the text empty. If the estimate needs clarification, edit the update and send it again.

Review the nutrient changes, undo the last update or continue with another follow-up. **Save entry** or **Save changes** commits the result to one meal at its original time. Closing the editor with unsaved updates asks you to confirm. **Reanalyze** starts over and clears the current follow-up list on save.

For additions the app sums the previous and extra amounts. If either is unknown, the total is unknown unless a manual value is protected. Corrections use revised totals and keep marked manual values by default. Older AI estimates may have manual changes that were never marked. Check the differences before saving.

The encrypted meal and readable JSON include the original description when available and the latest 12 updates with text, photo counts and change summaries. Older app versions can omit this information. Sync or import an encrypted backup to restore follow-up details and saved manual protections when the same revision is still complete in another copy. Update all devices before editing across devices. See [storage and recovery](STORAGE.md#recover-a-journal).

### Privacy & Security

In **Settings → Privacy & Security → Usage counts**, review **Basic usage counts** and **Return visits**. Basic counts of visits, save outcomes and Favorites can start on for new journals in parts of the US. Skip them during setup. Older journals with sharing off stay off. Return visits require your permission. Turn off Basic usage counts to stop both for this browser. [What the app sends and keeps](src/privacy.html#usage-counts)

Start with the [Privacy Center](docs/privacy-center.md) for access, retention, deletion and links to the source saved here. Choose [Maximum Privacy](docs/maximum-privacy.md) for local use or [end the session when away](docs/device-lock.md) to drop open keys. For a new account, [transfer your encrypted journal and saved chats](docs/account-transfer.md). You can [check the release signature locally](docs/verify-in-app.md) or [build a fixed personal copy](docs/independent-release.md).

Open the gear in the header for **Settings**. On phones, choose a category and use Back to return to the list. On larger screens, choose a category on the left. **Lock journal** and **Log out** are at the bottom of the list. The lock in the header, beside the gear, locks the journal at once. The storage indicator in the header opens **Storage & sync** directly. Choose **Backups & export** for imports, downloads and transfers. A date there indicates the last Drive backup verified here. Choose **Privacy & Security** to find **Face ID**, **Recovery options** and **Change password** at the top, followed by **Google recovery** and **Maximum Privacy**. **Auto-lock** sets the minutes. Open **Device lock options** for the app preview and ending the session. Farther down, expand **Where your data goes** to check device access, the last known recovery setting, journal and chat sync, photo retention, AI destinations and loaded keys. The panel uses saved settings without contacting a provider. **Data activity** is off by default. Enable it to keep up to 50 encrypted events for this journal here. [Activity storage and checks](STORAGE.md#local-activity) explains what is recorded and what clearing removes. **Chat history** here changes retention and sync without listing conversation titles. Open Chat to manage individual conversations.

Enter earlier credentials and generated recovery keys in the **Password** field. Choose **Forgot password?** to verify Face ID on an enrolled device or sign in to the linked Google account and answer one security question. In **Settings → Privacy & Security → Google recovery**, review or re-enroll after unlocking. Keep the original browser data or a backup for a browser-only journal. Without the Password or a reset, its entries cannot be read. **Forgot password?** then offers **Restore a backup** and **Start a new journal**. A backup is checked with its original Password before anything is erased. Both let you download an encrypted copy of the locked journal. The locked journal, its chats and its photos are erased from this browser only after you confirm and set a new Password. A large journal uses a second encrypted copy format that needs this version or later to restore. For a journal that syncs, sign in with its Google account. Without security questions, or without the right answer, you can then delete the journal from Google Drive and this browser and start a new one. Your other devices lose their copy when they next connect, so check them first. A browser-only journal with linked Google recovery stays in place. [Password and backup recovery](STORAGE.md#recovery-keys)

The app and these guides differ in one word: guides say Face ID, while the app names the check your device uses, such as Touch ID on a Mac, Windows Hello on a PC or Device Unlock elsewhere.

Open **Settings → Privacy & Security → Set up Face ID**. Confirm the recovery key or Password once, create a passkey and verify it. A compatible platform authenticator and WebAuthn PRF support are required. If setup fails, the previous setting remains in effect. A browser that was already trusted will still open automatically.

- Menumoir requests Face ID automatically when opening a locked journal. If the browser requires a tap or you cancel, choose **Unlock with Face ID** to retry. The system may allow a passcode or another screen lock. Use your recovery key or Password if the passkey is unavailable. That fallback leaves device protection in place.
- With Face ID on, **Update & Reload** can keep your open journal unlocked for this one update in the same window. Lock first if you want a fresh check. A scheduled update or reopening still requires verification. Session API keys are cleared. See [device protection](docs/device-lock.md) for conditions and limits.
- **Auto-lock** covers the journal after one minute without use or away, with or without Face ID. Enter another whole number of minutes in **Settings → Privacy & Security**, or 0 to lock immediately on leaving. The tab keeps its work and keys in memory, and unlocking returns to them. With Face ID on, returning starts verification automatically.
- **Refreshing** an open journal before it is due to lock keeps it open. The browser can clear the memory this needs, and then Menumoir asks for your Password or Face ID.
- **Hide app preview** covers content during the delay when the browser reports that the app is hidden. Operating system previews can appear sooner.
- **Lock journal**, in the header or at the bottom of Settings, ends the open session in every tab of this browser. A tab with open or unsaved work is covered instead, and needs Face ID or the Password to continue. The encrypted Google Drive connection stays in this browser, so sync continues after the next unlock. With Face ID on, the protected key also stays available for verified reopening. With ordinary trust, locking removes trust.
- **Turn off Face ID** needs the current recovery key or Password and fresh verification with the enrolled passkey. It removes the stored device key. Menumoir cannot delete the passkey from your password manager.
- **Log out** removes the Google Drive connection and any saved journal key. Choose it on a shared computer. Each Google account used in this browser has its own connection, so log out of each one. A local credential identifier and verifier remain. With two or more journals in this browser, a shortened address such as `se…@example.org` also remains to tell them apart on the locked page. It is removed with its journal, or when only one journal is left. After logout or rotation, use **Restore Face ID** with the current recovery key or Password and original passkey.

Each browser profile enrolls separately, even if a password manager syncs passkeys. Face ID protects only the local copy of the key. Drive journals and backups keep their existing encryption. On another device, connect the same Google account and unlock with your Password or a previously generated recovery key. If you enrolled, you can also use Google plus a security answer. Set up Face ID separately there. Browser-only journals require a backup transfer or Drive sync.

Run `node --test test/passkey.test.mjs test/cloud.test.mjs` for mocked credentials, failure paths, offline edits and cross-device synchronization. Before release, test real passkeys on supported devices with fictional journals, including cancellation, offline reopening, backgrounding and both entry routes.

### Delete data or your account

Open **Settings → Privacy & Security → Data & account**. **Delete all personal data** erases the selected journal and keeps any Menumoir VIP membership. **Delete account** also ends VIP membership and removes the Google Drive connection. Your Google account stays available. Only the data action appears for a browser-only journal. After you stop Drive sync, both actions still cover your files in Google Drive. **Delete only from this browser** then removes the copy here and keeps those files and your account. Export a backup first if you want a separate copy.

Deletion covers saved journal history, drafts, settings, chats, photo caches, device access and saved API key copies. For a Drive journal, it also covers Menumoir files, backups and hidden app data accessible to the authorized account, including applicable files in Trash, plus account-linked Yummary reservations. Google asks you to sign in once more with the same account before the files in Google Drive are deleted. Choose **Finish deleting** on the start page if you stop before that. The operation pauses sync and scheduled AI and can resume after an interruption. Sign in again to set up a fresh Drive journal.

If you set up online Password recovery for a browser-only journal or the first save was interrupted, reconnect and enter the current Password when deleting your data. If you changed your Password offline, Menumoir checks both versions before clearing this browser. If deletion stops, keep the browser data intact and retry.

Other devices can still hold local copies while offline. When an old device reconnects, the previous Drive generation cannot join the new journal. For a large encrypted copy, Menumoir can ask for its old recovery key to identify the browser blocks to erase. Independent exports, password manager passkeys, files outside Menumoir’s Drive permissions and data held by AI providers have their own removal controls. Older Yummary reservations without an account link cannot be selected for individual deletion. Menumoir keeps Drive folders that might contain unrelated files. To invalidate an API key outside Menumoir, use the provider’s key settings.

### AI settings

AI is optional. A new journal opens on **Overview**, where you can choose **Set up AI** or **Continue without AI**.

Under **Settings → AI → Provider & model**, enter a personal OpenAI or Gemini key. Keep it for this tab (the default), choose **Save encrypted in this browser**, or opt in to a separate encrypted copy in Google Drive. Choose **Use key**. A browser key works after you unlock this journal, even while Drive is catching up. Requests still need a connection to the provider and can cost money. Keep a separate copy of your key. Journal backups exclude it.

By default, **Review before sending** opens for manual AI requests outside Chat. It shows the recipient, model, billing, storage, your text and actual re-encoded photos in plain words. **Show exactly what is sent** opens the address, complete messages, instructions and available output schema. VIP goes through OpenDoers to OpenAI. Its provider prompt is reconstructed locally using the shared Worker code. Choose **Cancel** or press Escape to return without sending, recording an attempt or reserving a report. Installing an update grants no AI permission.

To skip future reviews for one kind of request, check **Don’t ask again** and choose **Send**. Food Log (estimates, reanalysis and follow-ups), manual Yummary, Daily targets and API test each have their own choice. If you enable AI repair, **Reformat reply** and **Retry original request** each have a separate choice across features. Skipping either review allows that step to run without another prompt and incur extra charges or use VIP quota.

In **Goal → Suggest daily targets**, check any suggestion marked **Check against your goal**. Confirm the nutrient, amount and unit, then select it individually if it fits. **Select all verified changes** skips these rows. Editing and applying the draft make no additional AI requests.

Choices apply to this journal in this browser. A different provider, VIP route, background processing setting or storage mode requires a new review. Restore individual reviews under **Settings → AI → Review before sending**. Maximum Privacy clears these choices and requires review every time.

VIP quota and personal OpenAI background processing start off. Older settings could contain default values saved by unrelated edits, so re-enable these choices explicitly if needed. [Chat](CHAT.md) normally sends directly. Maximum Privacy requires a separate review. New chats include your saved goal, daily targets and up to five prior turns with available photos. Meals start off. Tap the line under the message box to change or remember your choices for this browser. Existing chats keep their saved selections unless the choices are updated through sync.

If Drive sync changes an open chat's sharing choices or removes the conversation, Menumoir keeps your draft and photos and asks you to review the scope before sending.

Open **Settings → AI → Provider & model** to choose the default provider, model and thinking level or Manual only. **AI features → On demand** lets you set different models and effort for food logging, Chat and target suggestions. Save those choices separately from the schedule under **AI features → Yummary**. **Usage & cost** shows provider-reported token counts, saved rate estimates, separate VIP usage and optional monthly budget alerts or pauses. See [AI usage and cost](docs/ai-usage.md) for pricing, privacy and limitations.

**Settings → AI** remembers Manual only, the VIP quota choice and personal OpenAI background processing per journal in this browser. Provider, model, meal guidance and background processing changes save immediately. Selecting a disconnected provider does not switch the active model until you connect a key. Use key applies the chosen key immediately. Locking still forgets session keys. A saved preference never grants VIP access or syncs a key. Other devices have separate choices. If the saved preferences cannot be read, AI stays off until you review and change them.

#### Response repair

**Settings → AI → Response repair** defaults to **Local only** for each journal in this browser. The app accepts a single JSON object inside a Markdown block or simple introductory text and converts plain decimal strings in meal amounts. Conflicting keys fail validation. A missing or malformed Yummary short version can be rebuilt from the accepted report text.

To allow up to two extra paid requests, enable **Local + AI**. This covers meals, follow-ups, target suggestions and manual or scheduled Yummary. Chat and API tests are excluded. The same provider can reformat a completed but unusable reply with GPT 6 Luna or Gemini 3.5 Flash-Lite. This step sends the reply and formatting instructions. If that model explicitly says it cannot recover the content, Menumoir can retry the original request once with the original model, including any selected photos. Scheduled reports can run both steps automatically. Check each attempt in [Usage & cost](docs/ai-usage.md). Review estimates and targets before saving.

### Reloading and saving with Drive

After unlocking a saved journal, you can browse and log meals while Drive checks for updates. A personal key available here lets you estimate meals, chat and request targets using local data. Recent changes from other devices, including budget usage, may still be missing. Drive Yummary requests still require sync and a reservation.

Drive can send small edits in an encrypted changes file alongside a larger snapshot. Keep **all** journal files in the folder. For a complete portable copy, choose **Export encrypted backup**. Each save writes an encrypted copy to this browser first. **Syncing…** means the cloud copy may still be behind. Wait for **Synced** before changing devices. **Settings → Storage & sync** and **Log out** say how many meals are only in this browser. Do not clear browser data until they are synced. A new device, recovery or a key change may require an online check.

If Drive is unavailable, keep this browser's data intact. Reopening, reconnecting or choosing **Sync now** retries the merge. For temporary failures, such as no answer from Google or a full Drive, sync retries by itself while Menumoir is open and Drive is connected. The wait grows from 15 seconds to 10 minutes. The next saved meal or a new connection tries at once. If a folder is changed or shared, or Google refuses access, sync pauses to protect the journal. Address the problem and choose **Sync now**. If the Drive copy is in Trash or gone for good, Menumoir says so and asks before it puts the folder back or makes a new copy from this browser. See [a lost Drive copy](STORAGE.md#a-lost-drive-copy). See [journal storage and recovery](STORAGE.md) for capacity, upgrade and restore checks. Reconnect Google Drive if access ends. Export an encrypted backup before clearing browser data or moving to another device. A failed local save needs attention before you close the page.

Concurrent edits to one record, including an edit and a deletion, stay out of totals until you choose a version. **Meal conflict** shows the numbered versions, their modification times and differences, including follow-ups and manual protections. Expand **Full details** for the rest of a version. Conflicting targets, goals and settings use the same comparison, with readable names, units and local edit times. Review separately logged meals for duplicates. Tabs open on the same journal pick up each other's changes and keep unsaved text. After a change to the Password, account, storage location or Maximum Privacy in another tab, lock and reopen before editing. If browser data is cleared while a journal is open, keep that page open and choose **Save this journal again**. Meals, goals and Yummary come back. Saved chats, photos and API keys do not. If another journal took its place, export an encrypted backup before you lock the page.

Run `node --test test/journal-sync.test.mjs test/cloud.test.mjs test/sync-recovery.test.mjs` to check slow requests, interrupted uploads, conflicting edits, retries and late responses using fictional records.

## Develop and verify

Choose **Send feedback** on the welcome screen or in **Settings → App** to send OpenDoers a private message without an account. You can leave your reply email blank. Use fictional examples and leave out journal details and credentials.

Read [Setup and verification](docs/setup.md) for isolated account tests, self-hosting, OAuth, backups and deployment. See [the storage implementation](src/drive.mjs), [folder discovery](src/drive-folder.mjs), [export formats](src/exports.mjs) and [the offline cache](src/sw.js). Public reproducible issues with fictional inputs are also welcome in [GitHub Issues](https://github.com/weopendoers/menumoir/issues).

## License

The [MIT license](LICENSE) covers the code and technical documentation. OpenDoers and Menumoir names, logos, original illustrations, Yummary artwork and original editorial content are outside that grant. Replace brand artwork for independent distributions. Third-party materials retain their own terms, including [DM Sans](assets/DM-Sans-LICENSE.txt) and [Lucide](assets/lucide-license.txt).

### Food guide and food profiles

Open **Overview → More nutrients → Food guide** next to **Nutrient guide**. **Common foods** opens first, even with an empty journal. Browse ten categories or search in English or Chinese by food or category. The list shows the preparation used in each reference. Each reference links to its source. Switch to 100 g or enter a custom weight. **My entry** uses the latest qualifying standalone entry with an explicit weight (for example, “100 g chicken”) and nutrient values. Browsing needs no AI call and works offline. Following a source link requires a connection.

**My foods** shows bilingual cards created during Weekly Yummary. Each has an AI name, food group, nutrition tip and links to contributing journal entries. Check the original names and product labels. **Frequent** counts distinct days in the last 30 days. **Recent** includes older matches. Expand **Recent journal entries** or search for a dish by its original name to see the latest ten matching records, even before an AI report exists. Future and pending entries are excluded. If there are no cards, wait for the next scheduled AI week or choose **Yummary → Archive → Weekly** and generate or update a completed week. A manual update can cost money.

The 80 reference examples use rounded [FDA raw produce servings](https://www.fda.gov/food/nutrition-food-labeling-and-critical-foods/nutrition-information-raw-fruits-vegetables-and-fish) and [USDA FoodData Central](https://fdc.nal.usda.gov/) amounts per 100 g as displayed by [MyFoodData](https://tools.myfooddata.com/). They cover specific preparations. Match the recipe or product label before applying them. Scaling a rounded value does not increase its precision.

Choose **Yummary → Weekly, Monthly, Quarterly or Yearly → Food Profile**. Use the arrows for earlier or later available periods. Daily reports only show nutrition. The same weekly response supplies the AI profile and My foods. Edits invalidate that week's cards until a new version is generated. Earlier reports remain in Archive. Browsing never generates a new report.

Weekly AI groups equivalent foods, distinguishes flavors from products and may omit ambiguous items. For example, “Chocolate Protein” describes a flavored protein product. The model can still misclassify it. It sees up to 64 distinct, completed entry names ranked by frequency and their Monday to Sunday record counts. It can return up to 16 cards referencing those names. The weekly output ceiling is 6,000 tokens including reasoning. The journal checks references and computes counts locally. Invalid card sets leave the nutrition summary available without automatic retries. Local-only reports never guess personal foods from keywords.

The latest valid weekly cards supply longer periods, clipped by each record's local date. Matching English labels combine across weeks. Different labels may remain separate. A food counts once per logged day. Combinations count entries with the same set of foods. New foods need earlier recognized history. Coverage can be partial until a week closes or if AI reports are missing. Source percentages require a standalone entry matching a known reference and its AI label. Mixed meals and unassigned amounts stay in the denominator. Missing amounts remain unknown.

### Automatic Yummary

Local summaries catch up while the journal is open. Automatic AI requires opt-in. Select daily, weekly, monthly, quarterly and annual periods independently in **Settings → AI → AI features → Yummary** or **Yummary → Schedule**. When reports are due, the Yummary page offers a **Review** button in each browser. Nothing opens by itself. Review the provider, retention and cost there or save your choice under **Yummary → Schedule**. A schedule revision, storage change or different delivery, recovery or repair settings require a matching review. The schedule syncs with your journal. The approval stays in this browser. Switching to Manual only, changing AI privacy options or switching providers clears that approval even if you switch back. A tab-only key requires a fresh review when you reconnect. With an encrypted key saved in this browser, check **Don’t ask again in this browser** before saving to keep approval after reopening. Leave it unchecked to review again when reports are due after reopening. Clear it and save in **Yummary → Schedule** to restore that review. Replacing the key or editing the plan requires fresh approval. A synced key requires a fresh review after the encrypted key file changes. First activation covers periods due in the last seven days. After that, the app catches up from that starting point. Closed apps do not run. The goal informs analysis but is omitted from report cards. A completed AI version skips the period, even after meal edits. Use Archive for intentional updates.

The hosted Drive flow verifies sync and claims each period before contacting a provider. Initialize the membership database with both `vip/schema.sql` and `vip/yummary.sql`. All Drive accounts can reserve a period using the authenticated membership service. A reservation grants no VIP access. The database stores a combined account and period hash and timestamp. A missing coordinator blocks automatic Drive requests. Browser-only journals coordinate within the local profile. After an interrupted request, sync and check usage before manually retrying in Archive. Retries are blocked for five minutes and may cost extra.

For an isolated UI rehearsal run `YUMMARY_TEST=1 PORT=47949 node test/restart.mjs` with a fresh loopback origin. Choose second for personal or guest for VIP. Unlock the fictional journal with `Test only journal`. For VIP, choose **Settings → AI → Provider & model → OpenAI → Use VIP OpenAI quota**. Enable automatic AI and check that it creates daily and weekly reports with mock responses. In **Usage & cost** verify 2,150 tokens per request and separate VIP value. Reopen to verify no duplicate provider calls.

### Yummary inputs and archive

New AI summaries receive the full saved goal, aggregate values for every recorded nutrient, and all qualifying flags. Missing measurements stay unknown. Recurring shortfalls require at least three complete days covering at least half of logged days, with at least three low days making up two thirds or more of complete days and a below-target average. These are journal heuristics. Long goals can increase cost. Journal storage, request size and provider context limits still apply.

New AI reports open with one observation and a second sentence linking a risk or uncertainty to a practical step. **Risk analysis** explains one or two concerns or why the evidence is limited. A single day cannot establish a habit. Meal counts represent journal entries. Daily requests also include the meal names for that local date, with duplicate names counted together. Keep private details out of meal names. Notes and photos are excluded. Weekly requests include grouped meal names for that week. Monthly, quarterly and yearly requests include bounded AI labels, counts, combinations and changes from available weekly cards. Each report starts with one request. Optional response repair can add up to two more. Longer replies can increase cost. Review the updated disclosure before automatic requests resume. Existing AI reports are never billed again automatically. Newly introduced quarters start with those due in the last seven days. Suggestions should never assume a particular meal type or source of added sugars.

Older reports that omit risk analysis or mention an unverified meal type can be updated manually in **Archive**. An update requires confirmation and may incur another charge. The app does not automatically regenerate these reports. Each successful version stays in the encrypted journal. New reports reference the immutable goal revision to avoid duplicating long text. Go to **Yummary → Archive**, choose a frequency and period, then choose a version when multiple exist. Earlier versions keep their original wording. Sync Drive before switching devices and keep encrypted backups.

When meal changes affect a saved period or its comparison, Yummary recalculates local statistics and archives a new local version when it can save. Open **Saved AI analysis and data at generation** to read the original AI report alongside **Latest local statistics**. Recalculation sends no AI request. Choose **Update with AI** in Archive for a new analysis that can use credits or quota.

### Short summaries and comparisons

Each new AI report requests its full text and a short version together. Weeks use daily briefs. Months use complete weekly briefs and local counts for the parts of weeks that fall inside the month. Calendar quarters use three monthly briefs. Annual reports use four quarterly briefs. Earlier half-year versions remain readable in Archive. Missing or outdated summaries use local nutrient flag counts for that interval without an additional model request. Longer reports retain period nutrient statistics and comparisons without the daily food lists. Empty intervals are skipped. Earlier AI versions can supply short excerpts. Changing provider may send those excerpts to the new provider. Old reports are preserved.

Open **Short version** for the observations used by longer reports. Open **Compare with previous week** or the equivalent for the period to see per-nutrient averages and eligible day counts. A day qualifies for a nutrient if each logged meal has an estimate for it and no estimates are pending. This cannot detect meals left out of the journal. Differences use current minus previous daily means from raw records, with the calendar boundaries of each period. A missing value is never assumed to be zero. A comparison needs qualifying data on both sides.

Run `node --test test/report-context.test.mjs` for calendar, aggregation and journal checks. The isolated browser rehearsal above checks that the weekly prompt includes the saved daily brief and a 30 kcal difference (170 to 200 kcal) in both account modes.
