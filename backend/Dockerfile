FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*
COPY package*.json ./
COPY shared/package.json shared/package.json
COPY backend/package.json backend/package.json
COPY launcher/package.json launcher/package.json
COPY release-tools/package.json release-tools/package.json
RUN npm install --workspace shared --workspace backend
COPY shared shared
COPY backend backend
RUN npm run build -w shared && npm run prisma:generate -w backend && npm run build -w backend

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/shared/dist ./shared/dist
COPY --from=build /app/shared/package.json ./shared/package.json
COPY --from=build /app/backend/dist ./backend/dist
COPY --from=build /app/backend/prisma ./backend/prisma
COPY --from=build /app/backend/prisma.config.ts ./backend/prisma.config.ts
COPY --from=build /app/backend/package.json ./backend/package.json
CMD ["sh", "-c", "cd backend && npx prisma migrate deploy && node dist/server.js"]
