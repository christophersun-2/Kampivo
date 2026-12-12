#!/usr/bin/env bash
# Nightly database backup. Example cron line (runs daily at 02:00):
#   0 2 * * * /path/to/kampivo/scripts/backup.sh
# Backups are kept for 14 days. Set BACKUP_DIR to change the folder.
set -euo pipefail

cd "$(dirname "$0")/.."
BACKUP_DIR="${BACKUP_DIR:-backups}"
mkdir -p "$BACKUP_DIR"

STAMP="$(date +%Y%m%d-%H%M%S)"
FILE="$BACKUP_DIR/kampivo-$STAMP.sql"

# Prefer the running container. Fall back to a direct connection.
if docker ps --format '{{.Names}}' 2>/dev/null | grep -qx 'kampivo-pg'; then
  docker exec kampivo-pg pg_dump -U kampivo -d kampivo > "$FILE"
else
  : "${DATABASE_URL:?Set DATABASE_URL or start the kampivo-pg container.}"
  pg_dump "$DATABASE_URL" > "$FILE"
fi

# Keep the last 14 days only.
find "$BACKUP_DIR" -name 'kampivo-*.sql' -type f -mtime +14 -delete
echo "Backup saved: $FILE"
