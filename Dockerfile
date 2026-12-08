FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production \
    KAPPAGEN_HOST=0.0.0.0

COPY package.json server.mjs emote-catalog.mjs da-import.mjs ./
COPY public/ ./public/

USER node
EXPOSE 8787
CMD ["node", "server.mjs"]
