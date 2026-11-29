FROM node:24-bookworm-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates procps && rm -rf /var/lib/apt/lists/*
COPY package*.json ./
RUN npm ci --omit=dev
COPY --chown=node:node . .
RUN mkdir -p logs ai_tmp && chown node:node logs ai_tmp
USER node
EXPOSE 8443 5000
CMD ["node", "server.js"]
