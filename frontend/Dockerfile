FROM node:20-alpine AS deps
WORKDIR /app

COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi

FROM node:20-alpine AS builder
WORKDIR /app

ARG NEXT_PUBLIC_DERIVPULSE_API_URL=http://localhost:8000
ARG NEXT_PUBLIC_DERIVPULSE_WS_URL=ws://localhost:8000
ENV NEXT_PUBLIC_DERIVPULSE_API_URL=${NEXT_PUBLIC_DERIVPULSE_API_URL} \
    NEXT_PUBLIC_DERIVPULSE_WS_URL=${NEXT_PUBLIC_DERIVPULSE_WS_URL} \
    NEXT_TELEMETRY_DISABLED=1

COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN mkdir -p /app/public && npm run build

FROM node:20-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/public ./public

EXPOSE 3000

CMD ["npm", "run", "start", "--", "-H", "0.0.0.0", "-p", "3000"]
