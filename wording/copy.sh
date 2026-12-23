#!/bin/bash
# Saves what Relay says to a store that chose no words, for wording-test.mjs to compare with:
#
#   bash wording/copy.sh [commit]
#
# Run it after other work with sentences of its own was merged, on that commit. It also sets
# how many leftovers each part may have to what there is now. What it changes is in git
# diff: read it, as from then on that is what counts as right.
set -euo pipefail
cd "$(dirname "$0")/.."
commit=$(git rev-parse --verify "${1:-HEAD}^{commit}")
old=$(mktemp -d)
trap 'rm -rf "$old"' EXIT
git archive "$commit" app server package.json | tar -x -C "$old"
ln -s "$PWD/node_modules" "$old/node_modules"
node --no-warnings wording/copy.mjs "$old" "$commit"
npx prettier --write wording/copy.json wording/{store,staff,mail}.mjs >/dev/null
