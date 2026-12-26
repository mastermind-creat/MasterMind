FROM node:22-bookworm-slim

WORKDIR /app

RUN apt-get update \
 && apt-get install -y --no-install-recommends \
    ffmpeg \
    imagemagick \
    webp \
    ca-certificates \
 && rm -rf /var/lib/apt/lists/*

COPY package*.json ./

# Install app deps plus PostgreSQL drivers for Render managed Postgres
RUN npm install --omit=dev \
 && npm install --no-save pg pg-hstore

COPY . .

RUN mkdir -p /app/session /app/logs

ENV NODE_ENV=production
ENV PORT=3000

EXPOSE 3000

CMD ["npm", "start"]
