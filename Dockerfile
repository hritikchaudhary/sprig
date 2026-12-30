# syntax=docker/dockerfile:1.7
#
# Debian slim base. Sharp's prebuilt linux-x64 binary loads cleanly on glibc;
# Alpine/musl fights sharp's prebuilt downloads and forces a source build.
# The size difference (~25MB) is worth the lack of pain.

# ---------------------------------------------------------------------------
# deps — install node_modules
# ---------------------------------------------------------------------------
FROM node:24-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# `npm ci` for reproducible, lockfile-pinned builds (fails on lockfile drift).
# `--include=optional` ensures platform-specific deps (e.g. @img/sharp-*) land.
RUN npm ci --no-audit --no-fund --include=optional

# ---------------------------------------------------------------------------
# builder — next build → standalone output
# ---------------------------------------------------------------------------
# Reuse /app and its installed dependencies without copying the entire tree.
FROM deps AS builder
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
ARG NEXT_PUBLIC_APP_ORIGIN
ARG NEXT_PUBLIC_SOURCE_URL
RUN npm run build

# ---------------------------------------------------------------------------
# runner — minimal runtime
# ---------------------------------------------------------------------------
FROM node:24-bookworm-slim AS runner
RUN apt-get update \
  && apt-get install -y --no-install-recommends curl tzdata \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000 \
    DATA_DIR=/data

# Run as a non-root user. uid/gid 1001 — adjust to match the owner of your
# mounted data directory if needed.
RUN groupadd -g 1001 svc \
  && useradd -u 1001 -g svc -m -d /app -s /bin/bash svc \
  && mkdir -p /data/images \
  && chown -R svc:svc /app /data

# Next.js standalone output
COPY --from=builder --chown=svc:svc /app/.next/standalone ./
COPY --from=builder --chown=svc:svc /app/.next/static ./.next/static
COPY --from=builder --chown=svc:svc /app/public ./public
COPY --from=builder --chown=svc:svc /app/db/migrations ./db/migrations
COPY --from=builder --chown=svc:svc /app/LICENSE /app/THIRD_PARTY_NOTICES.md ./
COPY --from=builder --chown=svc:svc /app/app/fonts/*.txt ./app/fonts/

# sharp's native binaries aren't always picked up cleanly by the standalone
# trace, so copy them explicitly. (pg is pure JS and is traced normally.)
COPY --from=builder --chown=svc:svc /app/node_modules/sharp ./node_modules/sharp
COPY --from=builder --chown=svc:svc /app/node_modules/@img ./node_modules/@img

USER svc
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3000/api/health || exit 1

VOLUME ["/data"]
CMD ["node", "server.js"]
