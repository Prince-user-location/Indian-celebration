FROM node:20
WORKDIR /app
COPY package*.json ./
RUN npm install
COPY microservices/payment/package*.json ./microservices/payment/
RUN cd microservices/payment && npm install --omit=dev
COPY . .
EXPOSE 5000
CMD ["node", "server.js"]
