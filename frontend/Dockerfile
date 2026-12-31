# Stage 1: Build
FROM node:22-alpine AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .

# Built into the pages the browser loads, so changing it means rebuilding the image
ARG VITE_API_URL=http://localhost:3000/api/v1

# Without the preset the build targets Cloudflare instead of a Node server
RUN VITE_API_URL="$VITE_API_URL" NITRO_PRESET=node-server npm run build

# Stage 2: Production Runner (the build output includes its own dependencies)
FROM node:22-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=8080

COPY --chown=node:node --from=builder /app/.output ./.output

USER node

EXPOSE 8080

CMD ["node", ".output/server/index.mjs"]
