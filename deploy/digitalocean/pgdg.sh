# shellcheck shell=bash
# The PostgreSQL project's apt repository (apt.postgresql.org), for setup.sh and
# upgrade-postgres.sh: sourced, not run. The systems' own packages stop short of
# 19 (Debian 12: 15, Debian 13: 17, Ubuntu 24.04: 16); MySenam runs on 19 (ADR 0088).
#
# use_pgdg: add the repository with its signing key; take only the version's own
# packages from it, never its "postgresql" metapackages (they follow the newest
# major version and would install the next one, empty, beside this one); and let
# unattended-upgrades bring its fixes as it brings the system's.
# shellcheck disable=SC2034 # read by the scripts that source this
PG_MAJOR=19

use_pgdg() {
  . /etc/os-release
  local key=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc
  install -d /usr/share/postgresql-common/pgdg
  [[ -f "$key" ]] || curl -fsSL -o "$key" https://www.postgresql.org/media/keys/ACCC4CF8.asc
  # The repository's signing key, as the PostgreSQL project publishes its fingerprint: anything else is not trusted.
  local fpr
  fpr="$(gpg --show-keys --with-colons "$key" 2>/dev/null | awk -F: '/^fpr/ {print $10; exit}')"
  if [[ "$fpr" != "B97B0AFCAA1A47F044F244A07FCC7D46ACCC4CF8" ]]; then
    rm -f "$key"
    echo "The PostgreSQL repository key has an unexpected fingerprint (${fpr:-none}); not using it." >&2
    return 1
  fi
  echo "deb [signed-by=$key] https://apt.postgresql.org/pub/repos/apt ${VERSION_CODENAME}-pgdg main" > /etc/apt/sources.list.d/pgdg.list
  cat > /etc/apt/preferences.d/mysenam-postgresql <<EOF
Package: postgresql postgresql-contrib postgresql-client postgresql-all
Pin: origin apt.postgresql.org
Pin-Priority: -1
EOF
  cat > /etc/apt/apt.conf.d/52mysenam-postgresql-upgrades <<EOF
Unattended-Upgrade::Origins-Pattern { "origin=apt.postgresql.org,archive=${VERSION_CODENAME}-pgdg"; };
EOF
  apt-get update -q
}
