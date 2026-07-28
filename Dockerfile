FROM node:20-slim

WORKDIR /app

COPY package*.json ./
RUN npm install --production

COPY . .

EXPOSE 8080
ENV PORT=8080
ENV NODE_TLS_REJECT_UNAUTHORIZED=0

CMD ["node", "server.js"]
