# ADR 0088: PostgreSQL 19 in production, from the PostgreSQL project's repository

- **Status:** current. The owner decided on 2026-11-21 to move to PostgreSQL 19, released on 2026-11-19 (19.0, supported
  until 2031-11-19). Amends [ADR 0001](0001-postgres-in-production-pglite-in-development.md), which said 16 or later.
- **Context:** production ran PostgreSQL 16, Ubuntu 24.04's own package, and releases were verified on 16. Ubuntu 24.04
  ships nothing newer, so 19 comes from the PostgreSQL project's apt repository (`apt.postgresql.org`). An installed
  server's data does not move by itself between major versions: it is copied into a new cluster, with the site down
  while it is. An older `pg_dump` refuses a newer server, and an older `pg_restore` cannot read a newer one's dumps.

## Decision

- **Releases are verified on 19.** The release runner's Postgres suite runs on `postgres:19-alpine` (or a 19 server it
  is given) and refuses any other major version; the backup tests run pg_dump and pg_restore of 19 or later, from
  `/usr/lib/postgresql/19/bin` where the ones on `PATH` are older, and the run is BLOCKED with none
  ([testing](../../development/testing.md#the-release-profile)). The manual CI workflow and staging use 19 too, and the app
  image carries the 19 client tools.
- **New servers get 19.** `deploy/digitalocean/setup.sh` adds the repository, its signing key checked against the
  project's published fingerprint, and installs `postgresql-19`. Only the version's own packages are taken from it, never
  its `postgresql` metapackages, which follow the newest major version; its fixes arrive through unattended-upgrades as
  Ubuntu's do. Setup run again on a server with an older version keeps it.
- **An existing server moves on purpose,** by `deploy/digitalocean/upgrade-postgres.sh`, run by its owner after deploying a
  release verified on 19: a backup first, then `pg_upgradecluster` (a dump and reload: the safest method for a database
  this size, and the one that lets the new cluster have data checksums, on by default from 18), the kit's settings, and a
  check that the site answers, putting 16 back itself if it does not. The 16 cluster is kept, stopped, until the owner
  removes it ([upgrading PostgreSQL](../../../deploy/digitalocean/README.md#upgrading-postgresql)). Never a side effect of
  a deploy or of setup.

## Consequences

- One major version is supported and verified at a time. The app's SQL is not known to need 19; it is simply the only
  version a release is checked on.
- Development and tests still run PGlite, which is its own Postgres version (18.6 at `@electric-sql/pglite` 0.5); the
  Postgres suite is what checks 19.
- Going back after the move is starting 16 again, with its data as it was at the move: what was written on 19 since is
  not carried back (a 19 dump does not restore into 16).
- 19.0 is the first release of 19; its minor releases come through unattended-upgrades once a server is on it.
