#!/usr/bin/env bash
# Restore a backup by hand.
#
# There is no automatic restore and no default file. You name the backup you
# want. Nothing runs from cron.
#
#   ./scripts/restore.sh --file backups/kampivo-20261214-020000.sql
#   ./scripts/restore.sh --file <file> --test      # load into a scratch database
#   ./scripts/restore.sh --file <file> --yes       # skip the typed confirmation
#   ./scripts/restore.sh --file <file> --database postgres://user:pass@host/db
#
# A real restore replaces the tables in the target database. Read the warning
# and type RESTORE to continue.
set -euo pipefail

cd "$(dirname "$0")/.."

FILE=""
TARGET="${RESTORE_DATABASE_URL:-}"
TEST_ONLY=0
ASSUME_YES=0
DB_CONTAINER="${DB_CONTAINER:-kampivo-pg}"
DB_NAME="${DB_NAME:-kampivo}"
DB_USER="${DB_USER:-kampivo}"
TEST_DB="${TEST_DB:-kampivo_restore_test}"

usage() {
  cat <<'TEXT'
Usage: scripts/restore.sh --file <backup.sql> [options]

  --file PATH       The backup to restore. Required. No default.
  --database URL    Restore into this database instead of the app database.
  --test            Load the file into a scratch database, check it, then drop
                    the scratch database. The app data is not touched.
  --yes             Do not ask for the typed confirmation.
  --help            Show this text.
TEXT
}

while [ $# -gt 0 ]; do
  case "$1" in
    --file)
      FILE="${2:-}"
      shift 2
      ;;
    --database)
      TARGET="${2:-}"
      shift 2
      ;;
    --test)
      TEST_ONLY=1
      shift
      ;;
    --yes)
      ASSUME_YES=1
      shift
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

if [ -z "$FILE" ]; then
  echo "Name the backup file with --file. Restore is never automatic." >&2
  usage >&2
  exit 2
fi
if [ ! -f "$FILE" ]; then
  echo "The file was not found: $FILE" >&2
  exit 1
fi
if [ ! -s "$FILE" ]; then
  echo "The file is empty. Do not restore it." >&2
  exit 1
fi

# Prove the file was not changed after the backup wrote it.
if [ -f "$FILE.sha256" ]; then
  if ! (cd "$(dirname "$FILE")" && sha256sum -c "$(basename "$FILE").sha256" >/dev/null 2>&1); then
    echo "The checksum does not match. The file may be damaged. Stop." >&2
    exit 1
  fi
  echo "Checksum: OK."
fi

use_container() {
  docker ps --format '{{.Names}}' 2>/dev/null | grep -qx "$DB_CONTAINER"
}

psql_run() {
  # $1 database, then the psql arguments
  local database="$1"
  shift
  if use_container && [ -z "$TARGET" ]; then
    docker exec -i "$DB_CONTAINER" psql -U "$DB_USER" -d "$database" -v ON_ERROR_STOP=1 "$@"
  else
    psql "$TARGET" -v ON_ERROR_STOP=1 "$@"
  fi
}

if [ "$TEST_ONLY" -eq 1 ]; then
  if [ -n "$TARGET" ]; then
    echo "--test and --database cannot be used together." >&2
    exit 2
  fi
  if ! use_container; then
    echo "--test needs the $DB_CONTAINER container. Start it first." >&2
    exit 1
  fi

  echo "Restore test into the scratch database $TEST_DB. The app data is not touched."
  docker exec -i "$DB_CONTAINER" psql -U "$DB_USER" -d postgres -v ON_ERROR_STOP=1 \
    -c "DROP DATABASE IF EXISTS \"$TEST_DB\" WITH (FORCE)" \
    -c "CREATE DATABASE \"$TEST_DB\"" >/dev/null
  docker exec -i "$DB_CONTAINER" psql -U "$DB_USER" -d "$TEST_DB" -v ON_ERROR_STOP=1 -f - < "$FILE" >/dev/null

  TABLES="$(docker exec -i "$DB_CONTAINER" psql -U "$DB_USER" -d "$TEST_DB" -tAc \
    "select count(*) from information_schema.tables where table_schema = 'public'")"
  USERS="$(docker exec -i "$DB_CONTAINER" psql -U "$DB_USER" -d "$TEST_DB" -tAc \
    "select count(*) from users" 2>/dev/null || echo "?")"

  docker exec -i "$DB_CONTAINER" psql -U "$DB_USER" -d postgres -v ON_ERROR_STOP=1 \
    -c "DROP DATABASE IF EXISTS \"$TEST_DB\" WITH (FORCE)" >/dev/null

  echo "Restore test passed: $TABLES tables, $USERS user row(s). The scratch database is dropped."
  exit 0
fi

echo ""
echo "This will replace the tables in:"
if [ -n "$TARGET" ]; then
  echo "  database: the address given with --database"
else
  echo "  database: $DB_NAME (the app database)"
fi
echo "  file:     $FILE"
echo ""
echo "Stop the app before a real restore. Old sign-ins and new rows since the"
echo "backup are lost."
echo ""

if [ "$ASSUME_YES" -ne 1 ]; then
  printf 'Type RESTORE to continue: '
  read -r answer
  if [ "$answer" != "RESTORE" ]; then
    echo "Nothing was changed."
    exit 1
  fi
fi

psql_run "$DB_NAME" -f - < "$FILE"
echo "Restore finished from $FILE."
echo "Start the app and sign in to check the data."
