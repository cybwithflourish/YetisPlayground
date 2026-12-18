# SPDX-License-Identifier: GPL-3.0-only

FROM node:22-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY scripts/patch-sui-move-builder.mjs scripts/patch-sui-move-builder.mjs
RUN npm ci

FROM node:22-slim AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:22-slim AS runner
WORKDIR /app
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates \
  && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=build /app /app
EXPOSE 3000
CMD ["sh", "-c", "./node_modules/.bin/tsx scripts/db-migrate.ts --if-configured && ./node_modules/.bin/next start -H 0.0.0.0 -p 3000"]
