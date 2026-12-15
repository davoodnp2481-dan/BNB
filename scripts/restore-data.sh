#!/usr/bin/env bash
# Restores the SQLite database from the "data" branch (if it exists) into data/bnb-lab.sqlite.
set -euo pipefail
mkdir -p data
if git ls-remote --exit-code --heads origin data >/dev/null 2>&1; then
  git fetch --depth=1 origin data
  if git show FETCH_HEAD:bnb-lab.sqlite > data/restore.tmp 2>/dev/null && [ -s data/restore.tmp ]; then
    mv data/restore.tmp data/bnb-lab.sqlite; echo "database restored from data branch"
  else rm -f data/restore.tmp; echo "data branch has no database yet"; fi
else echo "no data branch yet: starting fresh"; fi
