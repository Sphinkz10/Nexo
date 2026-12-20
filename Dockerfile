# Nexo: servidor Bun (pasta server) e ecrãs (pasta web). Precisa de DATABASE_URL (PostgreSQL).
FROM oven/bun:1
WORKDIR /app
COPY index.tsx ./
COPY server ./server
COPY web ./web
ENV NODE_ENV=production
CMD ["bun", "run", "index.tsx"]
