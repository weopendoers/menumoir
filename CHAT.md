# Menumoir Chat

Use **Chat** to ask about a meal or compare labels. Open **Storage and AI** to choose an existing OpenAI or Gemini configuration. Eligible accounts can select VIP OpenAI. Each send can use credits. Stopping cancels the client request but cannot guarantee that billing stops immediately. There is no automatic paid retry.

**Context** shows the saved goal, daily targets and today’s recorded meals by default. Preview the journal data, switch to a date range, select individual entries or choose a nutrient summary without meal names and notes. Averages use recorded days with known values for each nutrient. Partial logs can understate intake. Dates use the recorded local day. Relative periods roll forward at send time. No context excludes prior messages as well as journal data until you change the selection.

The assistant can read the selected context but cannot edit your journal. Check its answers. Recent messages can include details from earlier selections. Chat sends at most 40 complete prior exchanges within a 32,000-character budget, starting with the newest. A stopped reply stays visible but is omitted from subsequent requests. Each send accepts up to 8 re-encoded photos. Reattach a photo if a follow-up requires the original. Personal calls go directly to the model provider. VIP calls use the authenticated membership service. Provider policies still apply to temporary chats.

**History** keeps the latest five conversations by activity by default. Choose a count, zero or all. Decreasing the limit can delete saved chats after confirmation. Start a **Temporary chat** to skip saving just that conversation. Starting another conversation, reloading or locking ends a temporary chat. Saved text may describe attached photos. Chat does not save image files. Local history is encrypted with the journal key in a separate IndexedDB database and stays out of Drive, exports and backups. Clearing site data removes it. Browser storage limits still apply.

## Verification

Use Node 24 and run `node --test test/*.test.mjs`. The synthetic chat tests cover context, retention, encryption, direct streams, cancellation, VIP authorization and offline assets. No provider account is needed.

Run `node test/chat-preview.mjs` on a disposable local origin. Open [the regular entry](http://127.0.0.1:47966/#chat) or [VIP entry](http://127.0.0.1:47966/vip/#chat) in the in-app browser. Use the fictional passphrase `Fictional chat`. This rehearsal replaces OpenAI with a local stream and blocks external connections. Use invented text and images only.

1. Send a question. Check that the simulated reply reports oats, the goal and targets. Attach two pictures, send again and verify one prior turn and two photos.
2. Choose No context and apply. Expect zero prior turns and no oats, goal or targets. Send “slow” and stop partway through. Check that no retry starts.
3. Switch to Yummary and back. Reopen a saved chat in History. Send in a temporary chat and verify it is absent after reload. Check the limit and clear history.
4. Stop the local server. The fixture does not exercise live provider billing or real Google sign-in. Release the membership function and VIP Worker with the client for managed streaming.
