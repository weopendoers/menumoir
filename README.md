# Menumoir

**A lifetime of meals, one day at a time.**

Keep a food journal on your phone or computer. Log a meal by hand or review an AI estimate from a photo or a few words. Track nutrients over time and revisit your meals in Yummary reports.

[Open Menumoir](https://menumoir.weopendoers.org/) · [Try sample meals](https://weopendoers.org/demos/menumoir/demo) · [Privacy and data use](https://menumoir.weopendoers.org/privacy) · [About the project](https://weopendoers.org/everyday-ai/meet-menumoir/)

Menumoir is an installable web app maintained by [OpenDoers](https://weopendoers.org/). This repository contains the browser app, optional Google Drive sync, hosting functions, invitation service and synthetic tests. The hosted sample uses fictional records. You can use the journal without an AI key or a Google account.

## Run locally

Use Node.js 24.13.0 or a later Node 24 release. The app has no runtime package dependencies. From the repository root, run

```sh
node --test test/*.test.mjs
node build.mjs
(cd dist && shasum -a 256 -c checksums.txt)
node server.mjs
```

Open [the local app](http://127.0.0.1:47931/). Choose **This browser only**, set a disposable passphrase and skip AI setup. Use fictional data while testing. Stop the server with Ctrl+C.

**Try a first entry.** In a new journal, add “Test oats” with 185 kcal by hand. The daily calorie total should be 185 kcal. Change the entry to 210 kcal. The total should become 210 kcal. Reload, unlock and check that the edit persisted. The [two-device test](test/cloud.test.mjs) also exercises edits, conflicts and deletion.

## Where your data lives

- **This browser only** keeps an encrypted journal in this browser profile. Clearing site data can erase it. Download an encrypted backup first.
- **Google Drive** synchronizes encrypted files between devices. Go to **Storage and AI → Your data → Open in Google Drive**. Look for the Menumoir folder, journal snapshots, a README and a Backups folder. Keep the folder private. Moving or deleting a journal file can interrupt sync.
- **Export encrypted backup** saves your revision history. **Import** merges it using the original backup passphrase. **Export readable data** downloads plaintext JSON or CSV. Keep those files private. Synced provider credentials stay in separate private app storage.
- **Trust this device** lets someone using the same browser profile open your journal. Lock or log out on a shared device. Keep your passphrase safe. Google recovery is optional.

The browser can log meals and display local charts offline after installation. Sync, sign-in and AI require a connection. A closed app cannot guarantee scheduled work. Estimates vary with lighting, portions and ingredients. Review them before saving. The journal does not retain photos. Selected photos or text go to the chosen provider when you request an estimate. Provider charges may apply.

## Develop and verify

Read [Setup and verification](docs/setup.md) for isolated account tests, self-hosting, OAuth, backups and deployment. See [the storage implementation](src/drive.mjs), [folder discovery](src/drive-folder.mjs), [export formats](src/exports.mjs) and [the offline cache](src/sw.js). Share reproducible issues with fictional inputs in [GitHub Issues](https://github.com/weopendoers/menumoir/issues). Keep private journal files, photos, invitations and credentials out of reports.

## License

The [MIT license](LICENSE) covers the code and technical documentation. OpenDoers and Menumoir names, logos, original illustrations, Yummary artwork and original editorial content are outside that grant. Replace brand artwork for independent distributions. Third-party materials retain their own terms, including [DM Sans](assets/DM-Sans-LICENSE.txt) and [Lucide](assets/lucide-license.txt).
