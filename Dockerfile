FROM node:20-alpine AS frontend-builder
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm install
COPY frontend/ ./
RUN npm run build

FROM node:20-alpine AS backend
WORKDIR /app
RUN apk add --no-cache openssl
COPY backend/package*.json ./
RUN npm install --omit=dev
COPY backend/ ./
RUN npx prisma generate
COPY --from=frontend-builder /app/frontend/dist ./public

EXPOSE 3000
CMD ["sh", "-c", "npx prisma db push --accept-data-loss && node src/index.js"]
