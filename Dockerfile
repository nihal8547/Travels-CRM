# syntax=docker/dockerfile:1
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# Optional build secret "ca" for networks that use a custom TLS certificate.
RUN --mount=type=secret,id=ca,required=false \
    if [ -f /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca; fi; npm ci

FROM node:22-alpine AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM postgres:16-alpine AS pgtools
RUN mkdir -p /opt/pg/bin /opt/pg/lib && cp /usr/local/bin/pg_dump /opt/pg/bin/ \
 && ldd /usr/local/bin/pg_dump | awk '/=>/ {print $3}' | grep -v ld-musl | xargs -I{} cp -L {} /opt/pg/lib/

FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
# Caps the JavaScript heap so memory stays predictable on a small server.
# Tested: the live heap levels off near 100 MB under sustained load.
ENV NODE_OPTIONS=--max-old-space-size=384
RUN addgroup -S app && adduser -S app -G app
# pg_dump for "Backup now", taken from the same PostgreSQL image as the database
# (no download needed). Its libraries stay in /opt/pg/lib and are used only by pg_dump.
COPY --from=pgtools /opt/pg /opt/pg
ENV PG_DUMP=/opt/pg/bin/pg_dump PG_LIB_DIR=/opt/pg/lib
COPY --from=build --chown=app:app /app/.next/standalone ./
COPY --from=build --chown=app:app /app/.next/static ./.next/static
COPY --from=build --chown=app:app /app/db ./db
COPY --from=build --chown=app:app /app/assets ./assets
COPY --from=build --chown=app:app /app/scripts ./scripts
USER app
EXPOSE 3000
# Apply the schema (safe to repeat), then start the server.
CMD ["sh", "-c", "node scripts/migrate.mjs && node server.js"]
