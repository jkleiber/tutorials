#!/usr/bin/env bash
# Sets up a timer, for the current user, that keeps this server's copy of the site up to date.
# Usage: deploy/install.sh [folder the web server serves]
set -euo pipefail

repo=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
site_dir=$(realpath -m "${1:-$repo/dist}")

for tool in git node npm rsync flock systemctl; do
  command -v "$tool" >/dev/null || { echo "Install $tool first." >&2; exit 1; }
done
node -e 'const [a, b] = process.versions.node.split("."); process.exit(a > 22 || (a == 22 && b >= 12) ? 0 : 1)' ||
  { echo "Node 22.12 or newer is needed. This is $(node -v)." >&2; exit 1; }
mkdir -p "$site_dir"
[[ -w $site_dir ]] || { echo "$USER cannot write to $site_dir." >&2; exit 1; }

units=${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user
mkdir -p "$units"
cat >"$units/tutorials-site.service" <<UNIT
[Unit]
Description=Update the tutorials site from GitHub

[Service]
Type=oneshot
Environment="SITE_DIR=$site_dir"
Environment="PATH=$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin"
ExecStart="$repo/deploy/update-site.sh"
UMask=0022
Nice=10
TimeoutStartSec=15min
UNIT
cat >"$units/tutorials-site.timer" <<UNIT
[Unit]
Description=Check for a new version of the tutorials site

[Timer]
OnActiveSec=5s
OnUnitInactiveSec=2min

[Install]
WantedBy=timers.target
UNIT

systemctl --user daemon-reload
systemctl --user enable tutorials-site.timer
systemctl --user restart tutorials-site.timer
echo "Installed. $site_dir will follow the main branch."

if [[ $(loginctl show-user "$USER" -p Linger --value 2>/dev/null) != yes ]]; then
  echo "To keep it running while you are logged out: sudo loginctl enable-linger $USER"
fi
