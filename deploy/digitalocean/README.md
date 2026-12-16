# MySenam on one DigitalOcean Droplet

Everything on one machine: Postgres, the app, and Caddy in front of it for
HTTPS. Caddy also issues storefront domains' certificates as they are first
visited. One script sets the machine up; another deploys each new version.

```
visitors ──https──▶ Caddy :443 ──▶ app 127.0.0.1:3000 ──▶ Postgres (localhost only)
                     (certificates)    (systemd: mysenam)      (nightly pg_dump → off-site)
                                              │
                                              └──▶ clamd 127.0.0.1:3310 (supporting documents; started by the app
                                                   while documents wait, on a 2 GB Droplet; freshclam updates it)
```

## What it costs

| | USD / month |
| --- | --- |
| Droplet: Basic, Regular, **2 GB / 1 vCPU / 50 GB**, Singapore | 12 |
| Droplet backups (weekly snapshots of the whole machine), optional | 2.40 |
| Off-site copies on Backblaze B2 (preferred; Amazon S3 supported): the first 10 GB free, then about USD 7 a TB | 0 at first |

The app uses about 250–340 MB and Postgres is set up to use about 300 MB, so
2 GB leaves the operating system room to cache the database. Move to 4 GB
(USD 24) when the database outgrows a few gigabytes, or when pages that list
a lot start to feel slow. DigitalOcean resizes a Droplet in place, with a reboot.

**The malware scanner fits the 2 GB Droplet by running only when needed.**
ClamAV, which checks the documents customers send with applications, holds
its signatures in memory while it runs: about 1 GiB measured (ClamAV
recommends 3 to 4 GiB of RAM for a machine that keeps it running), and a few
hundred megabytes of disk. On this Droplet the setup chooses
`--scanner=on-demand`: the app starts clamd itself when a document waits and
enough memory is free, and stops it a few minutes after the last one is
scanned, and freshclam updates the signatures on a timer, never while clamd
runs. A document sent while clamd is stopped is released about a minute
later instead of at once. On 4 GB or more, `--scanner=always-on` keeps clamd
running (the default there). `--scanner=none` leaves it out: the app then
takes supporting documents into quarantine and nobody can open them, or
approve an application that needs one, until a scanner is set up; there is no
setting to release them unscanned ([deployment](../../docs/operations/deployment.md#choosing-how-clamd-runs)).

## Setting it up

You need a domain you can add DNS records to, and the repository on GitHub.

**1. Create the Droplet.** Debian 12 or 13, or Ubuntu 24.04 (LTS); use the same
system and version for staging as for production. Basic, Regular, 2 GB, region
Singapore (SGP1). Authentication: **SSH key**. Tick *Monitoring*. Optionally
tick *Backups*.

**2. Point the domain at it.** An `A` record for the site's address (say
`book.example.my`) with the Droplet's IPv4 address. If the domain is on
Cloudflare, leave the cloud **grey** (DNS only) for now; see *Cloudflare*
below.

**3. Run the setup.** From your copy of the repository:

```bash
scp -r deploy/digitalocean root@<droplet-ip>:mysenam-kit
ssh root@<droplet-ip> bash mysenam-kit/setup.sh \
    --domain book.example.my --email you@example.my \
    --repo git@github.com:<owner>/<repo>.git --branch <your branch>
```

`--branch` is the branch the server deploys from (`main` if you leave it out); use the
repository's own, for example the branch that release verification ran on.

Add `--marketplace` for the shared marketplace, MySenam's own site and its staging
server (`MYSENAM_MARKETPLACE=on`, [ADR 0005](../../docs/architecture/decisions/0005-shared-marketplace-and-own-installs.md)):
venues apply to join, the menu has *Classes*, *List your venue* and *For venues*, and
managers must use two-factor sign-in. Without it the install is one business's own
site, and *Classes* is in the menu only while that business has classes coming up. Run
on a server set up before, it adds the line to `/etc/mysenam/env` if it is not there and
changes nothing else; restart the app afterwards.

**From a Windows PC.** The repository's `.gitattributes` keeps every file with Linux line
endings, so a clone made after it was added copies a kit that runs. If `setup.sh` stops
at once with `set: pipefail: invalid option name` (a clone made before, or with
`core.autocrlf` forced), the kit was copied with Windows line endings: on the Droplet
run `sed -i 's/\r$//' ~/mysenam-kit/*` and run the setup again. Nothing was changed by
the failed run.

It installs PostgreSQL 19 (from the PostgreSQL project's apt repository; the system's own stops at 15, 16 or 17), Node 22 and Caddy, and turns on the firewall (SSH, HTTP
and HTTPS only) and automatic security updates. It adds 2 GB of swap as a
safety net, so a build never runs the machine out of memory; it is not
capacity, and nothing is sized to run in it. It installs ClamAV in the mode
chosen for the machine's memory (add `--scanner=on-demand`, `always-on` or
`none` to choose yourself) and, on demand, fetches the first signatures. Then
it creates the database with a generated password and writes the app's
settings to `/etc/mysenam/env`, with a generated `MYSENAM_SECRET`. It finishes
by printing a deploy key.

On Debian 12 and 13 its package steps were checked by hand in containers on 7 December
2026: PostgreSQL 19 installed and started with the kit's settings, and Node 22, Caddy, ClamAV
and the firewall installed. The services, the firewall turned on and the certificate were not,
and no test has run the whole setup on a real Droplet.

**4. Let the server read the repository.** On GitHub: *Settings → Deploy keys →
Add deploy key*. Paste the key it printed, and leave *Allow write access*
unticked.

**5. Fill in the settings.** `/etc/mysenam/env` is written with every setting the
launch needs, each section saying what it is for; a line starting with `#` is off.
At least fill in `ADMIN_EMAIL` and `ADMIN_PASSWORD`. Then, as each is ready:

- **email**: the `SES_*` lines and `MAIL_FROM` ([SES checklist](../../docs/operations/email-ses-checklist.md));
  leave `MAIL_DELIVERY_VERIFIED` off until a person has confirmed a test message in a
  real inbox and the SES account has production access;
- **off-site backups**: the bucket, its upload-only key and the data location (below),
  and the two key files made on your own computer
  ([the key pairs](../../docs/operations/backups.md#the-key-pairs)) copied into
  `/etc/mysenam/keys`, which setup created:

  ```bash
  scp backup-encrypt-public.pem backup-sign-private.pem root@<droplet-ip>:/etc/mysenam/keys/
  ssh root@<droplet-ip> "chown root:mysenam /etc/mysenam/keys/* && chmod 640 /etc/mysenam/keys/*"
  ```

  The private decryption key (`backup-encrypt-private.pem`) and the read keys never
  come to the server.

While you are there, write down `MYSENAM_SECRET` somewhere safe, outside the server:
venues' saved payment keys cannot be opened without it.

**6. Deploy.**

```bash
ssh root@<droplet-ip> mysenam-deploy
```

A production install starts with no venue: the four made-up starter venues of development
and demos are not created here (`MYSENAM_STARTER_VENUES`). **An install first started with an
earlier version has them** (Arena MySenam, SmashPoint, Bangsar Racquet Club and the lakeside
kayak hire): suspend each under *Venues & staff* with the reason "demo data". Do not delete
them: an install with no venue at all would make them again on an older version.

Open `https://book.example.my`. The first visit can take a few seconds while
Caddy gets the certificate. Sign in at `/admin`.

## Day to day

| To… | Run, as root |
| --- | --- |
| Put the latest version live | `mysenam-deploy` (or `mysenam-deploy <tag or commit>`) |
| Wipe a staging server back to a fresh start (refused on any other) | `mysenam-reset-staging` ([a staging server](#a-staging-server)) |
| See what the app is saying | `journalctl -u mysenam -f` |
| Change a setting | edit `/etc/mysenam/env`, then `systemctl restart mysenam` |
| Take a backup now | `mysenam-run npm run backup` |
| Look inside the database | `sudo -u postgres psql mysenam` |
| See Caddy's side | `journalctl -u caddy -f` |
| Check the malware scanner and its signature updates | On demand: `journalctl -u mysenam \| grep 'malware scanner'` (starts and stops), `journalctl -u mysenam-freshclam`, `systemctl list-timers mysenam-freshclam`. Always on: `systemctl status clamav-daemon`, `journalctl -u clamav-freshclam`. The owner's *Supporting documents* panel shows the same |
| Update the signatures now (on demand) | `systemctl start mysenam-freshclam` (it waits for clamd to stop first) |

**Deploying** puts the new version beside the live one, so the site stays up
meanwhile. It installs the packages, then fetches the build the release
verification tested from the branch `claude/build-<commit>` with the server's
deploy key, and uses it only if it is of the same code as the commit being
deployed, undamaged and made with the same Node
([ADR 0094](../../docs/architecture/decisions/0094-deploy-the-build-the-release-verification-tested.md));
a published build that fails a check stops the deploy with nothing changed. With
none published it builds on the server instead, which needs about 3 GB of
memory and swap: more than a 2 GB Droplet has without extra swap. Then it takes
a backup with the live version, switches, and checks the site answers within a
minute. If it does not, the previous version goes straight back and the deploy
fails with the app's last log lines. The last three versions are kept in
`/srv/mysenam/releases`.

Each published build is a branch of about 21 MB: delete old `claude/build-…`
branches on GitHub (*Branches*, the bin) from time to time; a rollback uses the
versions kept on the server, not the branches.

On a staging server only (its `/etc/mysenam/env` says
`MYSENAM_SYNTHETIC_DATA=on`), a commit with no tested build may instead use its
untested preview from `claude/preview-<commit>`, published with `npm run preview`;
the deploy then says plainly that it is deploying an UNTESTED preview build.
Production ignores previews ([a staging server](#a-staging-server),
[ADR 0117](../../docs/architecture/decisions/0117-preview-builds-for-staging.md)).

**The deploy script itself** is the copy setup installed as
`/usr/local/sbin/mysenam-deploy`. When the version being deployed has a
different one, the deploy says so; install it after the deploy with
`install -m 750 /srv/mysenam/current/deploy/digitalocean/deploy.sh /usr/local/sbin/mysenam-deploy`.

**Backups** are taken by the app every night at 03:00 local time with
`pg_dump`, checked by reading them back, and kept in `/var/lib/mysenam/backups`
(the last 14). Copies on the same disk do not survive losing the disk, so set
up off-site copies, through the one S3-compatible setting: **Backblaze B2** is
the preferred provider and Amazon S3 is supported as well
([ADR 0015](../../docs/architecture/decisions/0015-backblaze-b2-preferred-signed-backup-sets.md)).
Create a private bucket with Object Lock and an application key that can only
upload to it, keeping the read key and the decryption key off the server.
Fill in the `OFFSITE_S3_*` lines in `/etc/mysenam/env`, with
`OFFSITE_DATA_LOCATION`; a B2 bucket is abroad (it has no region in Asia), so
nothing is copied until the transfer is approved (`OFFSITE_TRANSFER_APPROVED`)
and copies are encrypted ([backups](../../docs/operations/backups.md#off-site-copies),
[privacy](../../docs/architecture/privacy.md#backups-held-abroad)). Restart, and
press *Back up now* under *Venues & staff → Backups* to see the first copy
arrive. The bucket's Object Lock (14 days) and lifecycle rule (hide after 14 days,
delete a day later) are in [keys and Object Lock](../../docs/operations/backups.md#keys-and-object-lock).

**Restoring**:

```bash
systemctl stop mysenam
mysenam-run npm run restore -- /var/lib/mysenam/backups/mysenam-2026-09-26-030000.dump --force
systemctl start mysenam
```

It keeps a snapshot of what it replaced, beside the others.

## A staging server

A second Droplet, set up the same way, to try each release before production
([staging](../../docs/operations/deployment.md#staging-before-a-release)). It
holds invented data only.

1. Create it as in step 1 above, on the same system and version as production
   (2 GB is enough), and point a name such as
   `staging.example.my` at it (step 2).
2. Run `setup.sh` with `--domain staging.example.my` and the same `--repo`,
   `--branch` and, for the marketplace, `--marketplace` (step 3), and add the deploy key it prints on GitHub (step 4);
   production's key cannot be used twice.
3. In `/etc/mysenam/env` set a new `ADMIN_EMAIL` and `ADMIN_PASSWORD` (not
   production's), `MYSENAM_SYNTHETIC_DATA=on` and `MYSENAM_SEND=log`, and the same
   `SITE_NAME` and `MYSENAM_COUNTRY` as production if it sets them. Leave the
   off-site backup lines off. Never copy production's `MYSENAM_SECRET`, keys or
   database here.
4. Deploy with `mysenam-deploy <commit>`, sign in at `/admin`, and press
   *Load demo data*, then *Make test accounts* for people to sign in as
   ([test accounts](../../docs/operations/deployment.md#test-accounts-on-staging)).

Every page then says it is a test site, and search engines are kept out. To
start again from nothing:

```bash
mysenam-reset-staging       # asks for the site's address, then wipes the database
```

It refuses on an install without `MYSENAM_SYNTHETIC_DATA=on`. A server set up
before it existed installs it with
`install -m 750 /srv/mysenam/current/deploy/digitalocean/reset-staging.sh /usr/local/sbin/mysenam-reset-staging`.

**A preview, within minutes.** For a pushed commit not yet through the release
check, run `npm run preview` at it on the development machine, then on staging
`mysenam-deploy <commit>`. With no tested build for the commit, staging unpacks
the preview after the same checks as a tested build (checksum, the same code,
the same major Node, only files under `.next/`) and says it is deploying an
UNTESTED preview build, staging only; production, without the setting, ignores
it and builds the commit itself. At most the newest three `claude/preview-…`
branches are kept: `npm run preview` deletes older ones, or says to delete them
on GitHub when it may not. A staging server whose `mysenam-deploy` was installed
before previews never uses one, and builds instead (which a 2 GB Droplet does
only with extra swap); install the new script once, after any deploy of a
version that has it (the deploy prints this line when they differ):
`install -m 750 /srv/mysenam/current/deploy/digitalocean/deploy.sh /usr/local/sbin/mysenam-deploy`.
A preview of a draft may leave migrations in the database that later code
does not have, or has under another number: then reset staging after the
deploy ([migrations from a draft](../../docs/operations/deployment.md#staging-before-a-release)).

## Storefront domains

A storefront's domain needs only an `A` record pointing at the Droplet, made
by whoever owns the domain. Add the storefront under *Venues & staff →
Storefront domains* first. The first visit to the domain then gets its
certificate: Caddy asks the app, and is told yes only for a registered
storefront. `www.` works too, with its own `A` record.

## Cloudflare

Nothing here needs Cloudflare, and it works with Cloudflare as plain DNS (the
grey cloud). Turning the orange cloud on (proxied) puts Cloudflare's network in
front: the Droplet's address is hidden, static files are cached nearer the
visitor, and attacks are absorbed before they reach the machine. If you turn it
on:

1. Set *SSL/TLS → Overview* to **Full (strict)**. Caddy's certificate is a real
   one, so strict works, and anything weaker would let Cloudflare talk to the
   server unencrypted or unverified.
2. In `/etc/caddy/Caddyfile`, uncomment the `servers { trusted_proxies … }`
   block and run `systemctl reload caddy`. Every visitor then arrives from a
   Cloudflare address, and without this block they would all share one rate
   limit for login attempts.
3. After the first certificate renewal (about 60 days), check
   `journalctl -u caddy` for ACME errors. Caddy renews over plain HTTP, which
   Cloudflare passes through.

Storefront domains on other people's Cloudflare accounts can be proxied or not.
If they are proxied, they also need *Full (strict)*.

Cloudflare Workers are not used: the app needs a long-running Node.js process
and a database connection, which is what the Droplet is for.

## Moving an install here

**From another Postgres install** (another Droplet, say): take a backup there, copy the `.dump` here, and restore it as
above. Put the old install's `MYSENAM_SECRET` into `/etc/mysenam/env` in place
of the generated one, so saved payment keys still open.

**From the SQLite version** (an install with a `mysenam.db` file): stop it and
copy the file into `/var/lib/mysenam/` on the Droplet, with its `-wal` file
if there is one beside it. In `/etc/mysenam/env`,
replace the generated `MYSENAM_SECRET` with the old install's key. That is its
own `MYSENAM_SECRET` if it had one, or otherwise the
contents of the `secret.key` file beside its database. Then:

```bash
chown mysenam: /var/lib/mysenam/mysenam.db
mysenam-run npm run import-sqlite -- /var/lib/mysenam/mysenam.db
systemctl restart mysenam
```

The import checks that this install's key opens the old install's saved payment
keys before it copies anything. Then it copies every table in one transaction
and counts them on both sides. Once the new site is checked, the old file can
go; nothing reads it again.

## Upgrading PostgreSQL

A server set up before 21 November 2026 runs an older PostgreSQL: the
system's own: 15 on Debian 12, 16 on Ubuntu 24.04, 17 on Debian 13 (`pg_lsclusters` shows which); releases are
verified on 19 ([ADR 0088](../../docs/architecture/decisions/0088-postgresql-19-in-production.md)).
Moving it is done once, on purpose, and takes the site down for as long as the
database takes to copy (seconds for a pilot's database; about a minute per
gigabyte). Deploy a release verified on 19 first, then, as root, preferably in
`tmux`:

```bash
bash /srv/mysenam/current/deploy/digitalocean/upgrade-postgres.sh
```

It finds the version holding the database (the cluster `main` on port 5432;
below, *16* stands for it), checks that it is running, that the PostgreSQL
apt repository serves this system's release and that the disk has room for a
second copy, takes a
backup, installs PostgreSQL 19 from the PostgreSQL apt repository, stops the
app, copies the database into a new 19 cluster on the same port
(`pg_upgradecluster`, a dump and reload), gives it the kit's settings, starts
the app and checks the site answers. If the copy fails or the site does not
answer, it puts 16 back and starts the app on it, as it was. Run again on a
server already on 19, it does nothing.

Afterwards `pg_lsclusters` shows 19 online on port 5432 and 16 down on 5433.
Take a backup (`mysenam-run npm run backup`) and press *Back up now* to see an
off-site copy made from 19. Backups taken on 16 still restore into 19.

**Going back**, if something is wrong later: this starts 16 with the data as it
was at the move; anything written on 19 since is not carried back (a 19 backup
does not restore into 16).

```bash
systemctl stop mysenam
pg_ctlcluster 19 main stop
pg_conftool 19 main set port 5433 && echo manual > /etc/postgresql/19/main/start.conf
pg_conftool 16 main set port 5432 && echo auto > /etc/postgresql/16/main/start.conf
systemctl daemon-reload && systemctl start postgresql@16-main && systemctl start mysenam
```

**Removing 16**, once you are content (a week of nightly backups on 19 is a
fair wait): `pg_dropcluster 16 main`, then
`apt-get purge postgresql-16 postgresql-client-16 postgresql postgresql-contrib`.

## What is where

| Path | What |
| --- | --- |
| `/etc/mysenam/env` | The app's settings and secrets (readable by root and the app only) |
| `/etc/mysenam/deploy.conf` | The repository and branch `mysenam-deploy` uses |
| `/srv/mysenam/current` | The live version; `releases/` holds the last three |
| `/var/lib/mysenam/backups` | Nightly and pre-deploy backups |
| `/etc/caddy/Caddyfile` | Caddy's configuration |
| `/etc/postgresql/19/main/conf.d/mysenam.conf` | Postgres sized for this machine (`16` on a server not yet upgraded) |
| `/etc/apt/sources.list.d/pgdg.list`, `/etc/apt/preferences.d/mysenam-postgresql`, `/etc/apt/apt.conf.d/52mysenam-postgresql-upgrades` | The PostgreSQL repository, held to 19, its fixes taken by unattended-upgrades |
| `/etc/mysenam/clamd-ondemand.conf` | On demand: clamd as the app starts it, on 127.0.0.1:3310; signatures in `/var/lib/clamav` |
| `/var/lib/mysenam/scanner/` | On demand: the app's clamd lock and freshclam's, so the two never run together |
| `/usr/local/sbin/mysenam-freshclam`, `/etc/systemd/system/mysenam-freshclam.{service,timer}` | On demand: signature updates twice a day, waiting for clamd to stop |
| `/etc/clamav/clamd.conf`, `/etc/systemd/system/clamav-daemon.socket.d/mysenam.conf` | Always on: the malware scanner, listening on 127.0.0.1:3310; signatures in `/var/lib/clamav` |
| `/var/lib/mysenam/backups/erasure-ledger.jsonl` | Erasures, applied again after a restore |
| `/etc/systemd/system/mysenam.service` | How the app is run |
