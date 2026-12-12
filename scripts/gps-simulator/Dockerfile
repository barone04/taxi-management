FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json index.js ./
COPY lib ./lib
USER node
# tini-like signal handling is not needed: node runs as PID 1 and handles SIGINT/SIGTERM itself
CMD ["node", "index.js"]
