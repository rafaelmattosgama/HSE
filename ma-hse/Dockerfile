# Alpine pinned: 3.25+ dropped postgresql16-client (needed below for the N0 backup page).
FROM node:22-alpine3.22 AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
ENV LANG=C.UTF-8
ENV LC_ALL=C.UTF-8

FROM base AS deps
COPY package*.json ./
RUN npm ci

FROM base AS builder
ARG APP_ENV=production
ARG DEPLOY_VERSION
ENV APP_ENV=${APP_ENV}
ENV DEPLOY_VERSION=${DEPLOY_VERSION}
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# The type check in `next build` needs a little over 2 GB of heap; on the 8 GB server Node's default
# limit is about 2 GB, so the build aborted with "JavaScript heap out of memory". Builder stage only:
# the runner stage (production containers) does not inherit this.
ENV NODE_OPTIONS=--max-old-space-size=3072
RUN npx prisma generate
RUN npm run build

FROM base AS runner
ARG APP_ENV=production
ARG DEPLOY_VERSION
ENV NODE_ENV=production
ENV APP_ENV=${APP_ENV}
ENV DEPLOY_VERSION=${DEPLOY_VERSION}
ENV NEXT_TELEMETRY_DISABLED=1
# pg_dump / pg_restore / psql for the N0 backup page (major version must match the server: 16).
RUN apk add --no-cache postgresql16-client
COPY --from=builder --chown=node:node /app/.next ./.next
COPY --from=builder --chown=node:node /app/public ./public
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/package*.json ./
COPY --from=builder --chown=node:node /app/next.config.ts ./next.config.ts
COPY --from=builder --chown=node:node /app/prisma ./prisma
COPY --from=builder --chown=node:node /app/prisma.config.ts ./prisma.config.ts
COPY --from=builder --chown=node:node /app/jobs ./jobs
COPY --from=builder --chown=node:node /app/lib ./lib
COPY --from=builder --chown=node:node /app/messages ./messages
COPY --from=builder --chown=node:node /app/scripts ./scripts
COPY --from=builder --chown=node:node /app/src ./src
COPY --from=builder --chown=node:node /app/certs ./certs
COPY --from=builder --chown=node:node /app/tsconfig.json ./tsconfig.json
USER node
EXPOSE 3000
CMD ["npm", "run", "start", "--", "-p", "3000", "-H", "0.0.0.0"]
