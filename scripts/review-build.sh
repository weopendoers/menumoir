#!/bin/sh
# Run from the Git root with a reviewed commit. Only tracked files enter each build.
set -eu
if [ "$#" -lt 1 ] || [ "$#" -gt 2 ]; then
  echo 'Usage: sh scripts/review-build.sh COMMIT [STATIC_DIRECTORY]' >&2
  exit 2
fi
# Local objects only, even for a partial clone. Ignore hooks, URL rewrites
# and caller-provided Git directory overrides in the isolated repositories.
local_git(){
  env -i PATH="$PATH" TMPDIR="${TMPDIR:-/tmp}" GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null \
    GIT_NO_LAZY_FETCH=1 GIT_ALLOW_PROTOCOL=file git "$@"
}
revision=$(local_git rev-parse --verify --end-of-options "$1^{commit}")
root=$(local_git rev-parse --show-toplevel)
test "$root" = "$(pwd -P)"
work=$(mktemp -d "${TMPDIR:-/tmp}/menumoir-review.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
trap 'exit 1' HUP INT TERM
printf 'Reviewing %s with %s\n' "$revision" "$(node --version)"
for copy in first second
do
  local_git init -q --template= "$work/$copy"
  (
    cd "$work/$copy"
    local_git fetch -q --no-tags --depth=1 "$root" "$revision"
    local_git checkout -q --detach "$revision"
    test "$(local_git rev-parse HEAD)" = "$revision"
    changes=$(local_git status --porcelain)
    test -z "$changes"
    env -i PATH="$PATH" node build.mjs
    # Earlier builds predate release.txt. A release-aware build must bind
    # the exact reviewed commit even if both copies made the same mistake.
    if [ -f src/release-notes.json ] || [ -f dist/release.txt ]; then
      env -i PATH="$PATH" node -e '
        const release=JSON.parse(require("node:fs").readFileSync("dist/release.txt","utf8"))
        if(release.commit!==process.argv[1])throw Error("Release commit differs from the reviewed revision.")
      ' "$revision"
    fi
    cd dist
    shasum -a 256 -c checksums.txt > /dev/null
  )
done
diff -qr "$work/first/dist" "$work/second/dist"
echo 'Two fresh local builds match. SHA-256 of checksums.txt follows.'
(cd "$work/first/dist" && shasum -a 256 checksums.txt)
if [ "$#" -eq 2 ]; then
  test -d "$2"
  diff -qr "$work/first/dist" "$2"
  echo 'Supplied static directory matches.'
fi
(
  cd "$work/first"
  env -i PATH="$PATH" node --test test/backup-restore.test.mjs test/chat-backup.test.mjs test/local-recovery.test.mjs
)
