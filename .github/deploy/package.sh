#!/usr/bin/env bash
set -euo pipefail
out="${RUNNER_TEMP:?}/menumoir"
mkdir -p "$out"
.github/deploy/node_modules/.bin/wrangler pages functions build functions \
  --outdir="$out/functions" --compatibility-date=2026-12-01 --minify
cp -R dist "$out/site"
cp "$out/functions/index.js" "$out/site/_worker.js"
(cd "$out/site" && shasum -a 256 -c checksums.txt)
