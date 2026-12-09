#!/usr/bin/env bash
#
# Turn a fresh Debian 12 or 13, or Ubuntu 24.04, Droplet into a MySenam server: Postgres, Node 22,
# Caddy in front, a firewall, security updates on their own, and a systemd
# service for the app. Copy this folder to the Droplet and run it once, as
# root:
#
#   scp -r deploy/digitalocean root@<droplet>:mysenam-kit
#   ssh root@<droplet> bash mysenam-kit/setup.sh --domain book.example.my \
#       --email you@example.my --repo git@github.com:<owner>/<repo>.git --branch <your branch>
#       [--marketplace]     (the shared marketplace: MySenam's own site and its staging)
#
# Safe to run again: it never replaces a password, key or setting it already
# made. What it writes:
#
#   /etc/mysenam/env         the app's settings and secrets (root:mysenam 0640)
#   /etc/mysenam/deploy.conf where deploy.sh fetches the code from
#   /etc/mysenam/keys        the backup key files you copy in (root:mysenam 0750)
#   /srv/mysenam             releases/, current -> the live one
#   /var/lib/mysenam         the data folder: backups
#
# Then: add the deploy key it prints to GitHub, fill in ADMIN_EMAIL and
# ADMIN_PASSWORD in /etc/mysenam/env, and run deploy.sh.
set -euo pipefail

DOMAIN="" EMAIL="" REPO="" BRANCH="main" SCANNER="" MARKETPLACE=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --domain) DOMAIN="$2"; shift 2 ;;
    --email) EMAIL="$2"; shift 2 ;;
    --repo) REPO="$2"; shift 2 ;;
    --branch) BRANCH="$2"; shift 2 ;;
    # The malware scanner for supporting documents (ClamAV's clamd):
    #   on-demand  the app starts clamd only while documents wait, and stops it
    #              when idle (the default below 3.5 GB of memory: the 2 GB Droplet)
    #   always-on  clamd runs all the time as a service (the default from 3.5 GB)
    #   none       no scanner: documents wait in quarantine, unopened, until one is set up
    --scanner=*) SCANNER="${1#--scanner=}"; shift ;;
    --scanner) SCANNER="$2"; shift 2 ;;
    --no-scanner) SCANNER="none"; shift ;;
    # The shared marketplace (MYSENAM_MARKETPLACE=on: many venues, venues apply to join, two-factor for managers;
    # ADR 0005). Without it the install is one business's own site. MySenam's own servers, staging included, use it.
    --marketplace) MARKETPLACE="on"; shift ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
  esac
done
if [[ -z "$DOMAIN" || -z "$EMAIL" || -z "$REPO" ]]; then
  echo "Usage: bash setup.sh --domain book.example.my --email you@example.my --repo git@github.com:owner/repo.git [--branch main] [--scanner=on-demand|always-on|none] [--marketplace]" >&2
  exit 1
fi
MEM_MB=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
if [[ -z "$SCANNER" ]]; then
  if (( MEM_MB < 3500 )); then SCANNER="on-demand"; else SCANNER="always-on"; fi
fi
case "$SCANNER" in
  on-demand|always-on|none) ;;
  *) echo "--scanner is on-demand, always-on or none (not $SCANNER)." >&2; exit 1 ;;
esac
[[ $EUID -eq 0 ]] || { echo "Run this as root." >&2; exit 1; }
. /etc/os-release
# The systems it is written for, each with packages from PostgreSQL, NodeSource and Caddy (README, "Setting it up").
case "$ID $VERSION_ID" in
  "debian 12" | "debian 13" | "ubuntu 24.04") ;;
  *) echo "Warning: written for Debian 12 or 13, or Ubuntu 24.04; this is $PRETTY_NAME." >&2 ;;
esac

step() { printf '\n== %s\n' "$*"; }
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
for f in Caddyfile mysenam.service postgresql.conf pgdg.sh upgrade-postgres.sh deploy.sh run.sh freshclam.sh mysenam-freshclam.service mysenam-freshclam.timer; do
  [[ -f "$here/$f" ]] || { echo "$f is missing: run this from the whole deploy/digitalocean folder." >&2; exit 1; }
done

export DEBIAN_FRONTEND=noninteractive

step "Swap"
# A 2 GB Droplet has no swap. `next build` briefly wants more than the app
# does, and a little swap turns a would-be out-of-memory kill into a slow
# minute instead. It is a safety net, not capacity: nothing is sized to run
# in it, and the on-demand scanner is started only while enough memory is
# free without it.
if ! swapon --show | grep -q .; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  sysctl -q vm.swappiness=10
  echo 'vm.swappiness=10' > /etc/sysctl.d/99-mysenam-swap.conf
fi

step "Packages"
apt-get update -q
apt-get upgrade -yq
apt-get install -yq ca-certificates curl gnupg git ufw unattended-upgrades \
  build-essential python3 debian-keyring debian-archive-keyring apt-transport-https

step "PostgreSQL"
# shellcheck source=pgdg.sh
. "$here/pgdg.sh"
# A server already running an older PostgreSQL keeps it: moving its data is upgrade-postgres.sh's, run on purpose
# (README, "Upgrading PostgreSQL"), never a side effect of running setup again.
OLDER="$(ls -d /etc/postgresql/*/main 2>/dev/null | sed 's|/etc/postgresql/\([^/]*\)/main|\1|' | awk -v v="$PG_MAJOR" '$1 < v' | sort -V | tail -1 || true)"
if [[ -n "$OLDER" ]] && ! ls -d "/etc/postgresql/$PG_MAJOR/main" >/dev/null 2>&1; then
  echo "This server runs PostgreSQL $OLDER: kept. To move it to $PG_MAJOR: bash $here/upgrade-postgres.sh"
else
  use_pgdg
  apt-get install -yq "postgresql-$PG_MAJOR" "postgresql-client-$PG_MAJOR"
fi

step "Node.js 22"
if ! node --version 2>/dev/null | grep -q '^v22\.'; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -yq nodejs
fi
node --version

step "Caddy"
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -q
  apt-get install -yq caddy
fi

step "Malware scanner for supporting documents (ClamAV): $SCANNER"
# clamd scans the documents customers send with applications before anybody
# can open them (docs/operations/deployment.md#the-malware-scanner). It loads
# the official signatures into memory: about 1 GiB measured, and ClamAV
# recommends 3 to 4 GiB of RAM for a machine that keeps it running. Reloading
# new signatures is done in place (ConcurrentDatabaseReload no), which pauses
# scans instead of holding two copies in memory; documents wait in quarantine
# meanwhile.
#
# always-on: the system's own clamav-daemon, all the time, and clamav-freshclam keeping
#   the signatures fresh on its own. For 4 GB and more.
# on-demand: the app starts clamd itself while documents wait (and enough
#   memory is free), and stops it when idle; freshclam runs from a timer, never
#   beside it (mysenam-freshclam). The packaged services stay off. For 2 GB.
if [[ "$SCANNER" != "none" ]]; then
  apt-get install -yq clamav-daemon clamav-freshclam
fi
if [[ "$SCANNER" == "always-on" ]]; then
  if (( MEM_MB < 3500 )); then
    echo "Warning: this machine has ${MEM_MB} MB of memory. clamd holds about 1 GiB all the time and ClamAV recommends 3-4 GiB in all;" >&2
    echo "         resize the Droplet to 4 GB, or run setup with --scanner=on-demand." >&2
  fi
  set_clamd() { if grep -q "^$1 " /etc/clamav/clamd.conf; then sed -i "s|^$1 .*|$1 $2|" /etc/clamav/clamd.conf; else echo "$1 $2" >> /etc/clamav/clamd.conf; fi; }
  set_clamd ConcurrentDatabaseReload no
  set_clamd StreamMaxLength 12M
  set_clamd MaxThreads 2
  # Listen on this machine's loopback only, beside the local socket.
  install -d /etc/systemd/system/clamav-daemon.socket.d
  cat > /etc/systemd/system/clamav-daemon.socket.d/mysenam.conf <<'EOF'
[Socket]
ListenStream=127.0.0.1:3310
EOF
  # Switching from on-demand: its timer goes.
  systemctl disable --now mysenam-freshclam.timer >/dev/null 2>&1 || true
  systemctl daemon-reload
  systemctl enable --now clamav-freshclam >/dev/null
  # clamd starts once freshclam has the first signatures (a few minutes on a new machine).
  systemctl enable clamav-daemon.socket clamav-daemon >/dev/null
  systemctl restart clamav-daemon.socket || true
elif [[ "$SCANNER" == "on-demand" ]]; then
  # Neither packaged service runs: the app starts clamd, and freshclam runs from the timer set up below.
  systemctl disable --now clamav-daemon.socket clamav-daemon clamav-freshclam >/dev/null 2>&1 || true
  rm -f /etc/systemd/system/clamav-daemon.socket.d/mysenam.conf
  systemctl daemon-reload
fi

step "Security updates, applied on their own"
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
EOF

step "Firewall: SSH, HTTP and HTTPS only"
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw allow 443/udp >/dev/null
ufw --force enable >/dev/null
ufw status | head -n 12

step "The mysenam user and its folders"
id mysenam >/dev/null 2>&1 || useradd --system --home-dir /srv/mysenam --create-home --shell /bin/bash mysenam
install -d -o mysenam -g mysenam -m 750 /srv/mysenam /srv/mysenam/releases /var/lib/mysenam /var/lib/mysenam/backups
install -d -o root -g mysenam -m 750 /etc/mysenam
# Where the backup key files go (OFFSITE_ENCRYPTION_PUBLIC_KEY_FILE, OFFSITE_SIGNING_KEY_FILE).
install -d -o root -g mysenam -m 750 /etc/mysenam/keys

if [[ "$SCANNER" == "on-demand" ]]; then
  step "The on-demand scanner: clamd as the app starts it, and freshclam on a timer"
  # The app (user mysenam) runs clamd itself: it must read the signatures.
  usermod -a -G clamav mysenam
  chmod 755 /var/lib/clamav
  # The app's lock and freshclam's, side by side, so the two never run together.
  install -d -o mysenam -g mysenam -m 750 /var/lib/mysenam/scanner
  cat > /etc/mysenam/clamd-ondemand.conf <<'EOF'
# clamd as the app starts it on demand (MYSENAM_CLAMD_ONDEMAND), in the
# foreground, as the app's own user. Written by setup.sh.
# Loopback only: clamd has no authentication.
TCPSocket 3310
TCPAddr 127.0.0.1
DatabaseDirectory /var/lib/clamav
# Reload in place, never two copies in memory.
ConcurrentDatabaseReload no
StreamMaxLength 12M
MaxThreads 2
EOF
  chown root:mysenam /etc/mysenam/clamd-ondemand.conf
  chmod 640 /etc/mysenam/clamd-ondemand.conf
  install -m 750 "$here/freshclam.sh" /usr/local/sbin/mysenam-freshclam
  cp "$here/mysenam-freshclam.service" "$here/mysenam-freshclam.timer" /etc/systemd/system/
  systemctl daemon-reload
  systemctl enable --now mysenam-freshclam.timer >/dev/null
  # The first signatures now (about 113 MB), before any document is scanned.
  /usr/local/sbin/mysenam-freshclam /var/lib/mysenam/scanner \
    || echo "Warning: freshclam could not fetch the signatures yet; it tries again on its timer (systemctl start mysenam-freshclam to try now)." >&2
fi

step "Deploy key"
if [[ ! -f /srv/mysenam/.ssh/id_ed25519 ]]; then
  install -d -o mysenam -g mysenam -m 700 /srv/mysenam/.ssh
  runuser -u mysenam -- ssh-keygen -q -t ed25519 -N '' -C "mysenam@$(hostname)" -f /srv/mysenam/.ssh/id_ed25519
  runuser -u mysenam -- bash -c 'ssh-keyscan -t ed25519 github.com >> ~/.ssh/known_hosts 2>/dev/null'
fi

step "Postgres"
PGCONF_DIR="$(ls -d /etc/postgresql/*/main | sort -V | tail -1)/conf.d"
mkdir -p "$PGCONF_DIR"
cp "$here/postgresql.conf" "$PGCONF_DIR/mysenam.conf"
systemctl restart postgresql
if [[ ! -f /etc/mysenam/env ]]; then
  DB_PASSWORD="$(openssl rand -hex 24)"
  if runuser -u postgres -- psql -tAc "SELECT 1 FROM pg_roles WHERE rolname = 'mysenam'" | grep -q 1; then
    runuser -u postgres -- psql -qc "ALTER ROLE mysenam WITH LOGIN PASSWORD '$DB_PASSWORD'"
  else
    runuser -u postgres -- psql -qc "CREATE ROLE mysenam WITH LOGIN PASSWORD '$DB_PASSWORD'"
  fi
  runuser -u postgres -- psql -tAc "SELECT 1 FROM pg_database WHERE datname = 'mysenam'" | grep -q 1 \
    || runuser -u postgres -- createdb -O mysenam mysenam

  step "Settings: /etc/mysenam/env"
  umask 027
  cat > /etc/mysenam/env <<EOF
# MySenam's settings. Change one, then: systemctl restart mysenam
# A line starting with # is off. Fill in a value and remove the # to switch it on;
# leave a setting off rather than empty (an empty key reads as half-configured).
NODE_ENV=production
MYSENAM_URL=https://$DOMAIN
DATABASE_URL=postgres://mysenam:$DB_PASSWORD@127.0.0.1:5432/mysenam
MYSENAM_DATA_DIR=/var/lib/mysenam
# Unlocks the payment keys and other secrets saved in the database. Keep a
# copy somewhere safe, off this server: a backup restored without it cannot
# open them.
MYSENAM_SECRET=$(openssl rand -hex 32)

# ---------------------------------------------------------------- who runs it
# The first operator account. Set both before the first start.
ADMIN_EMAIL=
ADMIN_PASSWORD=
# What the site calls itself, the country it serves, and marketplace mode
# (several venues on one site; off for one venue's own site).
# SITE_NAME=MySenam
# MYSENAM_COUNTRY=MY
$( [[ "$MARKETPLACE" == "on" ]] && echo "MYSENAM_MARKETPLACE=on" || echo "# MYSENAM_MARKETPLACE=on" )
# What venues pay is set in the dashboard (Venues & staff, Billing, Plans by
# size); the launch pilot gives every venue that goes live three months free
# before its first invoice (docs/business/pricing.md). Back to 1 when it ends.
# MYSENAM_FREE_MONTHS=3

# --------------------------------------------------------------------- email
# Amazon SES over HTTPS (docs/operations/email-ses-checklist.md). The three
# SES_ lines with MAIL_FROM switch it on. Use a key that may only send.
# SES_REGION=ap-southeast-1
# SES_ACCESS_KEY_ID=
# SES_SECRET_ACCESS_KEY=
# MAIL_FROM=Your Site <noreply@example.my>
# Set only after a person has confirmed the test message in a real inbox AND
# the SES account has production access: the value verify-integrations prints.
# MAIL_DELIVERY_VERIFIED=
# Or any SMTP account instead of SES (not both):
# SMTP_URL=smtp://user:password@smtp.example.my:587

# ------------------------------------------------- off-site backups (B2 or S3)
# Without these every backup sits on the same disk as the database it is a
# backup of (docs/operations/backups.md). One bucket for the backups, its
# endpoint naming its region, and an upload key that has writeFiles only
# (B2) or s3:PutObject only (S3), restricted to the bucket and prefix.
# OFFSITE_S3_ENDPOINT=https://s3.us-east-005.backblazeb2.com
# OFFSITE_S3_BUCKET=
# OFFSITE_S3_ACCESS_KEY_ID=
# OFFSITE_S3_SECRET_ACCESS_KEY=
# The country the bucket keeps data in. A bucket abroad (B2 always is) also
# needs the transfer approved, the same code, and encryption on
# (docs/architecture/privacy.md#backups-held-abroad).
# OFFSITE_DATA_LOCATION=US
# OFFSITE_TRANSFER_APPROVED=
# The two key files made on your own computer (docs/operations/backups.md#the-key-pairs),
# copied into /etc/mysenam/keys: the PUBLIC encryption key and the PRIVATE
# signing key. The private decryption key never comes to this server.
# OFFSITE_ENCRYPTION_PUBLIC_KEY_FILE=/etc/mysenam/keys/backup-encrypt-public.pem
# OFFSITE_SIGNING_KEY_FILE=/etc/mysenam/keys/backup-sign-private.pem
# The erasure ledger goes off-site too: by default into the same bucket with
# the same key. A bucket and upload-only key of its own, where wanted:
# OFFSITE_LEDGER_S3_BUCKET=
# OFFSITE_LEDGER_S3_ACCESS_KEY_ID=
# OFFSITE_LEDGER_S3_SECRET_ACCESS_KEY=
# The read keys stay on the computer you restore from, never here.

# ------------------------------------------------------------ malware scanner
# The scanner supporting documents are checked with before anybody can open
# them (ClamAV; setup's --scanner). Without it, documents wait in quarantine,
# unopened, until one is set up. With MYSENAM_CLAMD_ONDEMAND the app starts
# clamd itself while documents wait, and stops it when idle.
$( case "$SCANNER" in
     always-on) echo "MYSENAM_CLAMD=127.0.0.1:3310" ;;
     on-demand) printf 'MYSENAM_CLAMD=127.0.0.1:3310\nMYSENAM_CLAMD_ONDEMAND=/etc/mysenam/clamd-ondemand.conf\n' ;;
     *) echo "# MYSENAM_CLAMD=127.0.0.1:3310" ;;
   esac )

# ------------------------------------------------------------------ WhatsApp
# WHATSAPP_TOKEN=
# WHATSAPP_PHONE_NUMBER_ID=
EOF
  chown root:mysenam /etc/mysenam/env
  chmod 640 /etc/mysenam/env
elif [[ "$SCANNER" == "on-demand" ]] && ! grep -q '^MYSENAM_CLAMD_ONDEMAND=' /etc/mysenam/env; then
  # A machine set up before: the on-demand scanner's settings added, nothing already there replaced.
  {
    echo
    echo "# The malware scanner, started by the app while documents wait (added by setup.sh --scanner=on-demand)."
    grep -q '^MYSENAM_CLAMD=' /etc/mysenam/env || echo "MYSENAM_CLAMD=127.0.0.1:3310"
    echo "MYSENAM_CLAMD_ONDEMAND=/etc/mysenam/clamd-ondemand.conf"
  } >> /etc/mysenam/env
  echo "Added MYSENAM_CLAMD_ONDEMAND to /etc/mysenam/env: restart the app (systemctl restart mysenam)."
elif [[ "$SCANNER" != "on-demand" ]] && grep -q '^MYSENAM_CLAMD_ONDEMAND=' /etc/mysenam/env; then
  echo "Warning: /etc/mysenam/env still sets MYSENAM_CLAMD_ONDEMAND; remove it for --scanner=$SCANNER, then systemctl restart mysenam." >&2
fi

# --marketplace on a machine set up before: the line added, nothing already there replaced or removed.
if [[ "$MARKETPLACE" == "on" ]] && ! grep -q '^MYSENAM_MARKETPLACE=' /etc/mysenam/env; then
  printf '\n# The shared marketplace (added by setup.sh --marketplace).\nMYSENAM_MARKETPLACE=on\n' >> /etc/mysenam/env
  echo "Added MYSENAM_MARKETPLACE=on to /etc/mysenam/env: restart the app (systemctl restart mysenam)."
fi

cat > /etc/mysenam/deploy.conf <<EOF
REPO=$REPO
BRANCH=$BRANCH
EOF

step "The service"
cp "$here/mysenam.service" /etc/systemd/system/mysenam.service
systemctl daemon-reload
systemctl enable mysenam >/dev/null

step "Caddy's configuration"
sed -e "s|__DOMAIN__|$DOMAIN|g" -e "s|__ACME_EMAIL__|$EMAIL|g" "$here/Caddyfile" > /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null
systemctl reload caddy || systemctl restart caddy

install -m 750 "$here/deploy.sh" /usr/local/sbin/mysenam-deploy
install -m 750 "$here/run.sh" /usr/local/sbin/mysenam-run
# Refuses to run unless the install says it holds invented data (a staging server); see the README.
install -m 750 "$here/reset-staging.sh" /usr/local/sbin/mysenam-reset-staging

cat <<EOF

Done. Three things left:

1. Add this key to the repository on GitHub as a read-only deploy key
   (Settings → Deploy keys → Add deploy key):

$(cat /srv/mysenam/.ssh/id_ed25519.pub)

2. Point $DOMAIN at this server: an A record for $(curl -fsS4 https://ifconfig.co 2>/dev/null || echo "this Droplet's address").

3. Fill in /etc/mysenam/env: ADMIN_EMAIL and ADMIN_PASSWORD at least, and
   email, off-site backups and their key files (in /etc/mysenam/keys) as
   each section there says. Copy MYSENAM_SECRET somewhere safe. Then deploy:

   mysenam-deploy
EOF
