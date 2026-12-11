FROM node:20-alpine AS frontend-builder
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM node:20-alpine AS backend
WORKDIR /app
RUN apk add --no-cache openssl
COPY backend/package*.json ./
RUN npm ci --omit=dev
COPY backend/ ./
RUN ./node_modules/.bin/prisma generate
COPY --from=frontend-builder /app/frontend/dist ./public
RUN chown -R node:node /app

ENV HOME=/app
USER node
EXPOSE 3000
CMD ["sh", "-c", "./node_modules/.bin/prisma db push --accept-data-loss && node src/index.js"]
