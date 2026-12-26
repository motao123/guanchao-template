# 观潮

> 看见每一次到访，不打扰每一位访客。

给独立站点用的轻量流量统计：**不用 Cookie、不保存访客原始 IP、不依赖第三方服务**。可一键部署到 EdgeOne Makers，也可用 Docker 自托管；数据存在自己的 EdgeOne Makers 项目或本地数据卷里。统计脚本 gzip 后约 3.4 KB，一行代码接入，部署后即有完整自托管看板。

[![使用 EdgeOne Makers 部署](https://cdnstatic.tencentcs.com/edgeone/pages/deploy.svg)](https://edgeone.ai/makers/new?repository-url=https%3A%2F%2Fgithub.com%2Fmotao123%2Fguanchao-template)

- 线上实例：https://chao.imotao.com/
- 演示站：https://guanchao-demo.imotao.com/（只读账号 `demo` / `guanchao-demo`）
- 公开模板：https://github.com/motao123/guanchao-template （点上方按钮或右上角 Use this template 一键部署）
- 演示版仓库：https://github.com/motao123/guanchao-demo
- 正式版源码（私有）：CNB `code_free/guanchao`（部署源）· GitHub `motao123/guanchao`（镜像）
- Docker 自托管：`docker compose up -d --build`，见 [docs/docker.md](docs/docker.md)

## 特性

- **看板与趋势**：浏览量、访客、访问次数、跳出率、平均停留；访问趋势（页次 / 新老访客 / 访问次数 / 跳出率 / 平均停留，可对比上期）、今日 24 小时分布、设备分布、新老访客；默认只展示核心卡片，其余进阶分析收在「更多分析」折叠区，点一次展开。
- **周期与视图**：今日 / 近 7 / 30 / 90 天，或 90 天以内的任意区间；可单独指定对比区间，也可把区间存成命名视图（最多 8 个）；今日对比昨日、趋势图按日下钻、事件标注。
- **页面与来源**：页面（热门 / 入口 / 退出 / 表现 / 分组）、来源域名、渠道归类（直接访问 / 搜索引擎 / 社交媒体 / 付费推广 / 邮件营销 / 外部链接 / AI 助手）、utm 推广与推广链接生成、站内搜索词、外链与下载、页面别名与自动标题。
- **转化与路径**：最多 5 个转化目标（事件、页面或带属性的条件，如「下载 类型=PDF」）；2–6 步转化漏斗（按顺序 / 弹性 / 严格连续），含分群拆解与来源归因；常见路径与下一步去向；事件 / 页面 / 目标详情。
- **访客与留存**：分群表现（设备、渠道、设备 × 渠道）、活跃时段热力图、8 周回访留存、到访天数与回访间隔、最近访问与最近会话（含 CSV 导出）、体验信号（连续快速点击）。
- **内容与性能**：滚动深度与可见阅读时长、LCP / FCP / TTFB / CLS 与较慢页面、脚本错误（可按版本与环境标注）。
- **报告与提醒**：数据解读、周报 / 月报、异常提醒（昨日无访问、流量骤增骤降、收集中断、目标下滑）与 Webhook 推送（企业微信 / 飞书 / 钉钉 / 通用 JSON）。
- **分享与集成**：只读分享链接（备注 / 有效期 / 最近使用）、只读 API 密钥（`gck_`）、跨域白名单、公开数据徽标、iframe 嵌入看板、配置备份与恢复。
- **多站点**：一个控制台管理多个站点；总览含跨站点趋势、站点排行与站点对比；每站可配允许域名、忽略路径、页面别名与分组、数据保留期等。
- **隐私与安全**：访客侧无 Cookie、不写 localStorage、不保存原始 IP，访客标识为按月轮换的 HMAC 截断哈希；单管理员 + scrypt 密码 + 图形验证码 + 两步验证（TOTP 与 8 个一次性恢复码）；无需配置任何环境变量。

## 快速部署

不用命令行，在控制台按下面步骤点完即可。需要腾讯云账号（开通 EdgeOne Makers）、CNB / GitHub / Gitee 任一账号和一个域名（建议；平台临时预览链接只有 3 小时有效，加速区域含中国大陆时域名需完成 ICP 备案）。

1. **复制模板**：打开[模板仓库](https://github.com/motao123/guanchao-template)，点右上角「Use this template」或上方部署按钮复制到自己的命名空间。模板即正式版代码，不含示例数据；用 CNB 时保留根目录的 `.cnb.yml`（推送后通知 Makers 重新部署），用 GitHub / Gitee 导入的项目由平台原生集成自动部署，不需要该文件。
2. **创建项目**：Makers 控制台「创建项目 → 导入 Git 仓库」，选择仓库与 `main` 分支；根目录 `/`、生产分支 `main`、构建命令留空，**不需要配置任何环境变量**，直接部署。
3. **绑定域名**：项目「域名管理」添加自定义域名并按提示添加 CNAME 解析，再到 HTTPS 配置申请免费证书（自动续签）。
4. **设置管理员**：用域名打开站点，首次进入按页面提示设置管理员账号与密码（至少 6 位）并填写图形验证码。
5. **新建站点**：登录后到「站点」页新建站点（填名称与允许的域名），按「接入指南」把统计脚本放到自己网站上。

更完整的步骤（含忘记密码、演示站界面版教程等）见 [docs/deploy.md](docs/deploy.md)。

## Docker 自托管

不想用 EdgeOne Makers 时，可以用 Docker 跑在自己的服务器或 NAS 上：同一个 Node 进程提供看板静态文件、`t.js` 与全部 `/api/*` 接口，功能与云函数版一致，数据落在本地数据卷。

```bash
docker compose up -d --build      # 构建并启动，默认 http://服务器IP:8080
```

首次打开按页面提示设置管理员账号即可；HTTPS 反向代理、数据备份恢复、环境变量、升级与限制见 [docs/docker.md](docs/docker.md)。

## 接入网站

```html
<script defer src="https://你的观潮域名/t.js" data-site="站点编号"></script>
```

- 放在 `</head>` 或 `</body>` 前；脚本自动识别单页应用路由变化，尊重 Do Not Track，本地开发地址不上报。
- 自定义事件：`guanchao.track("复制代码", { lang: "zh" })`；或给任意元素加 `data-gc-event="事件名"`（`data-gc-prop-键="值"` 附带属性），不用写 JS。
- 外链点击、常见文件下载与表单提交自动记为 `外链 · 域名`、`下载 · 文件名`、`表单提交 · 标识`；script 标签加 `data-clicks="off"` / `data-forms="off"` 可关闭，单个元素加 `data-no-track` 跳过。
- 其他可选属性：`data-host` 覆盖上报域名、`data-dnt="off"` 不遵守 Do Not Track、`data-release` / `data-environment` 标注脚本错误的版本与环境。

完整参数与事件口径见 [docs/api.md](docs/api.md)。

## 本地开发

```bash
npm install            # 仅首次，安装 @edgeone/pages-blob（测试用内存 Blob，不访问线上数据）
npm test               # node --test：聚合、鉴权、站点管理、采集与统计接口、Docker 运行时与文件存储适配器等
npm start              # 独立运行（Docker 同款入口 selfhost/server.mjs，默认 8080，数据存 ./data）
npm run preview        # 本地预览（内存 Blob + 示例数据，http://127.0.0.1:8099）
npm run e2e            # 浏览器冒烟测试（需先启动 preview，依赖 Python Playwright）
npm run build:app      # 修改 src/app/*.js 后重新生成 app.js
npm run build:script   # 修改 t.src.js 后用 terser 重新生成 t.js
npm run bench          # 统计读取成本基准
```

改 `src/app/*.js` 后需执行 `npm run build:app` 并把 `index.html` 里对应静态资源的 `?v=` 加一（`edgeone.json` 给 `app.js` / `style.css` 配置了一年 immutable 缓存）。

## 项目结构

```
cloud-functions/api/   云函数：collect / stats / sessions / badge / admin / auth / captcha 与 _core / _agg / _auth / _share / _notify
src/app/               前端源码（15 个按功能拆分的文件，按文件名顺序拼接为 app.js）
app.js / style.css     前端产物与样式
t.src.js / t.js        统计脚本源码与压缩产物（gzip 约 3.4 KB，无依赖）
index.html             控制台单页（登录 / 总览 / 看板 / 站点 / 接入指南 / 设置）
selfhost/              独立运行服务器 server.mjs 与文件系统 Blob 适配器 fs-db.mjs（Docker / VPS 自托管）
Dockerfile             Docker 镜像；docker-compose.yml 一键启动与数据卷；.dockerignore 构建排除
scripts/               preview.mjs 本地预览 · build-app.mjs 前端合并 · bench.mjs 读取成本基准
tests/                 自动化测试（node:test + 内存 Blob / 临时目录）与 e2e/smoke.py 浏览器冒烟
docs/                  详细文档（见下）
brand/                 图标与分享封面
```

更完整的目录说明见 [docs/deploy.md](docs/deploy.md#完整目录结构)。

## 文档

| 文档 | 内容 |
| --- | --- |
| [功能详解](docs/features.md) | 全部功能与交互说明 |
| [接口与接入](docs/api.md) | 接入脚本属性、全部 API 参数与返回字段 |
| [存储与隐私](docs/storage.md) | Blob 存储模型、统计口径、读取成本、隐私口径 |
| [已知边界](docs/limits.md) | 抽样、近似值、旧数据兼容等边界 |
| [Docker 自托管](docs/docker.md) | 镜像构建与启动、反向代理 HTTPS、备份恢复、环境变量、与 Makers 版的差别 |
| [部署与维护](docs/deploy.md) | 三仓库说明、从零部署、维护者命令、完整目录结构 |

## 正式版、模板与演示版

- **正式版与模板**（本仓库）：正式版源码与部署模板 [guanchao-template](https://github.com/motao123/guanchao-template) 内容一致，不含 `_demo.js`、`seed` 操作、示例站点与「部署教程」页；使用独立 Blob store，首次打开是零数据状态。模板可直接点上方部署按钮或「Use this template」一键部署。
- **演示版** [guanchao-demo](https://github.com/motao123/guanchao-demo)：https://guanchao-demo.imotao.com/ ，内置示例站点 `demo`，只读演示账号 `demo` / `guanchao-demo`，`#/deploy` 提供界面版部署教程。不要 Fork 演示仓库去部署。

## 隐私口径

统计脚本不写 Cookie、不使用 localStorage、不保存访客原始 IP（仅参与当日 HMAC 哈希后即丢弃）、不采集鼠标轨迹、录屏与跨站标识；访客标识为 `HMAC-SHA256(盐, 年月|站点|IP|UA)` 截断 14 位，按月换盐——同月内可跨天去重与识别回访，次月自动换新。完整采集字段与口径见 [docs/storage.md](docs/storage.md#隐私口径)。
