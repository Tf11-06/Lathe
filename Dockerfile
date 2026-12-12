# Lathe: one small image, no build step.
FROM node:22-alpine

ENV NODE_ENV=development
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

COPY server ./server
COPY shared ./shared
COPY public ./public
COPY scripts ./scripts

# The data file lives on a volume so it survives the container.
RUN mkdir -p /app/data && chown -R node:node /app/data
VOLUME /app/data
USER node

# HOST=0.0.0.0 needs SESSION_SECRET; the server says so and stops without it.
ENV HOST=0.0.0.0 PORT=3210
EXPOSE 3210
HEALTHCHECK --interval=30s --timeout=3s --retries=3 CMD wget -qO- http://127.0.0.1:3210/api/ready || exit 1

CMD ["node", "server/index.js"]
