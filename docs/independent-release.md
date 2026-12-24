# Keep a personal copy of Menumoir

## Start in one step

Use a clean Git checkout of a commit you trust, Git and Node.js 24.13.0 on macOS or Linux. Review the [builder](../scripts/pinned-build.mjs) and [local host](../scripts/pinned-host.mjs) before running code. No package installation, internet, account, API key or paid service is needed. From the repository root run

```sh
node scripts/independent-release.mjs
```

Open the exact loopback address printed in the terminal in a dedicated browser profile on this computer. Check **Personal copy & offline** for the source commit. Choose **This browser only**, set a fictional journal passphrase and try a fictional meal by hand. Reload and verify it before relying on the copy.

The command builds from a fresh checkout of local Git objects. It saves a single file under `build/`, checks every byte and starts the host. It refuses to replace a different file. Keep that file and its SHA-256 separately from your data. Stop with Ctrl+C. To reopen the same version later, run `node` with the saved file path. For example, while still at the same commit, run

```sh
node "build/menumoir-$(git rev-parse HEAD).mjs"
```

You can move the file to another folder. Only Node is needed to run it. Moving it to another computer does **not** move the journal.

## What stays fixed

- This is a personal derivative of Menumoir by [OpenDoers](https://github.com/weopendoers/menumoir). The source commit, [MIT license](../LICENSE) and third-party notices travel with it. Preserve artwork and credit. No endorsement or official signature is implied.
- The file contains its own loopback host, manual journal, assets and offline worker. It serves a closed list of resources on `127.0.0.1`. The browser document blocks network connections. The worker can fetch only local assets and checks their integrity when saving them. No Google sign-in, Drive sync, VIP, AI requests, hosted demo, remote update checks or security patches. References to hosted services in help or older data describe the standard edition.
- You can disconnect the internet before starting. When the app reports **Saved offline**, try closing the tab, stopping the host and reopening the printed address. If caching fails or files are evicted, restart the saved file and reload. The browser can periodically request the worker from the local address. Keep that address private and dedicated to this copy.
- The port is derived from the commit. If the address is busy or another version appears, stop and check the running process. Use a fresh profile for a different version. Another local program that takes the address, a compromised device or browser extension can compromise an unlocked journal. A self-check detects accidental payload damage. It cannot defend against a replaced executable.
- Records stay in that browser profile and origin. Clearing site data can erase them. Export encrypted backups and keep the recovery key separately. Test [restoration](portability.md#restore-into-a-separate-browser) before moving versions. Check chat backups separately. Installing a new copy does not remove older cloud files, downloads or browser data.

## Rebuild and compare independently

Choose the full source commit through a channel you trust. Review the changes, then use a separate clean checkout at that commit. Never run a received personal file or a verifier supplied with it before checking it. Use the verifier from your reviewed checkout. Keep outputs outside the checkout or in ignored `build/`. Use a new output name.

```sh
git rev-parse HEAD
mkdir -p build
node scripts/independent-release.mjs build build/personal.mjs
node scripts/independent-release.mjs witness build/personal.mjs > build/witness.json
node scripts/independent-release.mjs check build/personal.mjs build/witness.json
```

A second reviewer can place a received file and JSON at those paths and run just the last command. Alternatively, independently regenerate the file with the first three commands and check it against the received JSON. Each run creates a fresh detached checkout using local objects only. Missing objects, a dirty tree, altered bytes or a different report cause failure. Only use output from a successful command. The check expects the original JSON bytes including the final newline. Success prints `Witness matches the independent rebuild.`

The [witness tool](../scripts/independent-release.mjs) emits deterministic unsigned JSON with a schema, repository, full commit, file digest, size, configuration and verification status. It omits paths, names, timestamps, public client IDs, keys, records and environment values. Nothing is submitted. A matching report establishes reproducibility for the reviewed inputs. It cannot establish who ran the command, prove independent human review or certify the live service. This guide records no third-party endorsement.

## Check the upstream signature separately

The official workflow can attest the standard build's `checksums.txt`. A customized personal file remains unsigned. For comparison, use a clean standard static directory from the same commit with its original public `client.mjs`, before the hosting Worker is added. Never execute files from that directory. For a local rehearsal create a fresh standard output directory and use a fictional public ID.

```sh
GOOGLE_CLIENT_ID=123-synthetic.apps.googleusercontent.com node build.mjs
node scripts/independent-release.mjs witness build/personal.mjs --static dist > build/static.json
node scripts/independent-release.mjs check build/personal.mjs build/static.json --static dist
```

This compares all standard files and the source commit offline. The report records the upstream manifest digest, file count and `not-checked` signature status. The default report has `upstream: null`.

For an approved release with a published attestation, obtain the corresponding standard directory or reproduce it from the reviewed commit with that release's **public** OAuth client ID. Use a trusted GitHub CLI with attestation support and access to GitHub. Only the explicit `--attestation` option invokes `gh` and can use its network access and credentials. Replace `/path/to/official-dist` with the directory.

```sh
node scripts/independent-release.mjs witness build/personal.mjs --attestation /path/to/official-dist > build/verified.json
node scripts/independent-release.mjs check build/personal.mjs build/verified.json --attestation /path/to/official-dist
```

Both commands [rebuild the public files and verify the attestation](../scripts/verify-static.mjs) for the exact manifest, repository `weopendoers/menumoir`, workflow `.github/workflows/verify.yml`, `refs/heads/main` and reviewed commit. Self-hosted runners are rejected. An unavailable or failed verification stops the command. A report cannot enable network access or substitute for checking the signature again. A synthetic build is unlikely to have any attestation.

A verified manifest covers the listed static bytes. It says nothing about a server's private settings, running backend, journal contents, future changes or safety of the code. See [community review](setup.md#community-review) for independent standard builds and synthetic recovery tests.
