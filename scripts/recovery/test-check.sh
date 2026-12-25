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
