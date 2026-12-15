# CanTinSo NestJS API — production container for Railway.
# Build context / root directory: cantinso-backend
FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=development
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates dumb-init \
 && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY prisma ./prisma
RUN npx prisma generate
COPY tsconfig.json nest-cli.json ./
COPY src ./src
# Nest may emit dist/src/main.js when tsconfig includes files outside src.
# Ensure the runtime entrypoint exists before publishing an image.
RUN npm run build \
 && if [ ! -f dist/main.js ] && [ -f dist/src/main.js ]; then ln -s src/main.js dist/main.js; fi \
 && test -f dist/main.js \
 && chown -R node:node /app
ENV NODE_ENV=production
USER node
EXPOSE 3000
ENTRYPOINT ["dumb-init","--"]
CMD ["node","dist/main.js"]
