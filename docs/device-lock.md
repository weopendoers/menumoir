# Leaving the app

Open **Settings → Privacy & Security → Device lock options** in an unlocked journal. Save your work and keep your Password offline before changing lock settings.

- **Hide app preview** tries to cover the page immediately. The system can take a snapshot before the app receives the event.
- With Face ID enabled, the default **Auto-lock** covers the screen after two minutes away. Verification restores your work. The session, drafts and running requests stay in memory.
- **End session when away** is optional and works without Face ID. Confirm that unsaved edits, selected photos and temporary chats can be lost. Set a whole number of minutes or zero for immediate locking. After a short absence your journal stays open. At expiry the app locks the journal in that tab. With Face ID on, it also locks other tabs. A pending save can delay this action. A suspended browser may only run the check on return.

This setting applies to the journal in this browser. It clears the active journal and tab API keys from the app session. A protected device copy and encrypted synchronized keys can remain available on the next unlock. It cannot erase system memory, retract an AI request, sign out of Google or lock other devices. The encrypted Google Drive connection stays in this browser and works again after the next unlock. Use **Log out** to remove it and the saved journal key, for example on a shared computer.

## During an immediate update

Starting with version 1.0.1, **Update & Reload** can continue an already unlocked Face ID journal once in the same foreground window. Installing this patch from an older app may still require a check. Save your work first. To require fresh verification, lock the journal before updating or use **End session when away**. Ordinary refresh, scheduled switches, rollback and later launches are separate unlocks.

After verifying the chosen files, the app gives the local service worker a non-exportable journal CryptoKey, the journal slot and salt, device revision and lock marker. These stay in memory. The worker associates them with the one-time reload ticket for at most 15 seconds and releases them only to the resulting top-level document on the same route and target build. The recipient checks the journal, lock marker and device record before opening. A lost worker, unsupported browser or expired ticket requires normal verification. A lock or account change can interrupt the switch.

No recovery secret, session API key, photo, chat or journal contents are included. The temporary URL and session storage carry update metadata only. An unlocked page can use its key. Review the code and the update before choosing to continue.
