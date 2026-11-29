FROM node:24-bookworm-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates procps && rm -rf /var/lib/apt/lists/*
COPY package*.json ./
RUN npm ci --omit=dev
RUN npm install --prefix /tmp/ui --no-package-lock --ignore-scripts @tailwindcss/browser@4.1.13 @fortawesome/fontawesome-free@7.0.1 && mkdir -p /vendor/fontawesome && cp /tmp/ui/node_modules/@tailwindcss/browser/dist/index.global.js /vendor/tailwind.js && cp -r /tmp/ui/node_modules/@fortawesome/fontawesome-free/css /tmp/ui/node_modules/@fortawesome/fontawesome-free/webfonts /vendor/fontawesome/ && rm -rf /tmp/ui
COPY --chown=node:node . .
RUN mkdir -p public/vendor && cp -r /vendor/. public/vendor/ && rm -rf /vendor
RUN mkdir -p logs ai_tmp optimized && chown node:node logs ai_tmp optimized
USER node
EXPOSE 8443 5000
CMD ["node", "server.js"]
