FROM node:24-alpine AS builder
WORKDIR /app
RUN apk add --no-cache openssl && npm install -g pnpm@9.15.9
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.json tsconfig.base.json ./
COPY packages/ ./packages/
COPY apps/api/ ./apps/api/
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @interrupt-iq/shared build \
  && pnpm --filter @interrupt-iq/ai-core build \
  && pnpm --filter @interrupt-iq/embedding-engine build \
  && pnpm --filter @interrupt-iq/api build

FROM node:24-alpine AS runner
WORKDIR /app
RUN apk add --no-cache openssl && npm install -g pnpm@9.15.9 prisma@4.16.2
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY packages/ai-core/package.json ./packages/ai-core/package.json
COPY packages/embedding-engine/package.json ./packages/embedding-engine/package.json
COPY apps/api/package.json ./apps/api/package.json
COPY apps/api/prisma ./apps/api/prisma
RUN pnpm install --prod --frozen-lockfile --ignore-scripts
RUN prisma generate --schema=apps/api/prisma/schema.prisma
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/ai-core/dist ./packages/ai-core/dist
COPY --from=builder /app/packages/embedding-engine/dist ./packages/embedding-engine/dist
COPY --from=builder /app/apps/api/dist ./apps/api/dist
RUN chown -R node:node /app

USER node
ENV PORT=3001
ENV NODE_ENV=production
EXPOSE 3001

HEALTHCHECK --interval=10s --timeout=5s --start-period=15s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://127.0.0.1:3001/live || exit 1

CMD ["node", "apps/api/dist/index.js"]
