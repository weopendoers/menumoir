# Menumoir public PWA

Start with the [README](README.md) and [setup guide](docs/setup.md). Use English and fictional data. Keep journals local or on the user's selected Drive. Preserve the encryption format, independent writer snapshots, verified migration and explicit consent for paid AI calls. Keep secrets, real journals, invitation codes and deployment settings out of Git. Exclude keys and recovery data from visible files and exports. Preserve artwork and third-party notices.

Use Node 24.13+ on the 24 line. Run `npm test`, `npm run build` and `(cd dist && shasum -a 256 -c checksums.txt)` in order. Add regression tests for changed behavior. Check affected UI on phones and desktop, including keyboard access and failures. Exercise both entry routes after auth or offline cache changes. Code publication does not authorize deployment.
