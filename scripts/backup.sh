#!/usr/bin/env bash
# Database backup. Example cron line (runs daily at 02:00):
#   0 2 * * * /path/to/kampivo/scripts/backup.sh
#
# How long a backup is kept is your choice, in months:
#   BACKUP_RETENTION_MONTHS=6 ./scripts/backup.sh
#   ./scripts/backup.sh --keep-months 12
# There is no fixed month and no automatic restore. Restore is a separate,
# hand-run script: ./scripts/restore.sh --file <backup file>
set -euo pipefail

cd "$(dirname "$0")/.."

BACKUP_DIR="${BACKUP_DIR:-backups}"
KEEP_MONTHS="${BACKUP_RETENTION_MONTHS:-3}"
DB_CONTAINER="${DB_CONTAINER:-kampivo-pg}"
DB_NAME="${DB_NAME:-kampivo}"
DB_USER="${DB_USER:-kampivo}"

usage() {
  cat <<'TEXT'
Usage: scripts/backup.sh [options]

  --keep-months N   How many months to keep. 1 to 120. Default 3,
                    or BACKUP_RETENTION_MONTHS.
  --dir PATH        Backup folder. Default "backups", or BACKUP_DIR.
  --help            Show this text.

A backup is never restored automatically. Use scripts/restore.sh when you
need the data back.
TEXT
}

while [ $# -gt 0 ]; do
  case "$1" in
    --keep-months)
      KEEP_MONTHS="${2:-}"
      shift 2
      ;;
    --dir)
      BACKUP_DIR="${2:-}"
      shift 2
      ;;
    --help|-h)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

case "$KEEP_MONTHS" in
  ''|*[!0-9]*)
    echo "The retention must be a whole number of months." >&2
    exit 2
    ;;
esac
if [ "$KEEP_MONTHS" -lt 1 ] || [ "$KEEP_MONTHS" -gt 120 ]; then
  echo "Choose a retention between 1 and 120 months." >&2
  exit 2
fi

mkdir -p "$BACKUP_DIR"

STAMP="$(date +%Y%m%d-%H%M%S)"
FILE="$BACKUP_DIR/kampivo-$STAMP.sql"

# Prefer the running container. Fall back to a direct connection.
if docker ps --format '{{.Names}}' 2>/dev/null | grep -qx "$DB_CONTAINER"; then
  docker exec "$DB_CONTAINER" pg_dump -U "$DB_USER" -d "$DB_NAME" --no-owner > "$FILE"
else
  : "${DATABASE_URL:?Set DATABASE_URL or start the database container.}"
  pg_dump "$DATABASE_URL" --no-owner > "$FILE"
fi

# An empty file is a failed backup, not a good one.
if [ ! -s "$FILE" ]; then
  rm -f "$FILE"
  echo "Backup failed: the dump is empty." >&2
  exit 1
fi

# A checksum lets restore.sh prove the file was not changed. The name inside
# the file is relative to the backup folder, so restore.sh can check it after
# it changes into that folder.
( cd "$BACKUP_DIR" && sha256sum "$(basename "$FILE")" ) > "$FILE.sha256" 2>/dev/null || true

# Remove files older than the chosen number of months. A month is counted as
# 31 days, so a kept file is never younger than the setting.
KEEP_DAYS=$((KEEP_MONTHS * 31))
find "$BACKUP_DIR" -maxdepth 1 -name 'kampivo-*.sql' -type f -mtime +"$KEEP_DAYS" -delete
find "$BACKUP_DIR" -maxdepth 1 -name 'kampivo-*.sql.sha256' -type f -mtime +"$KEEP_DAYS" -delete

echo "Backup saved: $FILE"
echo "Retention: $KEEP_MONTHS month(s), about $KEEP_DAYS days."
