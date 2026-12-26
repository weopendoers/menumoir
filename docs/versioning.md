# App versioning

Use a public version to explain the size of a change. Keep a separate, increasing integer for update ordering. A build ID identifies the exact files and a compatibility number tracks the data format.

## Choose a public version

During early development, use `0.1`, `0.2` and so on. Choose `1` for the first stable release. After that, use the largest change in each release to decide which component to increase.

| Change | Example | Rule |
| --- | --- | --- |
| Patch | `1` → `1.0.1` | Fix a bug or clarify existing behavior. |
| Minor | `1.0.1` → `1.1` | Add a compatible feature and reset the patch. |
| Major | `1.1` → `2` | Introduce a breaking change and reset the minor and patch. |

Write the version as a string of up to three whole numbers. Omit trailing zero components and leading zero digits. Keep interior zeros. Compare each component numerically, treating omitted components as zero. For example, `1.10` follows `1.9`.

From version 2 the app shows all three numbers. The release notes store `2` and people see `2.0.0`. Use the full form in GitHub release titles and announcements. Keep the compact form in the manifest, because older clients and the release checker reject trailing zeros.

## Apply the rule in Menumoir

The [version helper](../src/versions.mjs) displays the original releases 1 through 9 as `0.1` through `0.9`, and release 10 as `1`. This preserves published notes and signatures. Older clients still show the integer until they switch.

Append each new entry to [release notes](../src/release-notes.json). Increment the integer `version` and include the public `displayVersion` string. For example, the first patch after version 1 uses `"version": 11` and `"displayVersion": "1.0.1"`. Keep both values fixed once published. Review data compatibility separately.

Follow the [release checks](release-verification.md#append-release-notes-before-drafting-the-disclosure) before publishing. The [checker](../scripts/check-release-notes.mjs) rejects missing, malformed, repeated or decreasing public versions. Run `node --test test/check-release-notes.test.mjs test/update-ui.test.mjs test/update-session.test.mjs` to verify ordering, display and switching.
