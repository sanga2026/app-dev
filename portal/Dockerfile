# Banking OS portal — production image: the built Angular app served by
# Caddy, which also forwards /api and /socket.io to the API and
# handles HTTPS. The Caddyfile is mounted from deploy/ at run time.
# Build:  docker build -t banking-os-web ./portal

FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npx ng build --configuration production

FROM caddy:2-alpine
COPY --from=build /app/dist/portal/browser /srv
EXPOSE 80 443
