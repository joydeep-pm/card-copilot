#!/bin/bash
# scripts/new-worktree.sh DIR BRANCH [BASE]
# Creates a worktree with dependencies ready. On macOS it clones node_modules (instant, no extra disk)
# when the lockfile matches, and falls back to npm ci.
set -euo pipefail
dir=$1; branch=$2; base=${3:-HEAD}
root=$(git rev-parse --show-toplevel)
git worktree add -q -b "$branch" "$dir" "$base"
if cmp -s "$root/package-lock.json" "$dir/package-lock.json" && [ -d "$root/node_modules" ] &&
   cp -Rc "$root/node_modules" "$dir/node_modules" 2>/dev/null; then
  echo "cloned node_modules into $dir"
else
  (cd "$dir" && npm ci --no-audit --no-fund)
fi
