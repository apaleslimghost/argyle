FROM node:20-alpine

WORKDIR /app
RUN chown node:node /app

USER node

ENV NODE_ENV=production

COPY --chown=node:node package*.json ./

RUN npm ci --ignore-scripts

COPY --chown=node:node . ./

WORKDIR /app/
CMD ["node", "--max-old-space-size=2048", "server/index.js"]
