#!/usr/bin/env bash
# pg_dump reads libpq settings from the environment / PGSERVICE / .pgpass.
set -euo pipefail
umask 077
mode=${1:-}
# Optional receipt for the owner. Never include a database URL, record or private path.
receipt() {
  [[ -n "${DESK_RECEIPT_DIR:-}" ]] || return 0
  [[ "$DESK_RECEIPT_DIR" == /* && -d "$DESK_RECEIPT_DIR" ]] || exit 2
  local tmpfile
  tmpfile=$(mktemp "$DESK_RECEIPT_DIR/.receipt.XXXXXXXX")
  printf '{"format":"desk-v1","kind":"%s","checked":%s,"created":%s,"digest":"%s"}\n' \
    "$mode" "$(date +%s)" "$(stat -c %Y "$1")" "$(sha256sum "$1" | cut -d' ' -f1)" > "$tmpfile"
  mv -T -- "$tmpfile" "$DESK_RECEIPT_DIR/$mode.json"
}
case "$mode" in
backup)
  : "${DESK_BACKUP_DIR:?Set an absolute private backup directory}"
  : "${DESK_CERT:?Set the public RSA certificate path}"
  [[ "$DESK_BACKUP_DIR" == /* && "$DESK_CERT" == /* && -f "$DESK_CERT" ]] || exit 2
  [[ -n "${PGSERVICE:-}" || ( -n "${PGHOST:-}" && -n "${PGDATABASE:-}" ) ]] || { echo "Specify the database." >&2; exit 2; }
  mkdir -p -- "$DESK_BACKUP_DIR"
  cd -- "$DESK_BACKUP_DIR"
  tmp=$(mktemp -d .building.XXXXXXXX)
  trap 'rm -rf -- "$tmp"' EXIT
  name="mahadev-$(date -u +%Y%m%dT%H%M%SZ)-${tmp##*.}"
  pg_dump --no-password --format=custom --lock-wait-timeout=30s |
    openssl cms -encrypt -binary -aes-256-gcm -stream -outform DER -out "$tmp/database.cms" "$DESK_CERT"
  test -s "$tmp/database.cms"
  (cd "$tmp" && sha256sum database.cms > SHA256SUMS && sha256sum --check SHA256SUMS)
  mv -T -- "$tmp" "$name"
  trap - EXIT
  echo "Encrypted archive created: $DESK_BACKUP_DIR/$name"
  ;;
check)
  : "${DESK_BACKUP_DIR:?Set an absolute private backup directory}"
  [[ "$DESK_BACKUP_DIR" == /* ]] || exit 2
  cd -- "$DESK_BACKUP_DIR"
  export LC_ALL=C
  shopt -s nullglob
  archives=(mahadev-????????T??????Z-*/ )
  (( ${#archives[@]} )) || { echo "No completed backup found." >&2; exit 1; }
  latest=${archives[-1]}
  cd -- "$latest"
  test -s database.cms && test -s SHA256SUMS || { echo "Incomplete backup." >&2; exit 1; }
  [[ $(sha256sum database.cms) == "$(cat SHA256SUMS)" ]] || { echo "Archive damaged." >&2; exit 1; }
  age=$(( $(date +%s) - $(stat -c %Y database.cms) ))
  (( age >= 0 && age <= 86400 )) || { echo "Backup overdue or clock incorrect." >&2; exit 1; }
  receipt database.cms
  echo "Backup checksum verified. Age in seconds: $age"
  ;;
verify)
  script=$(realpath "$0")
  bash "$script" check
  export LC_ALL=C
  shopt -s nullglob
  archives=("$DESK_BACKUP_DIR"/mahadev-????????T??????Z-*/)
  exec bash "$script" drill "${archives[-1]}"
  ;;
drill)
  # No destination argument. A drill can only create a fresh isolated cluster.
  [[ $# == 2 ]] || exit 2
  archive=$(realpath -- "$2")
  (cd "$archive" && [[ $(sha256sum database.cms) == "$(cat SHA256SUMS)" ]]) || { echo "Archive damaged." >&2; exit 1; }
  unset PGHOST PGHOSTADDR PGPORT PGDATABASE PGUSER PGPASSWORD PGSERVICE PGSERVICEFILE PGPASSFILE PGOPTIONS PGSSLMODE
  tmp=$(mktemp -d /tmp/mahadev-drill.XXXXXXXX)
  cleanup() {
    if [[ -e "$tmp/data/postmaster.pid" ]]; then
      pg_ctl -D "$tmp/data" -m fast -w stop >/dev/null || return 1
    fi
    rm -rf -- "$tmp"
  }
  trap cleanup EXIT
  : "${DESK_KEY:?Set the recovery private key path}"
  export PGHOST=127.0.0.1 PGPORT=$((30000+RANDOM%20000)) PGDATABASE=postgres PGUSER=drill
  openssl rand -hex 32 > "$tmp/password"
  initdb -D "$tmp/data" --username=drill --pwfile="$tmp/password" --auth-local=reject --auth-host=scram-sha-256 --encoding=UTF8 --locale=C >/dev/null
  pg_ctl -D "$tmp/data" -l "$tmp/postgres.log" -o "-h 127.0.0.1 -p $PGPORT -k ''" -w start >/dev/null
  export PGPASSFILE="$tmp/pgpass"
  printf '127.0.0.1:%s:postgres:drill:%s\n' "$PGPORT" "$(cat "$tmp/password")" > "$PGPASSFILE"
  openssl cms -decrypt -binary -inform DER -in "$archive/database.cms" -inkey "$DESK_KEY" |
    pg_restore --no-password --single-transaction --no-owner --no-privileges --dbname=postgres
  psql -X -v ON_ERROR_STOP=1 -c 'SELECT count(*) AS register_rows FROM public."RegisterEntry";' -c 'SELECT count(*) AS closing_rows FROM public."DailyClosing";' -c 'SELECT count(*) AS audit_rows FROM public."AuditLog";'
  receipt "$archive/database.cms"
  echo "Restore drill passed. No live database was modified."
  ;;
*) echo "Usage: bash desk-backup.sh backup | check | drill ARCHIVE_DIRECTORY" >&2; exit 2 ;;
esac
