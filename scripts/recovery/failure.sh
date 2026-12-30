#!/usr/bin/env bash
set -euo pipefail
umask 077
case "$1" in mahadev-check|mahadev-drill|mahadev-backup) ;; *) exit 2;; esac
dir="${XDG_STATE_HOME:-$HOME/.local/state}/mahadev"
mkdir -p "$dir"
stamp=$(date -u +%FT%TZ)
tmp=$(mktemp "$dir/.alert.XXXXXX")
printf '{"job":"%s","failedAt":"%s"}\n' "$1" "$stamp" > "$tmp"
mv "$tmp" "$dir/$1-failure.json"
message="$1 failed at $stamp. Check the service journal and verify a fresh backup."
echo "$message" >&2
if command -v notify-send >/dev/null; then
  timeout 8 notify-send -u critical "Mahadev recovery" "$message" || true
fi
hook="$HOME/.config/mahadev/on-failure"
if [[ -x "$hook" ]]; then timeout 30 "$hook" "$1" "$stamp"; fi
