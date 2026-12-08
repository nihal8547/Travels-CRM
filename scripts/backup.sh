#!/bin/sh
# Daily database backup, run by the "backup" service in docker-compose.yml.
# Every 10 minutes it checks: if it is past BACKUP_TIME and today has no backup yet,
# it makes one. So a restart or a sleeping server never misses a day.
# Files: /backups/traveldesk-YYYY-MM-DD_HHMM.dump (pg_dump custom format).
# Files older than BACKUP_KEEP_DAYS days are deleted.
set -eu
KEEP="${BACKUP_KEEP_DAYS:-14}"
AT="${BACKUP_TIME:-02:30}"
DIR=/backups
mkdir -p "$DIR"
echo "[backup] daily at $AT ($TZ), keeping $KEEP days"
# Give the app a minute to apply any database upgrade before the first backup.
sleep 60

backup() {
  name="$DIR/traveldesk-$(date +%Y-%m-%d_%H%M).dump"
  if pg_dump -Fc --no-owner --no-privileges -f "$name.part"; then
    mv "$name.part" "$name"
    echo "[backup] saved $name ($(du -h "$name" | cut -f1))"
  else
    rm -f "$name.part"
    echo "[backup] FAILED" >&2
  fi
  find "$DIR" -name 'traveldesk-*.dump' -mtime +"$KEEP" -delete
  find "$DIR" -name '*.part' -mmin +120 -delete
}

while true; do
  today="$(date +%Y-%m-%d)"
  now="$(date +%H%M)"
  if [ "$now" -ge "$(echo "$AT" | tr -d :)" ]; then
    if ! ls "$DIR"/traveldesk-"$today"_*.dump >/dev/null 2>&1; then backup; fi
  fi
  sleep 600
done
