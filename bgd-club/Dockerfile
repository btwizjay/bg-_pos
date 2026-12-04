FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build
EXPOSE 3000
# Runs the database setup (safe to repeat), then starts the app.
CMD ["sh", "-c", "node scripts/migrate.mjs && npx next start -p ${PORT:-3000}"]
