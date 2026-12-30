# Docker 自托管

不想用 EdgeOne Makers 时，可以直接用 Docker 把观潮跑在自己的服务器或 NAS 上：看板静态文件、`t.js` 与全部 `/api/*` 接口由同一个 Node 进程提供（直接复用 `cloud-functions/api/` 下的同一套代码），数据存在本地数据卷 `/data`，键与 Makers 上的 Blob 存储结构一致。返回 [README](../README.md)。

## 快速开始

需要 Docker 20.10+ 与 Docker Compose v2；一台 1 核 1GB 的小机器就够用。不用写配置文件，也不用配置环境变量。

```bash
# 1. 获取代码：用模板仓库创建自己的仓库并 Clone，或直接 Clone / 下载本仓库 ZIP
git clone https://github.com/motao123/guanchao-template.git guanchao
cd guanchao

# 2. 构建并启动（首次会拉取 node:22-alpine 并安装依赖）
docker compose up -d --build

# 3. 查看状态与日志
docker compose ps
docker compose logs -f guanchao
```

1. 用浏览器打开 `http://服务器IP:8080`，按页面提示设置管理员账号与密码（至少 6 位）并填写图形验证码。
2. 登录后到「站点」页新建站点，**允许的域名**里填你的网站域名（本地测试可填 `localhost` 或 `127.0.0.1`）。
3. 按「接入指南」把统计脚本贴到网站，脚本地址填你的观潮地址：

```html
<script defer src="https://stats.example.com/t.js" data-site="站点编号"></script>
```

容器只提供 HTTP 8080 端口；对外使用建议放在 Caddy / Nginx 后面提供 HTTPS（见下）。端口、数据目录等都可以用环境变量调整（见「环境变量」）。

## 反向代理与 HTTPS

### Caddy（自动申请证书，最省事）

```caddyfile
stats.example.com {
    reverse_proxy 127.0.0.1:8080
}
```

Caddy 会把真实访客 IP 放进 `X-Forwarded-For`，并把 `X-Forwarded-Proto` 设为 `https`，观潮会直接读取。

### Nginx

```nginx
server {
    listen 443 ssl http2;
    server_name stats.example.com;

    # ssl_certificate / ssl_certificate_key 按你的证书配置

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

- 访客 IP 优先取 `X-Real-IP`，其次取 `X-Forwarded-For` 的第一项；都没带时用直接连接的地址。
- 反向代理后保持 `TRUST_PROXY=1`（默认）。如果容器 8080 端口直接暴露在公网、前面没有反代，把 `TRUST_PROXY` 设为 `0`，否则访客可以伪造 `X-Real-IP` 刷新访客数或绕过限流。
- 国家 / 地区：Docker 版没有 Makers 的平台地理信息，默认按浏览器时区粗粒度推断；如果经过 Cloudflare 代理，观潮会读取 `CF-IPCountry`；用 Nginx 的 GeoIP 模块时可以加一行 `proxy_set_header X-Country-Code $geoip2_data_country_code;`。

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `8080` | 容器内监听端口；改了记得同步改 compose 的端口映射 |
| `HOST` | `0.0.0.0` | 容器内监听地址，一般不用改 |
| `GC_DATA_DIR` | 镜像内 `/data`；直接运行 Node 时 `./data` | 数据目录（存储键即目录下的相对路径） |
| `HASH_SALT` | 空 | 访客哈希盐；不设置时在首次初始化自动生成并保存到 `meta/auth.json`，设置后以环境变量为准 |
| `TRUST_PROXY` | `1` | `1` 信任反代传入的 `X-Real-IP` / `X-Forwarded-For`；直连公网设 `0` |

修改环境变量后 `docker compose up -d` 重建容器即可生效；数据卷不会受影响。

忘记管理员密码：删除数据卷里的 `meta/auth.json` 并重启容器，重新打开站点即可重新设置管理员，已统计的数据不受影响：

```bash
docker run --rm -v guanchao-data:/data alpine rm -f /data/meta/auth.json
docker compose restart guanchao
```

## 数据与备份

所有数据都在 `guanchao-data` 卷（容器内 `/data`），目录与 Makers Blob 的键一一对应：

- `meta/`：管理员账号 `auth.json`、站点配置 `site/<id>.json`、只读分享令牌 `share/<token>.json`、异常提醒去重 `notify/<site>.json`
- `ev/`：当天事件明细（结算后自动清理）
- `hour/`：小时聚合缓存（结算后自动清理）
- `agg/`：按天结算的日聚合（受站点数据保留期约束）

**备份**（把数据卷打包到当前目录）：

```bash
docker run --rm -v guanchao-data:/data -v "$PWD":/backup alpine \
  tar czf /backup/guanchao-data-$(date +%F).tgz -C /data .
```

**恢复**（先停容器，恢复后重启）：

```bash
docker compose stop guanchao
docker run --rm -v guanchao-data:/data -v "$PWD":/backup alpine \
  sh -c 'rm -rf /data/* && tar xzf /backup/guanchao-data-YYYY-MM-DD.tgz -C /data'
docker compose start guanchao
```

也可以不用数据卷，把 compose 的 `volumes` 改成绑定宿主机目录（如 `./data:/data`）；镜像内进程以 `node` 用户（uid 1000）运行，需要先 `mkdir -p data && sudo chown -R 1000:1000 data`。

站点配置也可以直接在看板「站点」页用「导出 / 导入备份」在 Makers 版与 Docker 版之间迁移（不含原始访问明细）。

## 升级

```bash
git pull                 # 或重新下载新版本源码
docker compose up -d --build
```

镜像会重新构建并替换容器，`guanchao-data` 卷里的数据保持不变；升级前建议先按上面的方式做一次备份。

## 不用 Docker 直接跑

需要 Node 22+：

```bash
npm install
GC_DATA_DIR=./data PORT=8080 npm start     # 等价于 node selfhost/server.mjs
```

默认监听 `0.0.0.0:8080`，数据写到 `./data`（已加入 `.gitignore`）。Windows PowerShell 可用 `$env:GC_DATA_DIR="./data"; $env:PORT="8080"; npm start`。

## 与 EdgeOne Makers 版的差别

- **功能与接口一致**：Docker 入口直接加载 `cloud-functions/api/*.js`，采集、统计、分享、只读 API 密钥、Webhook、备份等全部可用；统计脚本 `t.js` 与静态文件由同一个服务提供。
- **单实例**：数据是本地文件，请只运行一个容器副本，不要多个副本共用同一数据目录（文件写入已做临时文件 + 原子重命名，单进程并发安全）。
- **无边缘加速**：静态资源由自己的服务器直接返回（内置 ETag / 304 与 gzip，缓存头与 Makers 版一致）；流量大时可以在前面加 CDN 缓存 `/app.js`、`/style.css`、`/t.js`、`/brand/*`，`/api/*` 不要缓存。
- **无平台地理定位**：见上方「反向代理与 HTTPS」一节的说明。
- **只暴露看板所需文件**：服务器采用白名单提供 `index.html`、`privacy.html`、`app.js`、`style.css`、`t.js`、`manifest.json`、`robots.txt`、`favicon.ico` 与 `brand/` 下的图标，不会把仓库里的 `.env`、`.secrets.json`、源码或文档暴露出去；`/healthz` 用于容器健康检查。
- **自身不终止 HTTPS**：由 Caddy / Nginx 等反向代理负责证书与 HTTPS。
