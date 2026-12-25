#!/usr/bin/env bash
# CI only. The source is the disposable test service. The restore target is created by drill.
set -euo pipefail
[[ "${DESK_TEST_DB:-}" == local_ci && "${PGHOST:-}" == 127.0.0.1 && "${PGDATABASE:-}" == desk_checks ]] || exit 2
cd "$(dirname "$0")"
umask 077
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
export DESK_RECEIPT_DIR="$scratch" DESK_BACKUP_DIR="$scratch/archives" DESK_CERT="$scratch/cert.pem" DESK_KEY="$scratch/key.pem"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=Disposable -keyout "$DESK_KEY" -out "$DESK_CERT" 2>/dev/null
bash desk-backup.sh backup
bash desk-backup.sh check
bash desk-backup.sh drill "$DESK_BACKUP_DIR"/mahadev-*
node -e 'const a=require(process.env.DESK_RECEIPT_DIR+"/check.json"),b=require(process.env.DESK_RECEIPT_DIR+"/drill.json"); if(!a.digest||a.digest!==b.digest||b.kind!=="drill") process.exit(1)'
