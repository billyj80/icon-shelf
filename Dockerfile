FROM node:22-alpine
WORKDIR /app
RUN apk add --no-cache ghostscript
COPY package*.json ./
RUN npm install --omit=dev
COPY server ./server
COPY public ./public
ENV PORT=3000 ICON_DIR=/icons
EXPOSE 3000
CMD ["npm", "start"]
