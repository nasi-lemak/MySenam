FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates mosquitto-clients \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /opt/mysenam-edge
# Code stays root-owned: the unprivileged service account can read it, never change it.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY src/ ./src/
# Sessions in progress (and an optional offline schedule) survive a restart here (ADR 0107);
# mount a volume at this path to keep them when the container is recreated.
RUN install -d -o node -g node -m 0700 /var/lib/mysenam-edge
ENV STATE_DIRECTORY=/var/lib/mysenam-edge
USER node
ENTRYPOINT ["node", "/opt/mysenam-edge/src/main.mjs"]
CMD ["/etc/mysenam-edge/config.json"]
