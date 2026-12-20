# Nexo: servidor e ecrãs num único processo Bun. Precisa de DATABASE_URL (PostgreSQL).
FROM oven/bun:1
WORKDIR /app
COPY index.tsx ./
ENV NODE_ENV=production
CMD ["bun", "run", "index.tsx"]
