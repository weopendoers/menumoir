# Maximum Privacy

Open **Settings → Privacy & Security → Maximum Privacy**. The choice applies to this journal in this browser storage area. Another browser, installation or device can have different choices. Finish pending requests, copy any temporary chat messages you want to keep, clear the draft and choose **New chat** before switching.

If this journal uses Drive, confirm the switch to **This browser only**. The app keeps the encrypted local copy and stops using Drive here. This step does not fetch missing records. Sync first if you want the latest edits from other devices. Cancel to leave the existing connection alone. Check that the panel says **On** before relying on the mode.

## What stays on this device

- Logging, goals and local reports still work. Automatic AI reports, VIP routing, background recovery, paid AI repairs and Drive key sync are blocked. Existing API keys are disconnected in this tab. Browser keys stay encrypted and paused. You can remove them under **AI → Provider & model**. While this mode is on, only tab keys are available.
- New chats are temporary and start without context. While history is paused, saved context defaults are inactive and cannot be changed. Old saved chats stay encrypted and can still be exported separately. New photos are not cached. **Photo cache** shows previous storage use and lets you clear it. Existing photos remain subject to expiry and deletion with their meal or chat.
- AI usage records and an enabled activity log can still record metadata. Existing device trust and screen-lock choices remain unchanged.
- [Usage counts](../src/privacy.html#usage-counts) turn off for every journal here. Disabling Maximum Privacy leaves sharing off until you opt in again.
- App update checks switch to **Manual checks only** for all journals sharing this installation. This may cancel a queued update. You can still check manually. The browser manages the service worker independently.

## Optional paid requests

Maximum Privacy requires review for every AI request, including Chat. It clears earlier **Don’t ask again** choices for this journal in this browser. Turning the mode off leaves reviews on for Food Log, manual Yummary, Daily targets and API test. If you enable AI repair again, both **Reformat reply** and **Retry original request** also require review by default.

AI starts off. To use a personal session key, open **Settings → AI → Provider & model** and select OpenAI or Gemini. Check the recipient, prompt, context, images and cost before confirming each request. Requests go directly to the selected provider. Provider charges and retention policies still apply. Canceling a review sends nothing. Locking or reloading forgets the key.

## Earlier copies and access

Drive files, previously synced keys, provider records and other devices remain separate. Online Password recovery remains available if you enroll your browser-only journal. It uses Google sign-in, one security answer and an encrypted key held by Menumoir’s recovery service. Review or remove the questions under Password recovery. Journal synchronization stays paused. Revoke an exposed API key at its provider. This mode cannot recall data already sent or stop work already accepted elsewhere.

Keep your Password and an encrypted backup outside the browser. Export chat history separately. Clearing site data can erase the only local journal and its preferences. See [Storage and recovery](../STORAGE.md) and [Chat](../CHAT.md).

## Turning the mode off

Uncheck **Maximum Privacy**. The journal stays local. AI stays off, VIP remains unselected and earlier automatic permissions cannot authorize new requests. Manual update checks remain selected. Another protected journal can keep this setting locked.

Review the separate choices to resume earlier chat history settings, photo cache settings or Drive API key sync. Each choice disconnects current AI keys and clears automatic AI approval. To import chats, explicitly resume chat history and then select **Backups & export → Import chats** again. If connected, eligible chats can sync. Reconnecting Drive, enabling VIP, approving scheduled AI and changing update checks are separate actions.

If a privacy change fails, check **Storage & sync**, **App updates & offline** and the mode status before retrying. Manual checks or the local switch may already have taken effect. If the update panel reports that manual mode could not be saved, automatic checks stay paused in this window. Free up storage without clearing your journal. To stay on this release when a version change is already scheduled, choose **Cancel version change** first. Choose **Check for updates** to save manual mode before requesting a release. If enabling Maximum Privacy failed, the previous setting can still apply. Confirm that the mode says **On**. If Menumoir is not saved for offline use, the mode cannot turn on. Allow site data and reload online. After changing privacy in another tab, keep a copy of any unfinished work and lock and reopen the journal. Close older app versions that do not implement this mode.
