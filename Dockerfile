# syntax=docker/dockerfile:1

# ====== Stage 1: Build client ======
FROM node:22-alpine AS builder
WORKDIR /app/client
COPY client/package.json client/package-lock.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

# ====== Stage 2: Production ======
FROM node:22-alpine
WORKDIR /app
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev && npm install tsx
COPY server/ ./
COPY --from=builder /app/client/dist ./client/dist

ENV STATIC_DIR=/app/client/dist
EXPOSE 3000
CMD ["npx", "tsx", "src/index.ts"]
