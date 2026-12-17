# Banking OS API — production image.
# Build:  docker build -t banking-os-api ./api
# Runs migrations (and the idempotent seeds) on start, then the API.

FROM node:24-bookworm-slim AS build
WORKDIR /app
# bcrypt is a native module; these let npm compile it if no prebuilt binary fits.
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ \
 && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

FROM node:24-bookworm-slim
ENV NODE_ENV=production \
    PORT=3000 \
    DOCUMENT_FONT_KANNADA_FILE=/usr/share/fonts/truetype/noto/NotoSansKannada-Regular.ttf \
    DOCUMENT_FONT_KANNADA_BOLD_FILE=/usr/share/fonts/truetype/noto/NotoSansKannada-Bold.ttf \
    DOCUMENT_FONT_DEVANAGARI_FILE=/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf \
    DOCUMENT_FONT_DEVANAGARI_BOLD_FILE=/usr/share/fonts/truetype/noto/NotoSansDevanagari-Bold.ttf
WORKDIR /app
RUN apt-get update \
 && apt-get install -y --no-install-recommends tini fonts-noto-core \
 && rm -rf /var/lib/apt/lists/*
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json docker-entrypoint.sh ./
RUN chmod +x docker-entrypoint.sh \
 && mkdir -p uploads && chown node:node uploads
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=90s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--", "./docker-entrypoint.sh"]
