# 部署与维护

## 三仓库与线上实例

- 线上实例：https://chao.imotao.com/ ｜ Makers 项目 `guanchao`（`makers-9zmr1slllfm2`，Provider Cnb，绑定 CNB 仓库 `code_free/guanchao`，push 到 main 自动部署）｜ Blob store `guanchao-prod`
- 源码仓库（私有）：CNB `code_free/guanchao`（部署源）· GitHub `motao123/guanchao`（镜像，仅维护者可见）
- 公开模板仓库：CNB `code_free/guanchao-template` · GitHub https://github.com/motao123/guanchao-template （内容与正式版同步，一键部署用）
- 演示站：https://guanchao-demo.imotao.com/ ｜ Makers 项目 `guanchao-demo`（`makers-oxgolilvjapz`）｜ Blob store `guanchao-demo` ｜ 仓库 CNB `code_free/guanchao-demo` · GitHub https://github.com/motao123/guanchao-demo
- Docker 自托管：同一套云函数可在自己的服务器 / NAS 上用 Docker 运行（`Dockerfile` + `docker-compose.yml` + `selfhost/`，数据存本地卷），不依赖 EdgeOne，步骤与反向代理配置见 [docker.md](docker.md)

## 从零部署（控制台操作）

不用命令行，照着步骤点完即可。演示站 `#/deploy` 有界面版教程，未登录可看。

1. **准备**：腾讯云账号并开通 EdgeOne Makers（https://console.cloud.tencent.com/edgeone/makers）；CNB / Gitee / GitHub 任一账号；一个域名（建议，平台临时预览链接只有 3 小时有效期）。加速区域含中国大陆时，域名需已完成 ICP 备案。
2. **复制仓库**：打开模板仓库（CNB：https://cnb.cool/code_free/guanchao-template ／ GitHub：https://github.com/motao123/guanchao-template ），点右上角「Fork」或「Use this template」复制到自己命名空间（模板即正式版代码，与正式版同步，不含示例看板与演示数据）；也可以在 Gitee 等平台新建空仓库后导入或下载 ZIP 上传同一份代码。用 CNB 时保留根目录 `.cnb.yml`，它负责在推送后通知 Makers 重新部署；用 GitHub / Gitee 导入的项目由平台原生集成自动部署，不需要该文件。
3. **创建项目**：Makers 控制台「创建项目 → 导入 Git 仓库」，选择 Git 平台并完成授权，选中仓库与 `main` 分支。项目名任意；加速区域按域名是否备案选择；根目录 `/`；生产分支 `main`；构建命令留空。**不需要配置任何环境变量**，直接点「开始部署」。
4. **开始部署**：等 1~3 分钟，成功后点「预览」可拿到临时链接（3 小时有效）。
5. **绑定域名**：项目「域名管理 → 添加自定义域名」，按提示添加 CNAME 解析；再到 HTTPS 配置申请免费证书（自动续签）。
6. **首次打开，设置管理员**：用域名打开站点，会进入「设置管理员账号」页：填账号、密码（至少 6 位）和图形验证码即可。账号、密码和访客哈希盐都保存在你自己的站点数据里（`meta/auth.json`，密码为 scrypt 加盐哈希），不依赖任何环境变量。
7. **登录使用**：用账号密码登录后，在「站点」页新建站点（填站点名称与允许的域名）→ 按「接入指南」把统计脚本放到自己网站上。

修改密码：控制台「设置」页输入当前密码、新密码和验证码；改完后其他设备上的登录状态立即失效。

忘记密码：EdgeOne Makers 在控制台删除 Blob 存储里的 `meta/auth.json`，重新打开站点即可重新设置管理员账号；Docker / 自托管删除数据卷里的 `meta/auth.json` 并重启容器（见 [docker.md](docker.md)）。已统计的数据不受影响。

## 维护者命令

```bash
# 推送到 CNB 仓库 main 分支，即触发 Makers 自动部署（.cnb.yml 的 notify → EdgeOne Makers webhook）
# 本机 origin 已同时推送 CNB 与 GitHub（正式版 GitHub 镜像为私有仓库），一条命令两边同步
git push origin main

# 同步模板仓库（CNB 与 GitHub 镜像一起更新）
git push template main:main

# 环境变量（可选）：HASH_SALT 为访客哈希盐（不设置则用初始化时自动生成的随机盐）
# 如需修改（在已链接项目的目录中）：
edgeone makers env set HASH_SALT "<随机盐>" -e production
```

> 本项目 Provider 为 Cnb，部署源是 CNB 仓库 `code_free/guanchao`（GitHub 镜像 `motao123/guanchao` 仅同步代码，不参与部署），由 `main` 分支 push 触发的 webhook 自动部署到 EdgeOne Makers；`edgeone makers deploy` 只适用于 Upload 型项目，不要对本项目使用。

同步模板 / 演示仓库时，记得一并同步 `privacy.html`、`LICENSE`、`CHANGELOG.md` 与 `?v=39`（模板仓库当前由维护者手工同步）。

发布前检查：改 `src/app/*.js` 后先 `npm run build:app`，再 `npm test`；改了 `index.html` / `app.js` / `style.css` 要把 `index.html` 里的 `?v=` 数字加一（当前为 `?v=39`）；改了 `selfhost/` 或 Docker 文件也跑一次 `npm test`（含 Docker 运行时测试，不需要本机安装 Docker，若改了静态资源清单同步更新 `selfhost/server.mjs` 的白名单与 `Dockerfile` 的 COPY，包括 `privacy.html`）。演示版仓库单独提交推送，`git push origin main` 同推 CNB 与 GitHub 镜像。

## 完整目录结构

```
tests/                  自动化测试（node:test + 内存 Blob）：聚合、账号鉴权、采集与统计接口
  e2e/smoke.py          浏览器冒烟测试（Playwright，需先 npm run preview）
scripts/
  preview.mjs           本地预览服务器（内存 Blob + 示例数据，npm run preview）
  preview-seed.mjs      本地预览示例数据（演示版仓库改用 _demo.js）
  bench.mjs             统计读取成本基准（npm run bench）
  build-app.mjs         前端合并脚本（src/app/*.js → app.js，npm run build:app）
src/app/                前端源码（15 个按功能拆分的源文件，按文件名顺序拼接为 app.js）
index.html              控制台单页（登录 / 总览 / 看板 / 站点 / 接入指南 / 设置）
privacy.html            公开《数据处理说明》（Docker 静态白名单可访问）
LICENSE / CHANGELOG.md  MIT 许可证与版本变更记录
app.js                  前端产物（由 src/app/*.js 拼接生成，不要直接改；手写 SVG 图表）
style.css               样式（浅色 + 深色主题变量）
t.js                    统计脚本（terser 压缩后约 8.3 KB、gzip 后约 3.4 KB，无依赖）
t.src.js                统计脚本源码（约 16.1 KB；改完运行 npm run build:script 重新生成 t.js）
manifest.json / robots.txt / favicon.ico
brand/                  品牌资产：mark.svg、mark-maskable.svg、icon-192/512、icon-maskable-512、
                        apple-touch-icon、favicon.ico、logo.svg、og-cover.png
cloud-functions/api/
  collect.js            POST /api/collect   接收事件（sendBeacon / fetch，text/plain JSON）
  stats.js              GET  /api/stats     看板数据（公开站点免登录；私有站点需会话 token 或只读分享令牌）
  sessions.js           GET  /api/sessions  最近会话（只读当天明细，鉴权同 /api/stats）
  badge.js              GET  /api/badge     公开数据徽标（SVG 小徽标；公开站点直读，私有站点需分享令牌）
  admin.js              POST /api/admin     站点增删改查、分享令牌、Webhook 测试、debug（需会话 token）
  auth.js               POST /api/auth      管理员初始化、登录、改密码
  captcha.js            GET  /api/captcha   4 位图形验证码（SVG）
  _core.js              存储、鉴权、来源判断、UA 解析、路径规范化、时间与地区工具
  _agg.js               聚合（会话 / 跳出 / UV）、小时与日结算、实时视图、范围统计
  _auth.js              账号记录、密码哈希、会话 token、验证码签名（仅 node:crypto）
  _share.js             只读分享令牌：创建、校验、列表、撤销与站点清理
  _notify.js            异常提醒判断与 Webhook 推送（企业微信 / 飞书 / 钉钉 / 通用 JSON）
selfhost/               独立运行入口 server.mjs 与文件系统 Blob 适配器 fs-db.mjs（Docker / VPS 自托管）
Dockerfile              Docker 镜像（Node 22 Alpine + 生产依赖 + 静态资源，非 root 运行，/data 数据卷）
docker-compose.yml      docker compose up -d --build 一键启动与 guanchao-data 数据卷
docs/                   详细文档：功能详解 / 接口与接入 / 存储与隐私 / 已知边界 / Docker 自托管 / 部署与维护（images/ 为 README 预览图）
.cnb.yml               CNB 推送后通知 EdgeOne Makers 重新部署（GitHub / Gitee 部署不需要）
```

