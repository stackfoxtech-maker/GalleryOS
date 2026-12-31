# The API image. Build it from the repository root: docker build -f apps/api/Dockerfile .
FROM node:24-slim AS base
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/

FROM base AS build
RUN pnpm install --frozen-lockfile --filter @gallery-os/api
COPY tsconfig.base.json ./
COPY apps/api apps/api
RUN pnpm --filter @gallery-os/api build

FROM base
ENV NODE_ENV=production
RUN pnpm install --frozen-lockfile --prod --filter @gallery-os/api
COPY --from=build /repo/apps/api/dist apps/api/dist
USER node
CMD ["node", "apps/api/dist/main.js"]
