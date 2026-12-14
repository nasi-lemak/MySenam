FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates mosquitto-clients \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /opt/mysenam-edge
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY --chown=node:node src/ ./src/
USER node
ENTRYPOINT ["node", "/opt/mysenam-edge/src/main.mjs"]
CMD ["/etc/mysenam-edge/config.json"]
