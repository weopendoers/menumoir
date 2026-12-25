# Menumoir public PWA

Start with the [README](README.md) and [setup guide](docs/setup.md). Use English and fictional data. Keep journals local or on the user's selected Drive. Preserve the encryption format, independent writer snapshots, verified migration and explicit consent for paid AI calls. Keep secrets, real journals, invitation codes and deployment settings out of Git. Exclude keys and recovery data from visible files and exports. Preserve artwork and third-party notices.

Use Node 24.13+ on the 24 line. Run `npm test`, `npm run build` and `(cd dist && shasum -a 256 -c checksums.txt)` in order. Add regression tests for changed behavior. Check affected UI on phones and desktop, including keyboard access and failures. Exercise both entry routes after auth or offline cache changes. Code publication does not authorize deployment.

Keep the [sample](src/sample.mjs) on the same journal screens and controls as a journal without an API key, including Chat, photo estimates and Settings. Keep the Sample button visible at every width. Use fictional data in memory and block service calls, credentials and persistent changes at the action boundary.

## Version releases

Use the [versioning rules](docs/versioning.md) for each release. Increment the internal sequence separately and keep published notes immutable. Show public versions in the app and user-facing release records. Preserve exact build identifiers for verification and rollback.

## Keep the product overview current

Review the [English product overview](docs/product-overview.md) whenever you add, change or remove a user-facing feature. Update affected descriptions, examples, navigation, AI behavior, data sharing, costs and limitations in the same change. Check nutrient names and units against [the app's nutrient list](src/web/nutrients.mjs). Verify links and keep the overview linked from the README.

## One source tree

Maintain the browser client, both entry routes, Pages Functions and the optional invitation Worker in this checkout. Build every deployment from one reviewed revision. Never maintain a second operator copy, edit generated bundles by hand or build from archives. Use the [deployment configuration](docs/setup.md#deployment-configuration) for host-specific values.

- Keep the approved OAuth client, single official-domain callback, two Drive scopes and opt-in recovery. Deploy the callback, session and membership functions together with the client. Keep API key sync opt-in and separate from journal files.
- Personal AI requests go to the selected provider. Only verified members can use managed quota. Test invitations with synthetic accounts. Preserve the automatic Yummary cost review and account-level reservations.
- Follow [Chat](CHAT.md) for retention and recovery. Keep original images out of storage. Compressed photo caches stay local. Temporary conversations and their photos stay in memory. Preserve opt-in migration for browser-only history.
- Test with fictional configuration and mocked services. For an authorized release, record both rollback versions, test a clean checkout, verify the production build and both entry routes, and check offline readiness. Never upload a synthetic build, private configuration or a source directory.
