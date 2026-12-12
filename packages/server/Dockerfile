# Imagen del servidor autoritativo. Contexto de build: raíz del monorepo.
#   docker build -f packages/server/Dockerfile -t dungeon-server .
# Solo instala y compila los workspaces shared y server (no el cliente).

FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/server/package.json packages/server/
COPY packages/client/package.json packages/client/
RUN npm ci -w @dungeon/shared -w @dungeon/server --include-workspace-root
COPY packages/shared packages/shared
COPY packages/server packages/server
RUN npm run build -w @dungeon/shared && npm run build -w @dungeon/server

FROM node:24-alpine
ENV NODE_ENV=production \
    PORT=2567
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/server/package.json packages/server/
COPY packages/client/package.json packages/client/
RUN npm ci --omit=dev -w @dungeon/shared -w @dungeon/server && npm cache clean --force
COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/packages/server/dist packages/server/dist
USER node
EXPOSE 2567
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
  CMD wget -qO- http://127.0.0.1:2567/health || exit 1
CMD ["node", "packages/server/dist/index.js"]
