FROM node:22-alpine AS base
RUN corepack enable && corepack prepare pnpm@12.11.2 --activate
WORKDIR /app

FROM base AS build
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml turbo.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/backend/package.json apps/backend/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --filter @lomi/backend...

COPY packages/shared packages/shared
COPY apps/backend apps/backend
COPY fixtures fixtures
RUN pnpm --filter @lomi/shared build && pnpm --filter @lomi/backend build

FROM node:22-alpine AS runtime
RUN corepack enable && corepack prepare pnpm@12.11.2 --activate
WORKDIR /app
ENV NODE_ENV=production

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY packages/shared/package.json packages/shared/
COPY apps/backend/package.json apps/backend/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --prod --filter @lomi/backend...

COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/apps/backend/dist apps/backend/dist
COPY --from=build /app/fixtures fixtures

WORKDIR /app/apps/backend
EXPOSE 3001
CMD ["node", "dist/main.js"]
