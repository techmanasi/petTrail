FROM node:22-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build
ENV NODE_ENV=production
RUN install -d -o node -g node /app/data/photos
USER node
EXPOSE 3100
CMD ["npm", "start"]
