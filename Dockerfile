# 观潮 · Docker 自托管镜像
# 构建：docker build -t guanchao .
# 运行：docker run -d --name guanchao -p 8080:8080 -v guanchao-data:/data --restart unless-stopped guanchao
# 或直接：docker compose up -d --build（见 docker-compose.yml 与 docs/docker.md）
FROM node:22-alpine

ENV NODE_ENV=production \
    PORT=8080 \
    HOST=0.0.0.0 \
    GC_DATA_DIR=/data

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY cloud-functions ./cloud-functions
COPY selfhost ./selfhost
COPY index.html privacy.html app.js style.css t.js manifest.json robots.txt favicon.ico ./
COPY brand ./brand

RUN mkdir -p /data && chown -R node:node /data
USER node

VOLUME ["/data"]
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "selfhost/server.mjs"]
