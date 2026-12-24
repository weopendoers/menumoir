# Menumoir Chat

Use **Chat** to ask about a meal or compare labels. Open **Settings → AI → Provider & model** to choose an existing OpenAI or Gemini configuration. Eligible accounts can select VIP OpenAI.

Swipe right across the conversation or tap **Chat history** to open the sidebar. Swipe left, tap outside it, choose **Close** or press Escape to dismiss it. Start swipes away from the screen edges. Tables and code blocks keep their horizontal scrolling.

Use **Settings → AI → AI features** for a saved Chat model and effort. [Usage & cost](docs/ai-usage.md) saves request metadata in the encrypted journal even when history is off or a chat is temporary. Chat text and images stay out of the usage log.

Choose the model and reasoning effort beside **Send** under your message. These choices apply to Chat in this tab until you choose **Use defaults** in **Chat history**, change the underlying model settings, lock or reload. They leave estimates, targets and Yummary unchanged.

Chat, meal analysis and Yummary offer models from connected providers only. With both keys connected, choose a GPT or Gemini model in Chat to select the destination for the next message, its context and prior turns. Removing a key does not redirect scheduled reports to another provider. Each send can use credits. Stopping cancels the client request but cannot guarantee that billing stops immediately. There is no automatic paid retry.

On a phone, tap the filter icon for **Context**. The image icon opens **Add photos** and **Take a photo**. The up arrow sends your message.

**Context** shows the saved goal, daily targets and today’s recorded meals by default. Preview the journal data, switch to a date range, select individual entries or choose a nutrient summary without meal names and notes. **Previous 7 days** and **Previous 30 days** end yesterday and omit today by default. Check **Include today separately** to send today’s meals or nutrient totals so far outside the historical average. **Custom dates** shows this option checked by default when the range contains today. A selection of today alone in Custom dates shares no food log if you uncheck it.

The date range shows how many days have records. Averages use recorded days with known values for each nutrient. Partial logs can understate intake. Dates use the recorded local day. Relative periods roll forward at send time. No context excludes prior messages as well as journal data until you change the selection.

The assistant can read the selected context but cannot edit your journal. Check its answers. Recent messages can include details from earlier selections. Chat defaults to five prior exchanges. Choose 0 through 40 in **Context**. The selected journal context accompanies each send independently of this count. Chat sends complete exchanges within a 32,000-character budget, starting with the newest. A stopped reply stays visible but is omitted from subsequent requests. Each send accepts up to 8 re-encoded photos. Tap a thumbnail to enlarge it. Follow-ups automatically send available photos with their original turns, including when switching providers. New attachments take priority within the eight-photo limit, followed by the newest complete groups that fit. Zero prior turns and **No context** exclude earlier photos. Personal calls go directly to the model provider. VIP calls use the authenticated membership service. Provider policies still apply to temporary chats.

The **Chat history** sidebar keeps the latest five conversations by activity by default. Choose a count, zero or all. Decreasing the limit can delete saved chats after confirmation. Use the incognito button next to Send to start a **Temporary chat** to skip saving just that conversation. Starting another conversation, reloading or locking ends a temporary chat. Saved text may describe attached photos. Chat history contains photo counts only. The journal key encrypts the IndexedDB copy and separate Drive files. Journal exports and backups exclude chat history.

## Take saved chats with you

Choose **Settings → Backups & export → Export encrypted chats**. Keep the resulting `.chats.enc` and the journal passphrase used at export. For an offline check or a readable JSON copy, see [Local recovery](docs/portability.md). Temporary chats, photos, keys, device settings and unsent drafts stay out. Text you typed or received can still contain private information.

Choose **Import chats** with the original passphrase. Check the change counts, deletions and sync destination before **Merge chats**. Cancel to leave history unchanged. Import keeps your current conversation limit. Increase it first if the combined conversations would exceed it. If chat sync is on, the merge and deletions will sync with Drive. Pause chat sync first to keep a merge local. Importing into a browser-only journal keeps its chats local until you explicitly enable chat sync. Reopen **Chat history** to verify the result. Review **Context** before sending, especially when the destination journal has different meals.

## Reading replies

**Settings → Photo cache** controls two separate, default-on caches in this browser. Compressed JPEGs and chat thumbnails are encrypted with the journal key in a separate IndexedDB database. They never enter Drive, transfers or backups. Chat photos expire after 30 days or sooner when conversations are deleted or evicted, or the 50 MB limit is reached. Temporary photos stay only in memory. Clearing or disabling a cache removes its photos without changing any text. Changing passphrase clears the photos. Expiration runs on access, unlock and while active. A closed browser cannot run cleanup.

For meals, use **Edit** during review to correct the description and reuse the photos and meal time. Tap **Analyze** to request another paid estimate. After saving, open the entry and choose **Reanalyze**. The browser keeps compressed photos for up to 24 hours, 10 meals or 20 MB. If unavailable, correct the text or choose new photos. Review nutrient values before saving.

New and saved assistant replies support Markdown headings, lists, quotes, links, tables and code. Scroll wide tables and code horizontally or focus them and use the arrow keys. **Copy** copies the displayed code. If clipboard access fails, copy the selected text manually. Chat keeps the original reply for history and future context. Raw HTML appears as text, images in replies do not load, and only absolute HTTP and HTTPS links open in a new tab. Check the destination before following a link.

Formatting runs locally with the [Marked lexer](src/marked.mjs) and a [restricted renderer](src/chat-answer.mjs). The lexer is the ESM file from the marked 17.0.6 npm package with the source map directive removed. Its [license](assets/marked-license.txt) ships in the notices. Very large replies and formatting failures fall back to plain text.

## Sync and recovery

Drive journals sync saved chats by default. For existing browser-only conversations, open the sidebar, select **Sync encrypted chats with Google Drive** and save. Pausing leaves earlier Drive copies intact. Check the sidebar for sync status before clearing local data. Offline writes sync after reconnection. Keep Chats.enc and Chats-*.enc in the private Menumoir folder. Each writing device updates its own encrypted snapshot. The app merges turns by unique ID, orders chats by activity and applies the latest retention setting. Renames and context selections have independent timestamps. Deletion and retention evictions leave encrypted IDs so older replicas cannot restore removed chats. Offline copies and previous Drive revisions may retain older text. Browser quotas and the encrypted snapshot limit of 3,500,000 bytes still apply. If sync fails, keep the local copy and review the limit.

The default personal OpenAI model is GPT 6.2 Sol. GPT 6.1 Terra and GPT 6 Luna are also available to projects with access. Background processing is on by default for personal OpenAI keys. OpenAI stores requests and responses for recovery, including images, journal data, estimates, targets and automatic Yummary reports. To turn it off, uncheck **Allow background processing** under **Settings → AI → Background processing**. The choice stays with this journal in this browser across locks and reloads. Temporary chats, Gemini and VIP stay on foreground requests. A dropped OpenAI chat stream can resume from a completed response after an ID arrives. The app requests deletion after retrieval. Closing or reloading the app can prevent recovery and cleanup. Never assume a failed connection means a request was free.

## Verification

Use Node 24 and run `node --test test/*.test.mjs`. The synthetic chat tests cover context, retention, encryption, direct streams, cancellation, VIP authorization and offline assets. No provider account is needed.

Run `node test/chat-preview.mjs` on a disposable local origin. Open [the regular entry](http://127.0.0.1:47966/#chat) or [VIP entry](http://127.0.0.1:47966/vip/#chat) in the in-app browser. Use the fictional passphrase `Fictional chat`. This rehearsal replaces OpenAI with a local stream and blocks external connections. Use invented text and images only.

1. Check the model and effort controls beside Send at desktop and phone widths. Type a draft, change each control and open Chat history. Confirm the drawer omits both selectors and the Settings link. The main header still opens Settings. Choose Use defaults and verify the button disappears and the draft is intact.
   On touch screens, swipe right to open and left to close. Verify short drags spring back, a tap outside closes the drawer and vertical scrolling, text selection and wide code scrolling still work.
2. Send a question. Check that the simulated reply reports oats, the goal and targets. Attach two pictures, send again and verify one prior turn and two photos.
3. Choose No context and apply. Expect zero prior turns and no oats, goal or targets. Send “slow” and stop partway through. Check that no retry starts.
4. Switch to Yummary and back. Reopen a saved chat in History. Send in a temporary chat and verify it is absent after reload. Check the limit and clear history.
5. Send `format` and check the streamed comparison, nested list, quote, table and JSON. Only Example should be clickable. Check **Copy** and reopen the conversation. Send `wide` on a narrow screen and check that only the code scrolls horizontally. Send `json` and check that the ID ends in 993. Send `interrupt` to check the incomplete code, error message and Stopped label.
6. Stop the local server. The fixture does not exercise live provider billing or real Google sign-in. Release the membership function and VIP Worker with the client for managed streaming.
