#!/bin/sh
# Run from the Git root with a reviewed commit. Only tracked files enter each build.
set -eu
if [ "$#" -lt 1 ] || [ "$#" -gt 2 ]; then
  echo 'Usage: sh scripts/review-build.sh COMMIT [STATIC_DIRECTORY]' >&2
  exit 2
fi
revision=$(git rev-parse --verify --end-of-options "$1^{commit}")
test "$(git rev-parse --show-prefix)" = ""
work=$(mktemp -d "${TMPDIR:-/tmp}/menumoir-review.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
trap 'exit 1' HUP INT TERM
printf 'Reviewing %s with %s\n' "$revision" "$(node --version)"
git archive --format=tar -o "$work/source.tar" "$revision"
for copy in first second
do
  mkdir "$work/$copy"
  tar -xf "$work/source.tar" -C "$work/$copy"
  (
    cd "$work/$copy"
    env -i PATH="$PATH" node build.mjs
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
