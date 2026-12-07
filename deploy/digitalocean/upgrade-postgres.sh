#!/usr/bin/env bash
#
# Move this server's database from an older PostgreSQL (the system's own:
# 15 on Debian 12, 16 on Ubuntu 24.04, 17 on Debian 13) to PostgreSQL 19, from the PostgreSQL project's
# apt repository (apt.postgresql.org). Run it
# once, as root, after deploying a version of MySenam that is verified on 19,
# preferably inside tmux:
#
#   bash /srv/mysenam/current/deploy/digitalocean/upgrade-postgres.sh
#
# What it does, in order, stopping at the first thing that goes wrong:
#
#   1. Checks: the cluster on port 5432 is an older version and running,
#      the repository serves this system's release, and the disk has room for a
#      second copy of the database.
#   2. Takes a backup with the app, as a deploy does.
#   3. Adds the PostgreSQL apt repository (signed; pgdg.sh), installs
#      postgresql-19, keeps Postgres patched by unattended-upgrades from it,
#      and pins it so a later major version is never installed unasked.
#   4. Stops the app, copies the database into a new 19 cluster with
#      pg_upgradecluster (a dump and reload), which takes the old port, and
#      gives it the kit's settings.
#   5. Starts the app on 19 and checks the site answers.
#
# The old cluster is kept, stopped, on another port, untouched: if the app does
# not come back on 19 the script puts the old one back itself. To go back later by hand,
# or to remove 16 once you are content, see "Upgrading PostgreSQL" in
# deploy/digitalocean/README.md. Safe to run again: a server already on 19 is
# left as it is.
set -euo pipefail

CLUSTER=main

[[ $EUID -eq 0 ]] || { echo "Run this as root." >&2; exit 1; }
step() { printf '\n== %s\n' "$*"; }
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
for f in postgresql.conf pgdg.sh; do
  [[ -f "$here/$f" ]] || { echo "$f is missing: run this from the kit (deploy/digitalocean)." >&2; exit 1; }
done
# shellcheck source=pgdg.sh
. "$here/pgdg.sh"
NEW=$PG_MAJOR

step "Checks"
if pg_lsclusters -h 2>/dev/null | awk -v v="$NEW" -v c="$CLUSTER" '$1 == v && $2 == c && $3 == 5432' | grep -q .; then
  echo "PostgreSQL $NEW is already the database on port 5432: nothing to do."
  exit 0
fi
# The version to move from is the one holding the database: cluster '$CLUSTER' on port 5432.
OLD=$(pg_lsclusters -h | awk -v c="$CLUSTER" '$2 == c && $3 == 5432 {print $1; exit}')
if [[ -z "$OLD" ]]; then
  echo "There is no PostgreSQL cluster '$CLUSTER' on port 5432 here to upgrade. pg_lsclusters shows:" >&2
  pg_lsclusters >&2
  exit 1
fi
if ! [[ "$OLD" =~ ^[0-9]+$ ]] || (( OLD >= NEW )); then
  echo "Port 5432 runs PostgreSQL $OLD, which this script does not move to $NEW." >&2
  exit 1
fi
echo "PostgreSQL $OLD '$CLUSTER' holds the database; moving it to $NEW."
pg_lsclusters -h | awk -v v="$OLD" -v c="$CLUSTER" '$1 == v && $2 == c && $3 == 5432 && $4 == "online"' | grep -q . \
  || { echo "PostgreSQL $OLD '$CLUSTER' is not running on port 5432; start it first (systemctl start postgresql@$OLD-$CLUSTER)." >&2; exit 1; }
DB_BYTES=$(runuser -u postgres -- psql -p 5432 -tAc "SELECT COALESCE(SUM(pg_database_size(datname)), 0) FROM pg_database")
FREE_BYTES=$(( $(df --output=avail -k /var/lib/postgresql | tail -1) * 1024 ))
# A second copy of the database, its indexes rebuilt, and room to spare.
NEED_BYTES=$(( DB_BYTES * 2 + 1024 * 1024 * 1024 ))
echo "Database: $(( DB_BYTES / 1024 / 1024 )) MB; free: $(( FREE_BYTES / 1024 / 1024 )) MB; needed: $(( NEED_BYTES / 1024 / 1024 )) MB."
(( FREE_BYTES >= NEED_BYTES )) || { echo "Not enough free disk for a second copy of the database. Free some space first." >&2; exit 1; }
systemctl is-active --quiet mysenam || { echo "The app is not running: deploy first (mysenam-deploy), then run this." >&2; exit 1; }
# shellcheck source=/dev/null
CODENAME=$(. /etc/os-release && echo "$VERSION_CODENAME")
curl -fsS -o /dev/null "https://apt.postgresql.org/pub/repos/apt/dists/${CODENAME}-pgdg/Release" \
  || { echo "The PostgreSQL repository has no packages for this system's release ($CODENAME); nothing was changed." >&2; exit 1; }

step "Backup"
mysenam-run npm run backup || { echo "The backup failed; nothing was changed." >&2; exit 1; }

step "PostgreSQL $NEW from apt.postgresql.org"
use_pgdg
DEBIAN_FRONTEND=noninteractive apt-get install -yq "postgresql-$NEW" "postgresql-client-$NEW"
# Installing it makes an empty '$CLUSTER' cluster on a spare port. pg_upgradecluster makes its own, so that one goes,
# but only if it really is empty: no database but the ones every new cluster has.
if pg_lsclusters -h | awk -v v="$NEW" -v c="$CLUSTER" '$1 == v && $2 == c' | grep -q .; then
  NEW_PORT=$(pg_lsclusters -h | awk -v v="$NEW" -v c="$CLUSTER" '$1 == v && $2 == c {print $3}')
  OTHERS=$(runuser -u postgres -- psql -p "$NEW_PORT" -tAc "SELECT COUNT(*) FROM pg_database WHERE datname NOT IN ('postgres', 'template0', 'template1')" 2>/dev/null || echo "?")
  if [[ "$OTHERS" != "0" ]]; then
    echo "A PostgreSQL $NEW cluster '$CLUSTER' already holds data (port $NEW_PORT); not touching it. Look at it with pg_lsclusters." >&2
    exit 1
  fi
  pg_dropcluster --stop "$NEW" "$CLUSTER"
fi

put_back() {
  echo "Putting PostgreSQL $OLD back." >&2
  systemctl stop mysenam || true
  if pg_lsclusters -h | awk -v v="$NEW" -v c="$CLUSTER" '$1 == v && $2 == c' | grep -q .; then
    pg_ctlcluster "$NEW" "$CLUSTER" stop 2>/dev/null || true
    pg_conftool "$NEW" "$CLUSTER" set port 5433
    echo manual > "/etc/postgresql/$NEW/$CLUSTER/start.conf"
  fi
  pg_conftool "$OLD" "$CLUSTER" set port 5432
  echo auto > "/etc/postgresql/$OLD/$CLUSTER/start.conf"
  systemctl daemon-reload
  systemctl start "postgresql@$OLD-$CLUSTER"
  systemctl start mysenam
  echo "The app is back on PostgreSQL $OLD, as it was. The $NEW cluster, if one was made, is stopped on port 5433." >&2
}

step "Copy the database into PostgreSQL $NEW (the site is down meanwhile)"
systemctl stop mysenam
STARTED=$(date +%s)
if ! pg_upgradecluster -v "$NEW" "$OLD" "$CLUSTER"; then
  echo "pg_upgradecluster failed; PostgreSQL $OLD is untouched." >&2
  put_back
  exit 1
fi
install -d "/etc/postgresql/$NEW/$CLUSTER/conf.d"
cp "$here/postgresql.conf" "/etc/postgresql/$NEW/$CLUSTER/conf.d/mysenam.conf"
# The old cluster stays stopped and does not start with the machine.
echo manual > "/etc/postgresql/$OLD/$CLUSTER/start.conf"
systemctl daemon-reload
systemctl restart "postgresql@$NEW-$CLUSTER"
# The app's service starts after the database, whichever version runs it.
if [[ -f /etc/systemd/system/mysenam.service ]] && ! grep -q "postgresql@$NEW-$CLUSTER.service" /etc/systemd/system/mysenam.service; then
  sed -i "s/^After=\(.*\)$/After=\1 postgresql@$NEW-$CLUSTER.service/" /etc/systemd/system/mysenam.service
  systemctl daemon-reload
fi

step "Start the app on PostgreSQL $NEW"
VERSION=$(runuser -u postgres -- psql -p 5432 -tAc "SHOW server_version")
echo "Port 5432 now runs PostgreSQL $VERSION."
[[ "$VERSION" == "$NEW".* ]] || { echo "Port 5432 is not PostgreSQL $NEW." >&2; put_back; exit 1; }
systemctl start mysenam
for _ in $(seq 1 60); do
  curl -fsS -o /dev/null http://127.0.0.1:3000/api/health 2>/dev/null && break
  sleep 1
done
if ! curl -fsS -o /dev/null http://127.0.0.1:3000/api/health; then
  echo "The app did not answer on PostgreSQL $NEW within a minute. Its last lines:" >&2
  journalctl -u mysenam -n 30 --no-pager >&2 || true
  put_back
  exit 1
fi
pg_lsclusters
echo
echo "Done in $(( $(date +%s) - STARTED )) seconds of downtime: the app runs on PostgreSQL $VERSION."
echo "PostgreSQL $OLD is kept, stopped, on another port. Take a backup now (mysenam-run npm run backup) and, once you are"
echo "content, remove it as \"Upgrading PostgreSQL\" in deploy/digitalocean/README.md says."
