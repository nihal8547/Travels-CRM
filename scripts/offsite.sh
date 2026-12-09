#!/bin/sh
# Copies the daily backups to storage outside this server (Google Drive, S3, Backblaze,
# Hostinger FTP...), using rclone. Run by the "offsite" service in docker-compose.yml.
# OFFSITE_REMOTE is an rclone remote and folder, for example  gdrive:travels-crm-backups
# The remote is set up once in deploy/rclone.conf (see docs/GO-LIVE.md).
# Every hour it copies new backup files; files already there are skipped. Remote files
# older than OFFSITE_KEEP_DAYS (default 90) are deleted.
set -eu
: "${OFFSITE_REMOTE:?Set OFFSITE_REMOTE, for example gdrive:travels-crm-backups}"
KEEP="${OFFSITE_KEEP_DAYS:-90}"
echo "[offsite] copying /backups to $OFFSITE_REMOTE every hour, keeping $KEEP days there"
while true; do
  if rclone copy /backups "$OFFSITE_REMOTE" --include 'traveldesk-*.dump' --ignore-existing; then
    echo "[offsite] ok $(date '+%Y-%m-%d %H:%M')"
    rclone delete "$OFFSITE_REMOTE" --include 'traveldesk-*.dump' --min-age "${KEEP}d" || true
  else
    echo "[offsite] FAILED $(date '+%Y-%m-%d %H:%M')" >&2
  fi
  sleep 3600
done
