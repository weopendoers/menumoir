# Verify the release saved on this device

Open **Install & updates** (or **App updates & offline**) and expand **Verify release signature**. The check works offline after you obtain two small public files. You can use either journal entry route. No journal, API key, paid service or sign-in to Menumoir is required.

1. Copy the full source commit shown in the panel. An unversioned preview cannot pass this check.
2. Find the [public GitHub attestation](https://github.com/weopendoers/menumoir/attestations) for `checksums.txt` from that commit and download the Sigstore JSON bundle. Use the original bundle, without a surrounding API or verification report.
3. Save the original `checksums.txt` from the same deployment. The panel links to the host's **latest** list, which can differ from your saved release. For an older version, use a previously saved copy or [rebuild the same commit with the same public configuration](release-verification.md). Keep the exact bytes, including line endings.
4. Choose the two files, each up to 128 KiB, and press **Verify signature and files**. A successful check identifies the commit and counts the current offline files. Compare the full commit with the one you chose independently on GitHub.

Opening the links contacts GitHub or the app host and exposes normal request metadata. The check itself runs locally. It reads the files into memory, clears both selections once submitted together and sends only the current revision and manifest hash with its verification request to the local service worker. It never uploads the files or changes the selected release. Normal background update checks still follow your preferences.

**Verify saved files** separately checks all saved versions against their own host-provided hashes. It requires no signature. A successful file check alone cannot establish who published the files.

## What the signature check establishes

- [The verifier](../src/attest-sigstore.mjs) accepts the public Sigstore v0.3 bundle profile used by the production workflow. Browser Web Crypto verifies the Fulcio signature on the short-lived signing certificate, the Rekor signed entry timestamp and the DSSE signature over the exact in-toto payload. The signed log record must reference the same certificate, signature and payload digest. Certificate validity is evaluated at the authenticated log time.
- The certificate and signed SLSA provenance must identify the GitHub Actions workflow `weopendoers/menumoir/.github/workflows/verify.yml` on `refs/heads/main`, a push on a GitHub-hosted runner and the exact saved source commit. Checks include the GitHub OIDC issuer, workflow URI, repository and owner IDs.
- [The file check](../src/attest.mjs) compares the single signed subject digest to the exact bytes of `checksums.txt`. That list must match the SHA-256 of the saved `release.txt` manifest and every offline resource digest. [The worker](../src/sw.js) rehashes the current manifest and cached files, checks lengths and both HTML build markers, and rejects stale requests. It never substitutes an available update or an older cache.

A failed check gives no assurance. Check the selected commit and files, then retry. If another window changed the release, reopen first. Missing signatures, unfamiliar certificate or log formats, rotated keys, unsupported browsers, a stale service worker and damaged caches can all prevent verification. Leave the check unresolved until you can verify the release independently.

## Trust and limits

The [public key pins](../src/attest.mjs) come from the Sigstore public good instance's `trusted_root.json` in the `@sigstore/tuf` 4.0.0 seed distributed with Node 24.13.0's npm. The decoded seed target has SHA-256 `6a0c056d20e3e5a7c04f55c2d1f296e7e422edbbf73bf93d36fb8fd2bfe3fcce`. The app directly trusts the Fulcio P-384 intermediate (certificate SHA-256 `15d795348226b4649f750f5802592c393bee7cc53c3b86982175b7ad087efe47`) and the Rekor P-256 key (log ID `wNI9atQGlz+VWfO6LRygH4QUfY/8W4RFwiT5i5WRgB0=`). Review replacements against independent Sigstore trust material before changing pins. Imported files cannot add trust anchors.

This narrow check stops at the pinned intermediate. It performs no general certificate path building, online trust refresh, revocation check, certificate transparency check or Rekor Merkle inclusion and checkpoint verification. It verifies Rekor's signed promise. A trusted signing workflow can still publish unsafe code.

The result covers the current cache at the time of the check. It cannot establish which code already ran, the active service worker's bytes, online-only files, server behavior or whether this is the latest release. A compromised host could replace the checker and its pins. For independent assurance, use a separate trusted checkout and [GitHub CLI verification and reproducible build checks](release-verification.md). The live check there targets the currently deployed version.

For local regression tests, run `node --test test/attest.test.mjs` with Node 24.13.0. Tests use temporary signing keys, fictional claims and a simulated offline installation.
