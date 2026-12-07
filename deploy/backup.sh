#!/usr/bin/env bash
# Dumps the database, keeps two weeks of dumps on this machine, and copies each to
# VO_BACKUP_REMOTE, if one is set, which keeps 90 days. Run each night by vo-backup.timer, as
# the `vo` user; by hand: sudo systemctl start vo-backup
#
# To restore a dump, into an empty database `vo`, with the server stopped:
#   pg_restore --no-owner -d vo /var/backups/vo/vo-<when>.dump

set -euo pipefail

DIR=/var/backups/vo
dump=$DIR/vo-$(date -u +%Y-%m-%dT%H%MZ).dump

# Written aside and moved, so a dump cut short is never taken for a whole one.
pg_dump --format=custom --dbname=vo --file="$dump.part"
mv "$dump.part" "$dump"
echo "dumped $(du -h "$dump" | cut -f1) to $dump"

find "$DIR" -name 'vo-*.dump' -mtime +14 -delete
find "$DIR" -name 'vo-*.dump.part' -mmin +60 -delete

if [ -n "${VO_BACKUP_REMOTE:-}" ]; then
  rclone copy "$dump" "$VO_BACKUP_REMOTE"
  rclone delete --min-age 90d --include 'vo-*.dump' "$VO_BACKUP_REMOTE"
  echo "copied to $VO_BACKUP_REMOTE"
fi
