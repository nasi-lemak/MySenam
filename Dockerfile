# syntax=docker/dockerfile:1.7
#
# MySenam as one immutable image, tagged by the content it was built from
# (scripts/stage.mjs builds it as mysenam:<source digest>). Nothing secret is
# in it: settings, keys and the database address come from the environment
# when a container starts. A proxy and its certificate, where the build
# machine needs them to reach npm, are passed as the predefined proxy build
# arguments (kept out of the image history) and a build secret (never in a
# layer).

ARG NODE_IMAGE=node:22-bookworm-slim

# ---- dependencies: reused while package-lock.json is unchanged
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm \
    --mount=type=secret,id=proxy_ca,required=false \
    if [ -f /run/secrets/proxy_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/proxy_ca npm_config_cafile=/run/secrets/proxy_ca; fi; \
    npm ci --no-audit --no-fund

# ---- the production build
FROM deps AS build
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN NODE_OPTIONS=--max-old-space-size=4096 npx next build

# ---- what runs: production dependencies, the build, migrations and scripts
FROM ${NODE_IMAGE} AS runtime
WORKDIR /app
# pg_dump and pg_restore for the app's own backups (docs/operations/backups.md), of the PostgreSQL the app runs on
# (19, ADR 0088) from the PostgreSQL project's repository: Debian's own are older, and an older pg_dump refuses a
# newer server. The repository's key is checked against its published fingerprint.
ARG PG_MAJOR=19
RUN --mount=type=secret,id=proxy_ca,required=false \
    set -e; \
    CA=""; APT_CA=""; \
    if [ -f /run/secrets/proxy_ca ]; then \
      install -m 644 /run/secrets/proxy_ca /tmp/proxy_ca.crt; \
      CA="--cacert /tmp/proxy_ca.crt"; APT_CA="-o Acquire::https::CAInfo=/tmp/proxy_ca.crt"; \
    fi; \
    apt-get update; \
    apt-get install -y --no-install-recommends ca-certificates curl gnupg; \
    install -d /usr/share/postgresql-common/pgdg; \
    curl -fsSL $CA -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc https://www.postgresql.org/media/keys/ACCC4CF8.asc; \
    test "$(gpg --show-keys --with-colons /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc | awk -F: '/^fpr/ {print $10; exit}')" = B97B0AFCAA1A47F044F244A07FCC7D46ACCC4CF8; \
    . /etc/os-release; \
    echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt ${VERSION_CODENAME}-pgdg main" > /etc/apt/sources.list.d/pgdg.list; \
    apt-get $APT_CA update; \
    apt-get $APT_CA install -y --no-install-recommends postgresql-client-${PG_MAJOR}; \
    pg_dump --version | grep -q "(PostgreSQL) ${PG_MAJOR}\."; \
    apt-get purge -y gnupg; \
    apt-get autoremove -y; \
    rm -rf /var/lib/apt/lists/* /tmp/proxy_ca.crt /root/.gnupg
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm \
    --mount=type=secret,id=proxy_ca,required=false \
    if [ -f /run/secrets/proxy_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/proxy_ca npm_config_cafile=/run/secrets/proxy_ca; fi; \
    npm ci --omit=dev --no-audit --no-fund
# next start reads next.config.ts, which takes TypeScript; nothing else of the dev tools comes along.
COPY --from=deps /app/node_modules/typescript ./node_modules/typescript
COPY --from=build /app/.next ./.next
COPY db ./db
COPY scripts ./scripts
COPY src ./src
COPY next.config.ts tsconfig.json ./
ARG SOURCE_COMMIT=unknown
ARG SOURCE_DIGEST=unknown
LABEL org.opencontainers.image.title="MySenam" \
      org.opencontainers.image.revision="${SOURCE_COMMIT}" \
      dev.mysenam.source-digest="${SOURCE_DIGEST}"
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 MYSENAM_DATA_DIR=/data
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=5s --start-period=60s --retries=6 CMD curl -fsS http://127.0.0.1:3000/api/health || exit 1
CMD ["npx", "next", "start", "-p", "3000"]
