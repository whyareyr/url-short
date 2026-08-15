# ---------- Build stage: install deps + generate Prisma client ----------
FROM node:20-alpine AS build
WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY prisma ./prisma
RUN npx prisma generate

COPY src ./src

# ---------- Runtime stage ----------
# Note: we keep the full node_modules (including the prisma CLI) because the
# container runs `prisma migrate deploy` on boot. Trading ~80MB of image size
# for zero-touch migrations is a deliberate choice; see docs/Tradeoffs.md.
FROM node:20-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app

RUN addgroup -S app && adduser -S app -G app

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/src ./src
COPY package*.json ./

USER app
EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/v1/health || exit 1

CMD ["node", "src/server.js"]
