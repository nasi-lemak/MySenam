#!/usr/bin/env bash
#
# Wipe a staging install back to a fresh start: an empty database, made again
# by the app's migrations on its next start, with the four made-up starter
# venues. Installed by setup.sh as /usr/local/sbin/mysenam-reset-staging.
#
#   mysenam-reset-staging            # asks you to type the site's address
#   mysenam-reset-staging --yes      # no question (for a timer)
#
# It refuses unless /etc/mysenam/env says MYSENAM_SYNTHETIC_DATA=on: an install
# with real venues or customers never has that setting, so this can never run
# against production. The backups in /var/lib/mysenam/backups and the key file
# are left alone; nothing else of the app's lives outside the database.
#
# Afterwards sign in at /admin and press "Load demo data" for the invented
# fortnight of bookings (docs/operations/deployment.md#staging-before-a-release).
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo "Run this as root." >&2; exit 1; }

# MYSENAM_ENV_FILE is for the tests (tests/reset-staging.test.ts); the server has one settings file.
ENV_FILE="${MYSENAM_ENV_FILE:-/etc/mysenam/env}"
[[ -r $ENV_FILE ]] || { echo "No $ENV_FILE: is this a MySenam server?" >&2; exit 1; }

# The one value a line holds, read as the service reads it (no quotes, no export).
setting() { sed -n "s/^$1=//p" "$ENV_FILE" | tail -n 1 | tr -d '\r'; }

synthetic="$(setting MYSENAM_SYNTHETIC_DATA | tr '[:upper:]' '[:lower:]' | xargs)"
if [[ $synthetic != "on" ]]; then
  echo "Refused: $ENV_FILE does not say MYSENAM_SYNTHETIC_DATA=on." >&2
  echo "Only a staging install, holding invented data, may be reset. Production is never reset." >&2
  exit 1
fi

url="$(setting DATABASE_URL)"
# postgres://user:password@host:port/name → the role and the database, never printing the password.
role="$(sed -E 's#^postgres(ql)?://([^:@/]+).*#\2#' <<<"$url")"
db="$(sed -E 's#^.*/([^/?]+)(\?.*)?$#\1#' <<<"$url")"
if [[ -z $role || -z $db || $role == "$url" || $db == "$url" ]]; then
  echo "Could not read the database's name and owner from DATABASE_URL in $ENV_FILE." >&2
  exit 1
fi
site="$(setting MYSENAM_URL)"

if [[ ${1:-} != "--yes" ]]; then
  echo "This deletes everything in the database \"$db\" at ${site:-this server}: every venue, account and booking."
  read -r -p "Type the site's address (${site#https://}) to go on: " answer
  [[ $answer == "${site#https://}" ]] || { echo "Not the same: nothing was changed." >&2; exit 1; }
fi

echo "Stopping the app…"
systemctl stop mysenam
echo "Making the database again, empty…"
runuser -u postgres -- dropdb --if-exists --force "$db"
runuser -u postgres -- createdb -O "$role" "$db"
echo "Starting the app (its migrations make the tables and the starter venues)…"
systemctl start mysenam

for _ in $(seq 1 60); do
  if curl -fsS -o /dev/null "http://127.0.0.1:3000/api/health" 2>/dev/null; then
    echo "Done. Sign in at ${site:-the site}/admin with ADMIN_EMAIL and press \"Load demo data\"."
    exit 0
  fi
  sleep 2
done
echo "The app did not answer within two minutes: see journalctl -u mysenam -n 50." >&2
exit 1
