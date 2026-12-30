#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
DESK_BACKUP_DIR=$(mktemp -d)
export DESK_BACKUP_DIR
export DESK_RECEIPT_DIR="$DESK_BACKUP_DIR"
trap 'rm -rf -- "$DESK_BACKUP_DIR"' EXIT
reject() {
  if bash desk-backup.sh check; then echo "Expected failure" >&2; exit 1; fi
}
reject
dir="$DESK_BACKUP_DIR/mahadev-20261219T000000Z-test"
mkdir "$dir"
reject
echo sample > "$dir/database.cms"
(cd "$dir" && sha256sum database.cms > SHA256SUMS)
bash desk-backup.sh check
grep -q '"kind":"check"' "$DESK_RECEIPT_DIR/check.json"
test ! -e "$DESK_RECEIPT_DIR/drill.json"
touch -d '25 hours ago'  "$dir/database.cms"
reject
touch -d '1 hour' "$dir/database.cms"
reject
echo damaged >> "$dir/database.cms"
reject
export HOME="$DESK_BACKUP_DIR" XDG_STATE_HOME="$DESK_BACKUP_DIR/state"
mkdir -p "$HOME/.config/mahadev"
printf '%s\n' '#!/bin/sh' 'echo "$1" > "$HOME/called"' > "$HOME/.config/mahadev/on-failure"
chmod 700 "$HOME/.config/mahadev/on-failure"
ln -s /bin/true "$HOME/notify-send"
PATH="$HOME:$PATH" bash failure.sh mahadev-check
grep -qx mahadev-check "$HOME/called"
grep -q '"job":"mahadev-check"' "$XDG_STATE_HOME/mahadev/mahadev-check-failure.json"
