# Permanent zero-dependency Node 22 container for yingrig.com (Google Cloud Run / Docker / Fly.io)
FROM node:22-slim

WORKDIR /app
COPY site ./site
COPY worker/src ./worker/src
COPY worker/migrations ./worker/migrations
COPY worker/package.json ./worker/package.json
COPY hosting ./hosting

RUN mkdir -p /app/data/backups && chown -R node:node /app
USER node

ENV NODE_ENV=production \
    PORT=8080 \
    HOST=0.0.0.0 \
    ADMIN_EMAIL=admin@yingrig.com \
    ADMIN_EMAILS=drthomasager@yingrig.com,contact@yingrig.com,admin@yingrig.com \
    PUBLIC_URL=https://yingrig.com \
    SITE_ORIGIN=https://yingrig.com,https://www.yingrig.com,https://drthomasager.github.io \
    YINGRIG_DATA_DIR=/app/data

EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "hosting/universal/server.mjs"]
