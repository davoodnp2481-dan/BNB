#!/usr/bin/env bash
# Persists files to the orphan "data" branch (single commit, force-pushed => the repo never grows).
# usage: scripts/persist-data.sh <local-file-or-dir>:<path-on-data-branch> ...
set -euo pipefail
WORK="$(mktemp -d)"
git config user.name "bnb-lab-bot"; git config user.email "bnb-lab-bot@users.noreply.github.com"
REPO_ROOT="$(pwd)"
if git ls-remote --exit-code --heads origin data >/dev/null 2>&1; then
  git fetch --depth=1 origin data
  git worktree add --detach "$WORK/w" FETCH_HEAD
else
  git worktree add --detach "$WORK/w" HEAD
  (cd "$WORK/w" && git rm -rfq . && git clean -fdxq)
fi
for pair in "$@"; do
  src="${pair%%:*}"; dst="${pair#*:}"
  [ -e "$REPO_ROOT/$src" ] || { echo "skip missing $src"; continue; }
  mkdir -p "$WORK/w/$(dirname "$dst")"
  rm -rf "$WORK/w/$dst"
  cp -r "$REPO_ROOT/$src" "$WORK/w/$dst"
done
cd "$WORK/w"
git checkout -q --orphan data-new
git add -A
git commit -q -m "data $(date -u +%FT%TZ)" || { echo "nothing to commit"; exit 0; }
git push -f origin data-new:data
