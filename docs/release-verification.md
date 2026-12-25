# Review changes and verify a Menumoir release

OpenDoers maintains [Verify Menumoir](../.github/workflows/verify.yml). Inspect the [review for the last covered change](privacy-review.json) at the revision you are considering. Its `disclosure` section describes the expected effects. Its `evidence` section identifies the comparison base, affected files, review topics and literal hosts on changed lines. Use Git history for earlier disclosures. Test and documentation changes can leave the last review in place.

## Check a release independently

Start from a clean, reviewed checkout of [the upstream repository](https://github.com/weopendoers/menumoir). Choose the full 40-character source SHA from a successful approved production run. Verify the workflow, source, [builder](../build.mjs) and [verifier](../scripts/verify-static.mjs) at that revision before executing them. Use a disposable environment without deployment credentials. Node 24.13.0 and Git suffice for the offline checks.

```sh
git switch --detach "$SHA"
test "$(git rev-parse HEAD)" = "$SHA"
git status --short
npm run verify
node scripts/verify-static.mjs --dir dist --source-sha "$SHA"
```

Expect a clean status, zero failures and a count of public files matching the rebuild. For a downloaded static directory use `--dir PATH` with the original build layout, including `_headers`, `_routes.json` and `_redirects`. Avoid running commands from the downloaded directory or following paths from a remote manifest. A locally generated build without the production public OAuth client ID will have a different digest.

The source check requires a clean Git checkout of the specified SHA at the builder root. For builds with `release.txt`, its commit must match as well. A source ZIP or `git archive` lacks the checkout metadata and can produce a null commit, a different build ID, worker and checksums. An archive can be tested with plain `--dir` for internal consistency. Use a fresh detached Git checkout for production comparisons. A copy of the **built** static directory preserves its bytes and can be checked from a separate clean checkout of that same revision. Run the build again after every commit, even a disclosure-only commit.

For a deployed release use the following command from the same reviewed checkout. It contacts the public production origin and GitHub. It requires a GitHub CLI with `gh attestation verify` and the policy flags shown below, plus access to public attestations. No journal sign-in, deployment token or provider key is needed.

```sh
node scripts/verify-static.mjs --live --attestation "$SHA"
```

The verifier reads the public client ID as data, rebuilds in memory, checks the exact manifest and compares every listed response byte for byte. This includes binary assets, both entry routes, the privacy page and **sw.js**. Requests use a fixed origin, canonical HTML paths, no cookies and no redirects. The server sees ordinary HTTP metadata such as IP address. The script never executes downloaded JavaScript. It verifies a temporary copy of the matched manifest using the equivalent of

```sh
gh attestation verify checksums.txt --repo weopendoers/menumoir \
  --signer-workflow weopendoers/menumoir/.github/workflows/verify.yml \
  --source-ref refs/heads/main --source-digest "$SHA" --deny-self-hosted-runners
```

Require both the byte comparison and GitHub verification to succeed. A missing CLI, missing attestation, wrong SHA, wrong workflow, partial download or mismatch means verification is incomplete or failed. Check the run, exact version, client ID and CDN rollout before trusting the result. Never bypass a mismatch by substituting the site's manifest for the rebuild. Running with only `--live` checks bytes and prints **Signature not checked**. Earlier unsigned builds can only pass the byte comparison.

The attestation covers the SHA-256 digest of the unchanged two-space `checksums.txt` file. It identifies the GitHub workflow and source revision. It provides no guarantee about code safety, contents served to another visitor, browser caches, host settings, response headers, unlisted routes, Pages Functions, Worker code, provider behavior or server data handling. Local checks compare generated host directives separately. The package check also requires the bundled `_worker.js` to exist. The host directives and bundled handler remain outside the public manifest. An independent audit still needs to review the source, trusted checkout and release process.

## Append release notes before drafting the disclosure

For every PR or push with a change covered by the privacy comparison, append at least one entry to the `history` array in `src/release-notes.json`. Describe what users will see and explain privacy and cost effects, including any that stay unchanged. Stage the JSON with the product changes **before** generating privacy evidence. The notes themselves are covered.

Keep every existing entry unchanged and in order. Use strictly increasing positive safe integers for the internal `version`. Select a public `displayVersion` string using the [versioning rules](versioning.md). Each entry needs nonblank string fields `title`, `changes`, `privacy` and `cost`, each at most 1,000 characters by JavaScript string length. Keep the top-level `compatibility` a positive safe integer that never decreases. History is limited to 256 entries. At that limit, plan a compatible history format change before another release. Deleting old notes will fail CI.

The [release check](../scripts/check-release-notes.mjs) reads JSON blobs from the base and candidate Git trees without importing application code. It allows initialization only from the bootstrap commit below. A documentation or test-only comparison prints `publish=false` and still runs verification. It skips deployment and signing because even a documentation commit can change the embedded SHA and build ID. A valid covered comparison prints `publish=true`. Production still requires all existing checks and approval.

## Prepare a disclosure after integration

Use the exact current PR base or pre-push upstream main SHA, including for a multi-commit push. Never substitute the previous local commit for a multi-commit comparison. Start from a branch containing that base with complete Git history. Stage only intended changes, including all integrated modules. The following example uses an already verified, up-to-date `origin/main`.

```sh
BASE=$(git rev-parse --verify 'origin/main^{commit}')
git diff --cached "$BASE"
node scripts/check-release-notes.mjs "$BASE" --staged
mkdir -p build
node scripts/privacy-diff.mjs draft "$BASE" --staged > build/privacy-draft.json
```

Review the generated file alongside the complete diff. If there are covered changes, copy the draft to `docs/privacy-review.json` after preserving any existing notes you need. Fill **every** disclosure field in plain English. Explain the old and new behavior, affected data, recipients, retention, defaults, consent, safeguards, costs and user choices where relevant. Explain false positives explicitly. Use a distinct sentence of at least 30 characters per category. Never include private identifiers, credentials or journal content. Update the affected product documentation and in-app release notes too. Keep the generated evidence intact. For a test or documentation-only revision leave the existing review untouched.

```sh
git add docs/privacy-review.json
git diff --cached --check
git diff --cached -- docs/privacy-review.json
node scripts/privacy-diff.mjs check "$BASE" --staged
```

After committing, run `node scripts/check-release-notes.mjs "$BASE"` and `node scripts/privacy-diff.mjs check "$BASE"` against HEAD. Recreate and re-review the draft whenever the base or covered tree changes. For an already committed integration, omit `--staged` when drafting and use `git diff "$BASE" HEAD`. Missing or stale evidence, empty, duplicate or placeholder explanations and unavailable or unrelated bases fail the check. The digest binds changed paths and both sides' Git modes, object types and IDs. It excludes `docs/`, `test/`, root Markdown and `LICENSE`. Keep executable product inputs out of those exclusions.

The [scanner](../scripts/privacy-diff.mjs) inspects both removed and added lines and sensitive filenames. Review network destinations, requested permissions, encryption and recovery, storage, AI prompts and payload fields, defaults, dependencies, costs and delivery changes. Hosts refer to changed lines and may be repeated on both sides. Dynamic destinations, renamed fields or indirect behavior can evade specific rules. All other covered files still require an assessment, including binary changes. A passing check establishes the presence and freshness of explanations. Only a reviewer can assess accuracy or grant approval.

## Publication and failure handling

CI compares the PR merge result to the PR base, or the pushed tree to the push event's previous main SHA. It runs the disclosure and release checkers from that base before installing packages. The one bootstrap base is `d6028a42f160691e45996e902b5d662dd297054b`, which predates both checkers. For that transition review the candidate checkers themselves. Keep checker changes compatible with the previous policy during rollout. Review workflow changes independently. A repository workflow cannot enforce its own protection against replacement. Repository rules, environment approvals and authorization for material changes remain separate.

Follow the [approved production procedure](setup.md#approved-github-releases), including previous deployment IDs and rollback checks. The production job verifies the static package and exports only the public manifest digest to a separate signing job. The live checks include the exact `release.txt` response when listed in the package manifest. After successful publication and live checks, that job requests OIDC and attestation write permissions, with read-only contents access, no source checkout and no production secrets. It publishes GitHub build provenance for the approved digest. Pull requests, forks, failed jobs and skipped deployments cannot reach signing through this workflow.

If signing fails, the release may already be live. Record it as unverified, inspect the failed job, confirm the approved SHA and current manifest, and review recovery with the maintainer. Avoid replaying deployment to retry signing. Treat unexpected live content as a release incident and follow the authorized rollback procedure. Manual uploads, local builds and forks receive no upstream signature.

Run `node --test test/check-release-notes.test.mjs test/privacy-diff.test.mjs test/verify-static.test.mjs test/release.test.mjs` for synthetic Git, mock HTTP, simulated signature failures and deployment safeguards. These do not exercise real GitHub permissions, signing or production hosting. See the [GitHub action](https://github.com/actions/attest-build-provenance) and [CLI reference](https://cli.github.com/manual/gh_attestation_verify) before first use or upgrades.
