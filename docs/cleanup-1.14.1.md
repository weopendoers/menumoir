# Menumoir 1.14.1 cleanup record

The comparison base is [1.14](https://github.com/weopendoers/menumoir/commit/3d471dc1d97969371274399f3ff3301373fc2e5c). The earlier audit used 1.13. Integration preserved the 1.14 Drive folder organization step, its checks and the new folder tests. These are source changes only. No format migration or user data cleanup is part of the refactoring.

## Removals and retained behavior

The commit IDs refer to the original integration branch. A squash merge may assign a different ID to the combined release.

| Commit | Removed | Still exercised |
| --- | --- | --- |
| eb7afe1 | The unused enrollment mode, conditional new-password fields, public focus method and unused password override in the journal controller. The old enrollment test was the only caller. | Creation, restore, change and verified reset still require the new Password. The recovery editor verifies the current Password or an enrolled device. Its test replaces the old enrollment test and checks focus and clearing on close. |
| eda6768 | Checks for managed membership on the personal OpenAI client, the old invite-link message, Gemini removal and a disconnected sign-out action. | The routed client still checks membership and privacy, including when the plan is unavailable. Personal keys, Gemini, managed usage and quota remain separate. |
| 03eb39c | The unused recovery-account argument to sync and cache, write-only checkedRecovery, unused unlock and sync indicators, and the describe and credentials adapters. | Old snapshots retain their same-version account metadata. The active protection reader still recognizes old enrollment. Tests and the manual QA tool now use account inventory, the change probe, credentialSnapshot and an expected merge baseline. |
| fdc121b | The unused reconcile helper and change import. Removed selectors for accountLabel, draft-title, entry-choices, review-goal, report-goal and partial-note. | The journal still uses change, mergeHistory and independent writer snapshots. Shared selectors and dynamic chat alignment remain. |
| 4f2a3c3 | The test-only photo-settings journal action. | Tests use current model setters, per-feature settings and connected-provider validation. The visible analysis form is unchanged. |
| e50538f | The unfiltered summaries list, summaryCards, dead queue state, retry button, polling, quota message, reportJobs lookup, defaultSchedule and reportIsStale. | Tests select a period in Yummary. They retain known-zero, missing-value and goal checks. Archive tests exercise canceled requests, manual refresh, late responses, version selection and historical half-year reports. Automatic scheduling and current stale-report detection stay active. |
| 73c487e | The queue status selector after removing the only markup that used it. | The archive still displays loading, refresh and error states. |
| 1e2bfa6 | Browser Drive erase, its token guard, public identity and active wrappers, and the browser-only token-switch test. | Permanent deletion runs on the server. Tests call its adapter and cover owner checks, generations, timeouts, partial listings, missing files, old files and retries. Normal Drive identity and renewal remain active. |
| 029fc82 | The owner and isLocal state flags, the always-on showOverview switch and four unused report definition-list styles. | The sample uses sync.sample. Tests exercise live and saved reports, Overview, food profiles, and the active schedule controls. |

The old random recovery key generator was already removed in 1.8.3. Keep the v1 credential reader, original backup and chat import, historical key material for offline replicas, the explicit rejection of obsolete Google recovery requests, and deletion of legacy artifacts. Transfer preparation helpers have command-line callers. The recovery editor checks that the panel is still open before applying asynchronous results. Historical release notes remain intact.

## Separate fixes

- d387b5f checks the Google account before retiring a prior Drive generation. It leaves the cleared or pending-clear screen in control and stops an old reset there.
- e322fa9 and f958870 isolate both local sandbox routes, reject unexpected requests, supply the current synthetic daily target format and keep the preview journal separate from the normal one.
- e62377c gives sample users an explanation beside the feedback action without loading the submission form or contacting the service.
- 8c0ea41 checks pending online recovery versions before clearing browser data. It preserves retry state on failure and serializes deletion and password rotation. 9c71b1e waits for the rotation before editing questions and checks the active journal and account again before saving.
- e9ab8ca defaults missing and invalid main report periods to daily. Historical half-year reports remain available in the archive.
- b893953 reconciles a lost rotation reply during a verified locked reset. 82bafd0 tracks initial local enrollment before sending questions. 156de20 preserves a rediscovered account if writing status fails. ad54ea0 prevents a delayed first save from reviving a cancelled attempt. ae3e85e checks the queued owner at the local commit. 6693db1 permits re-verification after damage to the local status. 3eb4f95 blocks a stale Password change if another tab cancelled enrollment. 266fcc4 discards the rejected local rotation only while the original journal and that exact queue remain unchanged. It keeps active and replacement queues. See [recovery compatibility](password-recovery.md).
- 2b9e906 separates both sandbox entries from normal preview storage, locks and offline workers. It removes Google login assets and blocks worker scripts in the sandbox only. Preview data is disposable.
- 745d1a2 removes obsolete build outputs only when listed in the previous manifest and still byte-identical. A rebuild from the original commit regenerates those files. Modified or unlisted extras remain visible to strict static verification.

## Restore source safely

Start from a clean integration checkout. Inspect each commit with `git show <commit>`. Create a separate review branch with `git switch -c review/restore-cleanup`. To reverse just the second cleanup while retaining the fixes, run the following on the integrated branch.

```sh
git revert --no-commit 029fc82 1e2bfa6
git diff --cached --check
git diff --cached
npm run verify
```

To rehearse the first cleanup independently, use a separate clean worktree at `fccc252`. Keep both Yummary commits together.

```sh
git revert --no-commit 73c487e e50538f 4f2a3c3 fdc121b 03eb39c eda6768 eb7afe1
git diff --cached --check
git diff --cached
npm run verify
```

For a combined reversal on the latest source, use the reviewed cumulative inverse patch instead of stacking these commands. It restores the old summary list alongside the daily selection and keeps the cross-tab Password check in the local save callback. Run `git apply --check` before applying a patch and repeat the diff review and verification above.

For a squashed release, use the original integration history for this rehearsal. Apply only the reviewed inverse diff to a fresh branch of the current source. To examine the complete previous release separately, run `git worktree add --detach ../menumoir-1.14 3d471dc1d97969371274399f3ff3301373fc2e5c`. Do not reset shared history or replace current user storage. A source revert cannot restore journal data that a user has permanently deleted.

Before publishing a reversal, append a new release entry, regenerate the privacy disclosure against its actual base and repeat the [release checks](release-verification.md). Preserve the separate fixes when reverting cleanup alone. Keep production authorization and service rollback separate from a source rehearsal.
