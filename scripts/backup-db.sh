#!/usr/bin/env bash
# Daily server backup: whole database (all customers) + uploaded files. Keeps the last KEEP_DAYS days.
# Install once:   chmod +x scripts/backup-db.sh
# Run daily 3:15 am:  crontab -e  →  15 3 * * * /var/www/invexa/scripts/backup-db.sh >> /var/log/invexa-backup.log 2>&1
# Optional copy off the server (strongly recommended): set BACKUP_REMOTE, e.g.
#   BACKUP_REMOTE="user@other-server:/backups/invexa"   (uses scp, set up an SSH key first)
#   BACKUP_REMOTE="rclone:gdrive:invexa-backups"         (uses rclone, e.g. Google Drive)
set -euo pipefail
APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/invexa}"
KEEP_DAYS="${KEEP_DAYS:-14}"
cd "$APP_DIR"
URL="${DATABASE_URL:-$(grep -E '^DATABASE_URL=' .env | head -1 | cut -d= -f2- | tr -d '"'"'"' ')}"
[ -n "$URL" ] || { echo "DATABASE_URL not found"; exit 1; }
# mysql://user:pass@host:port/db?params
rest="${URL#mysql://}"; creds="${rest%%@*}"; hostdb="${rest#*@}"
DB_USER="${creds%%:*}"; DB_PASS="$(python3 -c 'import sys,urllib.parse;print(urllib.parse.unquote(sys.argv[1]))' "${creds#*:}")"
hostport="${hostdb%%/*}"; DB_NAME="${hostdb#*/}"; DB_NAME="${DB_NAME%%\?*}"
DB_HOST="${hostport%%:*}"; DB_PORT="${hostport#*:}"; [ "$DB_PORT" = "$hostport" ] && DB_PORT=3306
mkdir -p "$BACKUP_DIR"; chmod 700 "$BACKUP_DIR"
STAMP="$(date +%F_%H%M)"
CNF="$(mktemp)"; trap 'rm -f "$CNF"' EXIT
printf "[client]\nuser=%s\npassword=%s\nhost=%s\nport=%s\n" "$DB_USER" "$DB_PASS" "$DB_HOST" "$DB_PORT" > "$CNF"; chmod 600 "$CNF"
DUMP="$BACKUP_DIR/db_${DB_NAME}_${STAMP}.sql.gz"
mysqldump --defaults-extra-file="$CNF" --single-transaction --quick --routines --triggers "$DB_NAME" | gzip -9 > "$DUMP"
FILES="$BACKUP_DIR/files_${STAMP}.tar.gz"
tar -czf "$FILES" --ignore-failed-read $( [ -d storage ] && echo storage ) $( [ -d public/uploads ] && echo public/uploads ) .env 2>/dev/null || true
chmod 600 "$DUMP" "$FILES"
echo "$(date '+%F %T') backup ok: $(du -h "$DUMP" | cut -f1) db, $(du -h "$FILES" | cut -f1) files"
if [ -n "${BACKUP_REMOTE:-}" ]; then
  case "$BACKUP_REMOTE" in
    rclone:*) rclone copy "$DUMP" "${BACKUP_REMOTE#rclone:}" && rclone copy "$FILES" "${BACKUP_REMOTE#rclone:}" ;;
    *) scp -q "$DUMP" "$FILES" "$BACKUP_REMOTE/" ;;
  esac && echo "copied to $BACKUP_REMOTE"
fi
find "$BACKUP_DIR" -name 'db_*.sql.gz' -mtime +"$KEEP_DAYS" -delete
find "$BACKUP_DIR" -name 'files_*.tar.gz' -mtime +"$KEEP_DAYS" -delete
