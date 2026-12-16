#!/usr/bin/env bash
#
# Put a new version live. Installed by setup.sh as /usr/local/sbin/mysenam-deploy.
#
#   mysenam-deploy             the branch in /etc/mysenam/deploy.conf
#   mysenam-deploy v1.4.0      a tag, branch or commit
#
# Puts the new version beside the live one, so the site stays up meanwhile:
# the build its release verification tested, fetched from the branch
# claude/build-<commit> with this server's deploy key and checked to be of
# the same code (scripts/fetch-build.mjs, ADR 0094); only when none was
# published does it build here, which needs about 3 GB of memory and swap.
# On a staging server only (its /etc/mysenam/env says MYSENAM_SYNTHETIC_DATA=on),
# a commit with no tested build may instead use its UNTESTED preview build,
# from claude/preview-<commit> (ADR 0117); production never does.
# Then it takes a backup, switches over and checks the site answers. If it
# does not, the previous version goes straight back. The last three versions
# are kept for that.
#
# The database schema moves forward when the new version starts, and does not
# move back with a rollback — so a migration has to leave the database usable
# by the version before it, which is how they are written.
set -euo pipefail

[[ $EUID -eq 0 ]] || { echo "Run this as root." >&2; exit 1; }
. /etc/mysenam/deploy.conf
REF="${1:-$BRANCH}"
RELEASES=/srv/mysenam/releases
CURRENT=/srv/mysenam/current
RELEASE="$RELEASES/$(date +%Y%m%d-%H%M%S)"
# The build needs the development packages, so it runs without the app's
# settings (NODE_ENV=production would leave them out).
build() { runuser -u mysenam -- env -C "$RELEASE" HOME=/srv/mysenam bash -c "$*"; }
# Anything that touches the database runs with the settings exactly as the
# service reads them: with_settings <release folder> <command…>
with_settings() {
  local dir="$1"; shift
  systemd-run --quiet --wait --pipe --collect --uid=mysenam --gid=mysenam \
    -p EnvironmentFile=/etc/mysenam/env -p WorkingDirectory="$dir" --setenv=HOME=/srv/mysenam "$@"
}
# A preview build is untested, so only a staging install may use one: one whose
# settings say MYSENAM_SYNTHETIC_DATA=on, read as mysenam-reset-staging reads
# them (the last such line, no quotes, any case). Production never has it.
previews_allowed() {
  local file="$1" value
  [[ -r $file ]] || return 1
  value="$(sed -n 's/^MYSENAM_SYNTHETIC_DATA=//p' "$file" | tail -n 1 | tr -d '\r' | tr '[:upper:]' '[:lower:]' | xargs)"
  [[ $value == "on" ]]
}
if previews_allowed /etc/mysenam/env; then PREVIEWS=allowed; else PREVIEWS=refused; fi

echo "== Fetching $REF"
runuser -u mysenam -- git init -q "$RELEASE"
runuser -u mysenam -- git -C "$RELEASE" remote add origin "$REPO"
runuser -u mysenam -- git -C "$RELEASE" fetch -q --depth 1 origin "$REF"
runuser -u mysenam -- git -C "$RELEASE" checkout -q FETCH_HEAD
echo "   $(runuser -u mysenam -- git -C "$RELEASE" log -1 --format='%h %s')"

COMMIT="$(runuser -u mysenam -- git -C "$RELEASE" rev-parse HEAD)"
if ! cmp -s "$RELEASE/deploy/digitalocean/deploy.sh" "$0"; then
  echo "   Note: this version's deploy script differs from the installed one. After this deploy, install it:"
  echo "         install -m 750 $CURRENT/deploy/digitalocean/deploy.sh /usr/local/sbin/mysenam-deploy"
fi

echo "== Installing packages"
if ! build "npm ci --no-audit --no-fund --loglevel=error"; then
  echo "Installing the packages failed; nothing changed." >&2
  rm -rf "$RELEASE"
  exit 1
fi

echo "== Fetching the tested build"
if [[ $PREVIEWS == allowed ]]; then
  echo "   A staging install (MYSENAM_SYNTHETIC_DATA=on): with no tested build, its untested preview may be used."
fi
got=3
if [[ -f "$RELEASE/scripts/fetch-build.mjs" ]]; then
  set +e
  # fetch-build uses a preview only when told so here; a version from before
  # previews ignores the variable and never uses one.
  build "MYSENAM_PREVIEW_BUILDS=$PREVIEWS node scripts/fetch-build.mjs"
  got=$?
  set -e
else
  echo "   This version predates published builds."
fi
if [[ $got -eq 3 ]]; then
  echo "== Building here (needs about 3 GB of memory and swap)"
  if ! build "npm run build >/dev/null"; then
    echo "Build failed; nothing changed." >&2
    rm -rf "$RELEASE"
    exit 1
  fi
elif [[ $got -eq 4 && $PREVIEWS == allowed ]]; then
  echo "== DEPLOYING AN UNTESTED PREVIEW BUILD of ${COMMIT:0:12}: staging only."
  echo "   No release verification covers it. Never deploy this to production as tested."
elif [[ $got -ne 0 ]]; then
  echo "Not deploying ${COMMIT:0:12}; nothing changed." >&2
  rm -rf "$RELEASE"
  exit 1
fi

PREVIOUS="$(readlink -f "$CURRENT" 2>/dev/null || true)"
if [[ -n "$PREVIOUS" && -d "$PREVIOUS" ]]; then
  echo "== Backing up before the switch"
  # The new version may move the schema on as it starts; this is the copy
  # from just before. Taken by the live version, which has nothing left to
  # migrate — the new one would apply its migrations as it opened the
  # database, before the copy.
  with_settings "$PREVIOUS" /usr/bin/node scripts/backup.mjs || { echo "Backup failed; not deploying." >&2; exit 1; }
fi

echo "== Switching"
ln -sfn "$RELEASE" "$CURRENT.new" && mv -T "$CURRENT.new" "$CURRENT"
systemctl restart mysenam

healthy=0
for _ in $(seq 1 60); do
  if curl -fsS http://127.0.0.1:3000/api/health >/dev/null 2>&1; then healthy=1; break; fi
  sleep 1
done

if [[ $healthy -ne 1 ]]; then
  echo "The new version did not answer within a minute." >&2
  journalctl -u mysenam -n 30 --no-pager >&2 || true
  if [[ -n "$PREVIOUS" && -d "$PREVIOUS" ]]; then
    echo "== Putting $(basename "$PREVIOUS") back" >&2
    ln -sfn "$PREVIOUS" "$CURRENT.new" && mv -T "$CURRENT.new" "$CURRENT"
    systemctl restart mysenam
  fi
  exit 1
fi

echo "== Live: $(basename "$RELEASE")"
if [[ $got -eq 4 ]]; then
  echo "   It is an UNTESTED preview build (staging only)."
fi
# Keep the last three, for putting one back by hand:
#   ln -sfn /srv/mysenam/releases/<one> /srv/mysenam/current && systemctl restart mysenam
ls -1d "$RELEASES"/*/ | sort | head -n -3 | while read -r old; do
  [[ "$(readlink -f "$old")" == "$(readlink -f "$CURRENT")" ]] || rm -rf "$old"
done
