#!/usr/bin/env bash
# Rebuilds the site when origin/main has a new commit. Run by the timer that install.sh sets up.
# SITE_DIR is the folder the web server serves (default: dist/ in this clone).
set -euo pipefail

# Bash reads scripts as it runs them, and updating the clone can replace this file. Wrapping the
# work in a function makes bash read all of it first.
main() {
  cd "$(dirname "${BASH_SOURCE[0]}")/.."
  local site_dir=${SITE_DIR:-$PWD/dist}
  local deployed=.git/deployed-commit

  exec 9>.git/update-site.lock
  flock -n 9 || exit 0

  git fetch --quiet origin main
  local commit
  commit=$(git rev-parse origin/main)
  if [[ -f $deployed && $(<"$deployed") == "$commit" ]]; then exit 0; fi

  # The copy below deletes old files, so refuse a folder that holds something else.
  if [[ -n $(ls -A "$site_dir" 2>/dev/null) && ! -f $site_dir/pid-control.html ]]; then
    echo "$site_dir has files in it that are not this site. Nothing was changed." >&2
    exit 1
  fi

  echo "Building $commit"
  if [[ $(git branch --show-current) != main ]]; then
    echo "This clone must have the main branch checked out." >&2
    exit 1
  fi
  git merge --quiet --ff-only origin/main

  # Build elsewhere first, so a failed test or build leaves the live site alone.
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  npm ci --no-audit --no-fund
  npm test
  npm run build -- --outDir "$work/site" --emptyOutDir
  mkdir -p "$site_dir"
  rsync -a --delete-after "$work/site/" "$site_dir/"

  echo "$commit" >"$deployed"
  echo "Deployed $commit to $site_dir"
}

main "$@"
exit
