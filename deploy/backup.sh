#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
cd "$(dirname "$0")/.."
mode="${1:-database}"
[[ "$mode" == database || "$mode" == full ]] || { echo "Usage: backup.sh [database|full]" >&2; exit 1; }
mkdir -p backups
keep_db="${BACKUP_KEEP_DB:-10}"
prune_db_backups() {
  if [[ "$keep_db" =~ ^[1-9][0-9]*$ ]]; then
    while IFS= read -r old; do
      if [[ -n "$old" ]]; then
        rm -f "$old"
      fi
    done < <(find backups -maxdepth 1 -type f -name '*.sql.gz' | sort -r | tail -n +"$((keep_db + 1))")
  fi
}
rm -f backups/*.partial
prune_db_backups
base="backups/$(date -u +%Y%m%dT%H%M%SZ)-$$"
trap 'rm -f "$base.sql.gz.partial" "$base.files.tar.gz.partial"' EXIT
bash deploy/compose.sh exec -T db sh -c \
  'MYSQL_PWD="$MYSQL_PASSWORD" exec mysqldump -u "$MYSQL_USER" --single-transaction --quick --no-tablespaces --set-gtid-purged=OFF --hex-blob "$MYSQL_DATABASE"' \
  | gzip > "$base.sql.gz.partial"
mv "$base.sql.gz.partial" "$base.sql.gz"
prune_db_backups
if [[ "$mode" == full ]]; then
  tar -czf "$base.files.tar.gz.partial" data/storage data/map data/ref data/state
  mv "$base.files.tar.gz.partial" "$base.files.tar.gz"
fi
echo "Backup saved: $base"
