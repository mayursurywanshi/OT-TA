# syntax=docker/dockerfile:1
FROM node:24.22.0-bookworm-slim AS dependencies

USER node
RUN mkdir /home/node/ot-ta
WORKDIR /home/node/ot-ta
COPY --chown=node:node package.json package-lock.json ./
RUN --mount=type=cache,target=/home/node/.npm,uid=1000,gid=1000 npm ci

FROM dependencies AS development
COPY --chown=node:node tsconfig.json tsconfig.backend.json vite.config.ts vitest.config.ts eslint.config.mjs ./
COPY --chown=node:node frontend/ ./frontend/
COPY --chown=node:node backend/ ./backend/
COPY --chown=node:node shared/ ./shared/
CMD ["npm", "run", "dev"]
