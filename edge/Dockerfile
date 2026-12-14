FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates mosquitto-clients \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /opt/mysenam-edge
# Code stays root-owned: the unprivileged service account can read it, never change it.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY src/ ./src/
USER node
ENTRYPOINT ["node", "/opt/mysenam-edge/src/main.mjs"]
CMD ["/etc/mysenam-edge/config.json"]
