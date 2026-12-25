# 观潮 · 轻量网站流量统计

> 看见每一次到访，不打扰每一位访客。

给独立站点用的轻量流量统计：不用 Cookie、不保存访客原始 IP，数据存在自己的 EdgeOne Makers 项目里。统计脚本 gzip 后不到 2 KB，接上就能用。

- 线上地址：https://chao.imotao.com/
- Makers 项目：`guanchao`（`makers-9zmr1slllfm2`，Provider Cnb，绑定 CNB 仓库 `code_free/guanchao`，push 到 main 自动部署）
- 存储：EdgeOne Pages Blob，store 名 `guanchao-prod`（与演示版 `guanchao-demo` 完全隔离，部署后是零数据的干净状态）
- 演示 / 预览版：仓库 `code_free/guanchao-demo`，地址 https://guanchao-demo.imotao.com/

## 正式版与演示版的差别

- 正式版**没有** `_demo.js`、没有 `seed` 操作、没有示例站点，登录页与侧栏没有「示例看板 / 打开示例看板」入口，看板不包含任何演示数据。
- 正式版使用独立 Blob store `guanchao-prod`，与演示版的 `guanchao-demo` 互不相通；首次打开是空状态，新建站点并接入脚本后才会产生数据。
- 部署教程页（`#/deploy`）只在演示版提供（`https://guanchao-demo.imotao.com/#/deploy`），正式版没有该入口；部署步骤见下方「从零部署」。
- 其余功能、接口与演示版一致（见下）。

## 功能

- **看板**：浏览量、访客、访问次数、跳出率、平均停留；访问趋势（浏览量 / 访客双线）、今日 24 小时分布、设备分布环形图；访客结构（新访客 / 回访访客 / 访问深度 / 目标转化）、最近访问明细；页面（热门 / 入口 / 退出，优先显示页面别名或自动采集的页面标题，退出页显示退出率）、来源（来源域名 / 推广渠道 utm）、浏览器、操作系统、地区、自定义事件、事件属性；停留时长分布与访问深度分布；活跃时段热力图（周一至周日 × 24 小时）；支持导出 CSV。
- **转化目标**：站点设置里填一个事件名或页面路径（以 `/` 开头），看板显示转化次数、转化率（转化次数 ÷ 访问次数）与上期转化数。
- **转化漏斗**：看板「转化漏斗」卡片上可直接设置 2–6 步（页面路径或事件名，按会话内先后顺序）；显示每步到达次数、相对第一步的到达率、较上一步流失率、完整完成次数与整体转化率（完成 ÷ 访问次数），并与上一周期完成次数对比；配置保存在站点里，公开看板与分享链接也能看到。
- **常见路径**：统计会话里连续浏览 2 个及以上页面的高频路线，显示次数与占访问次数的比例（最多 8 条）。
- **页面别名**：站点设置里按 `路径 = 名称` 配置别名（最多 30 条），看板页面排行与 CSV 中显示可读名称。
- **分享链接 / 只读 API**：私有站点可在看板右上角生成带备注、带有效期的分享链接（7 / 30 / 90 / 365 天或永久），支持查看最近使用时间、随时修改有效期与撤销；只授予该站点的只读看板与 `/api/stats` 读取权限，删除站点时自动清理。
- **周报与异常提醒**：看板可打开「近 7 天周报」（对比前 7 天，支持复制文字）；看板自动检查昨日无访问、流量骤增 / 骤降、今日疑似采集中断与目标转化率下滑，并以提醒条展示（仅界面提示，不发送外部通知）。
- **数据保留**：站点可设永久或 90 / 180 / 365 / 730 / 1825 天保留期，过期日聚合、明细与小时缓存会在读取看板或保存设置时自动清理。
- **只读 API 跨域与限流**：站点可配置跨域来源白名单（最多 10 条，支持 `*`），`/api/stats` 支持 OPTIONS 预检；同一实例每 IP 每分钟最多 240 次统计读取。
- **周期**：今日 / 近 7 天 / 近 30 天 / 近 90 天；与上一周期对比；每 30 秒自动刷新，可手动刷新（`fresh=1` 绕过实例内 12 秒实时缓存）。
- **实时**：最近 5 分钟浏览量与访客数；今日最近 15 次页面访问明细（时间、页面、来源、设备、地区，不显示访客 IP）。
- **事件**：自定义事件 `guanchao.track(name, props?)`，可附带最多 5 个简单属性（键 ≤ 20 字、值 ≤ 40 字）；外链点击与常见文件下载由脚本自动记为 `外链 · 域名`、`下载 · 文件名`（可在 script 上关掉）。
- **多站点**：一个控制台管理多个站点；每个站点有独立编号、允许域名与忽略路径（例如 `/admin`、`/preview/*`）；可设为「公开看板」免登录只读查看，看板右上角可一键复制分享链接。
- **账号与登录**：首次打开设置管理员账号与密码（scrypt 加盐哈希），登录需账号 + 密码 + 4 位图形验证码，会话 token 7 天有效；改密码后其他设备立即下线；不需要配置任何环境变量。忘记密码可在 Makers 控制台删除 Blob 存储里的 `meta/auth.json` 后重新设置。
- **隐私**：无 Cookie、不写 localStorage、不保存原始 IP；访客标识为 `HMAC-SHA256(盐, 年月|站点|IP|UA)` 截断 14 位，按月换盐（同月内可跨天去重与识别回访，次月自动换新）；页面浏览会带上浏览器页面标题（最多 80 字，用于页面显示）；尊重 Do Not Track；过滤常见机器人与预取请求。地区分布优先用平台头，没有时按浏览器时区推断国家/地区码（不保存时区）。
- **界面**：浅色 / 深色双主题；桌面侧边栏 + 移动端抽屉；390px 无横向溢出；无任何外部依赖与第三方字体。

## 目录结构

```
tests/                  自动化测试（node:test + 内存 Blob）：聚合、账号鉴权、采集与统计接口
index.html              控制台单页（登录 / 总览 / 看板 / 站点 / 接入指南 / 设置）
app.js                  前端逻辑与手写 SVG 图表
style.css               样式（浅色 + 深色主题变量）
t.js                    统计脚本（terser 压缩后约 3.1 KB、gzip 后约 1.6 KB，无依赖）
t.src.js                统计脚本源码（约 5.7 KB；改完运行 npm run build:script 重新生成 t.js）
manifest.json / robots.txt / favicon.ico
brand/                  品牌资产：mark.svg、mark-maskable.svg、icon-192/512、icon-maskable-512、
                        apple-touch-icon、favicon.ico、logo.svg、og-cover.png
cloud-functions/api/
  collect.js            POST /api/collect   接收事件（sendBeacon / fetch，text/plain JSON）
  stats.js              GET  /api/stats     看板数据（公开站点免登录；私有站点需会话 token 或只读分享令牌）
  admin.js              POST /api/admin     站点增删改查、分享令牌、debug（需会话 token）
  auth.js               POST /api/auth      管理员初始化、登录、改密码
  captcha.js            GET  /api/captcha   4 位图形验证码（SVG）
  _core.js              存储、鉴权、来源判断、UA 解析、路径规范化、时间与地区工具
  _agg.js               聚合（会话 / 跳出 / UV）、小时与日结算、实时视图、范围统计
  _auth.js              账号记录、密码哈希、会话 token、验证码签名（仅 node:crypto）
  _share.js             只读分享令牌：创建、校验、列表、撤销与站点清理
```

> 改动 `app.js` / `style.css` 后，请把 `index.html` 里对应的 `?v=` 数字加一：`edgeone.json` 已给这两个文件设置一年的 immutable 缓存，`t.js` 为 5 分钟缓存，其余静态文件保持平台默认（`max-age=0` + ETag）。

## 测试

```bash
npm install   # 仅首次，安装 @edgeone/pages-blob；测试使用内存 Blob，不访问线上数据
npm test      # node --test：聚合、账号鉴权、站点管理、采集与统计接口、目标/属性/分享令牌/保留/CORS/漏斗/标题/热力图
npm run build:script   # 修改 t.src.js 后，用 terser 重新生成压缩后的 t.js
```

## 接口

### `POST /api/collect`

请求体（`text/plain` 或 `application/json`，≤ 4 KB）：

```json
{ "s": "tools", "k": "p", "e": "", "p": "/tool.html?t=b64-encode", "r": "https://www.baidu.com/s?wd=x", "z": "Asia/Shanghai" }
```

- `s` 站点编号；`k` 为 `p`（浏览）或 `e`（自定义事件，`e` 为事件名，≤ 40 字）；`p` 页面路径；`r` 来源地址；`z` 浏览器时区（只用于推断国家/地区）；`ti` 为可选页面标题（仅 `p` 记录，去控制字符并压缩空白，≤ 80 字）；`a` 为可选事件属性对象（仅事件，最多 5 个键，键 ≤ 20 字、值 ≤ 40 字，存进事件字段 `a`）。
- 忽略路径：站点配置的 `exclude` 规则在入库前匹配规范化路径，命中的上报直接丢弃（返回 `204`，不写入）；自定义事件同样按当前页路径匹配。
- 推广渠道：服务端会从 `p` 的查询串里解析 `utm_source`、`utm_medium`、`utm_campaign`，按「来源 / 媒介 / 活动」拼成标签（每段最多 40 字、整体最多 96 字）存进事件字段 `u`，仅页面浏览记录该字段；`p` 入库前仍会去掉 `utm_*` 参数。
- 校验：站点存在、`Origin`/`Referer` 主机在站点允许域名内（支持 `*.example.com` 与 `*`）、UA 非机器人、非预取；同一 IP 每分钟最多 120 次（实例内）。访客标识使用「年-月」作为作用域（`HMAC(盐, 年月|站点|IP|UA)`），同月内跨天保持一致，次月自动换新。
- 成功后返回 `204`。路径会去掉 hash 与 `utm_*`、`fbclid`、`gclid` 等跟踪参数，`/index.html` 归一为 `/`，`?t=` 这类业务参数保留。
- `exclude` 规则：每条以 `/` 开头、最多 80 字、最多 30 条；不含 `*` 时按前缀匹配（`/admin` 命中 `/admin`、`/admin/x`、`/admin?tab=1`，不命中 `/administrator`）；含 `*` 时按通配符整串匹配。

### `GET /api/stats?site=<id>&days=1|7|30|90[&fresh=1][&share=<只读分享令牌>]`

返回：`site`（含 `goal`、`labels`、`funnel`、`retention`、`cors`）、`days`、`today`、`series[]`、`range`（pv/uv/sessions/bounces/dur/hours/pages/entries/exits/refs/campaigns/devices/browsers/os/countries/events/props/newUv/returningUv，设置目标时还有 `goal`，设置漏斗时还有 `funnel`）、`prev`、`realtime`、`recent[]`、`generatedAt`。`entries` / `exits` 为入口 / 退出页面，`campaigns` 为推广渠道标签，`props` 为事件属性汇总；`newUv` / `returningUv` 为新访客与回访访客（同一自然月内、当前周期出现 ≥2 天或上一周期也出现过算回访）；`goal = { name, conversions, rate, prevConversions }`，`rate` 为百分比；`recent` 为今日最近最多 15 条页面访问 `{ t, p, r, d, b, o, c }`（不含访客哈希与 IP）；`titles` 为页面路径 → 自动采集到的页面标题（只保留仍在热门页面内的）；`journeys` 为常见路径 `[[[页面, …], 次数], …]`（最多 8 条）；`durHist` 为停留时长 5 档（10 秒内 / 10–30 秒 / 30–60 秒 / 1–3 分钟 / 3 分钟以上）的会话数，`depthHist` 为访问深度 5 档（1 / 2 / 3–5 / 6–10 / ≥11 页）的会话数；`heat` 为 7×24 矩阵（第 0 行为周一，按浏览量）；`funnel = { steps: [{ step, count, rate, drop }], entered, completed, tracked, rate, prevCompleted, sampled }`，`rate` / `drop` 为百分比，`tracked` 为含会话步骤序列的可统计访问次数（整体转化率分母，兼容升级前没有序列的旧日聚合），`sampled` 表示当日会话或页面过多、结果为抽样估算。

鉴权：`public: true` 的站点无需登录；私有站点需 `Authorization: Bearer <会话 token>`，或该站点的只读分享令牌（查询参数 `share=` 或请求头 `X-Share-Token`，无效或过期返回 401）。

跨域与限流：站点 `cors` 白名单内的 `Origin` 请求会返回 `Access-Control-Allow-Origin` 与 `Vary: Origin`；`OPTIONS /api/stats?site=<id>` 对白名单来源返回 204 及允许的方法 / 请求头（`Authorization, X-Share-Token, Content-Type`），其余来源 403。同一实例内每个 IP 每分钟最多 240 次统计读取（超出返回 429）。

### `GET /api/captcha`

返回 `{ id, svg }`：4 位数字图形验证码（SVG 不含 text 节点），5 分钟内有效；答案与过期时间签在 `id` 里，无状态校验。

### `POST /api/auth`

请求体 `{ "action": "...", ... }`：

| action | 参数 | 说明 |
| --- | --- | --- |
| `status` | — | 返回 `{ initialized }` |
| `setup` | `username, password, captchaId, captchaAnswer` | 首次初始化管理员，返回会话 token |
| `login` | `username, password, captchaId, captchaAnswer` | 账号密码 + 验证码登录，返回 7 天有效的会话 token |
| `change-password` | `oldPassword, newPassword, captchaId, captchaAnswer`（需 Bearer） | 修改密码并返回新 token，旧 token 立即失效 |

同一 IP 每分钟最多 30 次尝试；密码以 scrypt 加盐哈希保存在 `meta/auth.json`。

### `POST /api/admin`

请求头 `Authorization: Bearer <会话 token>`，请求体 `{ "action": "...", ... }`：

| action | 参数 | 说明 |
| --- | --- | --- |
| `sites.list` | — | 站点列表 |
| `sites.create` | `id, name, domains, public?, exclude?, goal?, labels?, funnel?, retention?, cors?` | 新建站点；`id` 为 2–24 位小写字母/数字/短横线；`exclude` 忽略路径；`goal` 转化目标（事件名或 `/路径`）；`labels` 页面别名（对象或 `路径 = 名称` 文本行）；`funnel` 转化漏斗（2–6 步的数组或每行一步的文本，以 `/` 开头为页面路径，其余为事件名）；`retention` 数据保留天数（0 永久，或 30–3650）；`cors` 跨域来源白名单（数组或按行 / 逗号分隔，最多 10 条） |
| `sites.update` | `id, name?, domains?, public?, tz?, exclude?, goal?, labels?, funnel?, retention?, cors?` | 修改站点；传空串 / 空对象可清除目标、别名或漏斗；`retention` / `cors` 传新值覆盖（设为 30 天以上时立即清理过期数据） |
| `sites.delete` | `id` | 删除站点并清理其明细、小时缓存、日聚合与分享令牌 |
| `shares.list` | `site` | 列出该站点的分享令牌（含过期状态） |
| `shares.create` | `site, days?, label?` | 生成分享令牌；`days` 取 0（永久）/ 7 / 30 / 90 / 365，默认 30；`label` 为备注（≤ 40 字） |
| `shares.update` | `site, token, days` | 修改分享令牌的有效期（从当前时间重新计算） |
| `shares.delete` | `site, token` | 撤销该站点的一条分享令牌 |
| `debug` | — | 返回本次请求的头部名称与 IP/地区相关头部（用于核对平台头） |

## 存储模型

```
meta/site/<id>.json                     站点配置 { id, name, domains, tz, public, exclude, goal, labels, funnel, retention, cors, createdAt, updatedAt }
meta/share/<token>.json                 只读分享令牌 { token, site, days, label, expiresAt, lastUsedAt, createdAt }
meta/auth.json                          管理员账号：用户名、scrypt 盐与哈希、自动生成的访客哈希盐
ev/<site>/<YYYY-MM-DD>/<HH>/<key>.json  事件明细（当天保留，结算后清理）
hour/<site>/<YYYY-MM-DD>/<HH>.json      过去小时的聚合缓存（当天结算后清理）
agg/<site>/<YYYY-MM-DD>.json            日聚合（最终数据，含 visitor 哈希数组、会话步骤序列、时长/深度分布与页面标题）
```

- **会话**：同一访客 30 分钟无新浏览即断开；跳出 = 只看了 1 个页面的会话；停留 = 会话末次与首次浏览时间差。
- **UV**：同一自然月内按访客哈希去重（按月加盐轮换，次月自动换新）；跨天范围 UV 为各日 visitor 集合的并集。单日最多保存 5000 个访客哈希，超出部分计入 `visitorsOverflow`（近似值）。
- **页面标题**：页面浏览上报的 `ti` 按路径记录在日聚合 `titles`（同一路径当日最后一次为准，最多 80 字）；看板页面排行按「站点别名 → 页面标题 → 原始路径」显示。
- **停留与深度分布**：按会话把停留时长分 5 档（10 秒内 / 10–30 秒 / 30–60 秒 / 1–3 分钟 / 3 分钟以上）、访问页数分 5 档（1 / 2 / 3–5 / 6–10 / ≥11 页），存进日聚合 `durHist` / `depthHist`。
- **路径与漏斗**：每个会话按出现顺序记录页面与事件步骤（连续重复只记一次，最多 16 步）；单日最多保留 4000 个会话、240 个页面与 80 个事件名。漏斗按单日聚合逐日相加，按会话内先后顺序贪心匹配，整体转化率分母为全部访问次数；合并多天做常见路径时最多保留 8000 条并跨日均匀抽样。
- **结算**：过去某天第一次被读取时，从明细聚合为日聚合并删除明细与小时缓存；当天视图由「过去小时缓存 + 当前小时明细」合并，实例内缓存 12 秒。
- **时区**：按站点 `tz`（默认 `Asia/Shanghai`）切分自然日与小时；事件时间以服务器接收时间为准。
- **最近访问**：读取时从当天原始明细取最新 15 条页面浏览（不额外存储，结算后随明细一并清理）。
- **新老访客**：按范围内各日聚合的访客哈希集合推导，回访 = 当前周期出现 ≥2 天或上一周期也出现过；同一自然月内哈希一致，跨月后重新计为新访客与范围 UV；单日超过 5000 访客时为近似值。
- **转化目标**：按合并后的页面 / 事件计数计算，转化率 = 转化次数 ÷ 访问次数；事件目标统计事件次数，页面目标统计该路径浏览量。
- **事件属性**：原始事件的 `a` 按「事件名 · 键=值」汇总进聚合 `props`（最多 40 项），看板返回前 20 项。
- **分享令牌**：`st_` + 24 位十六进制随机串，只授予单个站点的看板与 `/api/stats` 只读读取权限；可带备注、修改有效期；每次成功使用按 5 分钟节流更新 `lastUsedAt`（用于列表展示最近使用时间）；过期或撤销后立即失效；删除站点时自动清理。
- **数据保留**：`retention` 为 0 表示永久保留；设置 N 天后，早于「今天往前 N-1 天」的 `agg/`、`ev/`、`hour/` 键在下次读取统计（同实例每小时最多扫描一次）或保存站点设置时删除。

## 从零部署（控制台操作）

不用命令行，照着步骤点完即可。演示站 `#/deploy` 有界面版教程，未登录可看。

1. **准备**：腾讯云账号并开通 EdgeOne Makers（https://console.cloud.tencent.com/edgeone/makers）；CNB / Gitee / GitHub 任一账号；一个域名（建议，平台临时预览链接只有 3 小时有效期）。加速区域含中国大陆时，域名需已完成 ICP 备案。
2. **复制仓库**：打开模板仓库 https://cnb.cool/code_free/guanchao-template 点右上角「Fork」到自己命名空间（模板即正式版代码，与 `code_free/guanchao` 同步，不含示例看板与演示数据）；用 Gitee / GitHub 的在对应平台新建空仓库后导入或上传同一份代码。用 CNB 时保留根目录 `.cnb.yml`，它负责在推送后通知 Makers 重新部署。
3. **创建项目**：Makers 控制台「创建项目 → 导入 Git 仓库」，选择 Git 平台并完成授权，选中仓库与 `main` 分支。项目名任意；加速区域按域名是否备案选择；根目录 `/`；生产分支 `main`；构建命令留空。**不需要配置任何环境变量**，直接点「开始部署」。
4. **开始部署**：等 1~3 分钟，成功后点「预览」可拿到临时链接（3 小时有效）。
5. **绑定域名**：项目「域名管理 → 添加自定义域名」，按提示添加 CNAME 解析；再到 HTTPS 配置申请免费证书（自动续签）。
6. **首次打开，设置管理员**：用域名打开站点，会进入「设置管理员账号」页：填账号、密码（至少 6 位）和图形验证码即可。账号、密码和访客哈希盐都保存在你自己的站点数据里（`meta/auth.json`，密码为 scrypt 加盐哈希），不依赖任何环境变量。
7. **登录使用**：用账号密码登录后，在「站点」页新建站点（填站点名称与允许的域名）→ 按「接入指南」把统计脚本放到自己网站上。

修改密码：控制台「设置」页输入当前密码、新密码和验证码；改完后其他设备上的登录状态立即失效。

忘记密码：在 Makers 控制台删除 Blob 存储里的 `meta/auth.json`，重新打开站点即可重新设置管理员账号；已统计的数据不受影响。

## 部署（维护者命令，可选）

```bash
# 推送到 CNB 仓库 main 分支，即触发 Makers 自动部署（.cnb.yml 的 notify → EdgeOne Makers webhook）
git push origin main

# 环境变量（可选）：HASH_SALT 为访客哈希盐（不设置则用初始化时自动生成的随机盐）
# 如需修改（在已链接项目的目录中）：
edgeone makers env set HASH_SALT "<随机盐>" -e production
```

> 本项目 Provider 为 Cnb，代码托管在 CNB 仓库 `code_free/guanchao`，由 `main` 分支 push 触发的 webhook 自动部署到 EdgeOne Makers；`edgeone makers deploy` 只适用于 Upload 型项目，不要对本项目使用。

## 接入站点

```html
<script defer src="https://chao.imotao.com/t.js" data-site="站点编号"></script>
```

- 放到 `</head>` 或 `</body>` 前；`defer` 异步加载，不阻塞首屏。
- 自定义事件：`guanchao.track("复制代码")`（事件名 ≤ 40 字）；可传第二个参数附带属性：`guanchao.track("复制代码", { lang: "zh", plan: "pro" })`（最多 5 个键，键 ≤ 20 字、值 ≤ 40 字，仅字符串 / 数字 / 布尔值）。
- 转化目标、页面别名在站点表单里填写；私有看板的分享链接在右上角图标里生成与撤销，不需要改接入代码。
- 自动事件：点击站外链接记为 `外链 · 域名`；点击常见文件类型（pdf、zip、docx 等）或带 `download` 属性的链接记为 `下载 · 文件名`；不记录完整目标地址。单个链接加 `data-no-track` 可跳过，script 标签加 `data-clicks="off"` 可关闭外链与下载自动记录。
- 单页应用：脚本自动监听 `history.pushState / replaceState / popstate`，路由变化补发浏览量。
- 可选属性：`data-host="https://chao.imotao.com"` 覆盖上报地址；`data-dnt="off"` 不遵守 Do Not Track。
- 本地 `localhost`、`127.0.0.1`、`*.local`、`file://` 不上报。
- 忽略路径在站点设置里配置，命中后服务端直接丢弃；历史已记录的数据不受影响。
- 与 EdgeOne Makers 控制台「指标分析」互补：控制台看请求数、状态码、URL、Referer 与终端排行（无 UV 去重、会话与事件）；观潮看访客去重、会话、跳出、入口/退出、事件与推广渠道。

## 隐私口径

采集：页面路径（去跟踪参数）、页面标题（浏览器 `document.title`，≤ 80 字）、来源域名（站内跳转记为直接访问）、推广渠道（链接里的 utm_source / utm_medium / utm_campaign 拼成的归类标签）、由 UA 推导的设备类型 / 浏览器 / 操作系统、服务器时间、国家或地区（平台头或时区推断，仅存国家/地区码）、会话内的页面与事件步骤序列（只含路径与事件名，不含访客标识）、自定义事件名与事件属性（含自动记录的外链域名 / 下载文件名，不存完整目标地址；属性值由站长通过 `track` 主动传入，最多 5 个键值）。

不采集：Cookie、localStorage、原始 IP（仅参与当日哈希后即丢弃）、鼠标轨迹、录屏、跨站标识。

## 已知边界

- 依赖 EdgeOne Makers Cloud Functions 与 Blob；看板读取优先命中实例内缓存与日聚合，某天第一次被读取时会读取当天全部明细并结算为日聚合。
- 当天实时视图按小时缓存，跨小时边界的会话会被拆成两段（日结算时按完整明细重算，不受影响）。
- 实例内限流与实时缓存不跨实例；高并发下极少数事件可能因限流被丢弃。
- 删除站点会清理该站点的明细、小时缓存与日聚合，不可恢复。
- 推广渠道依赖链接中携带 `utm_*` 参数；升级前已结算的历史日聚合没有 `campaigns` 字段，读取时按空值兼容，不会报错。
- 最近访问依赖当天原始明细：当天结算前才有数据，跨天会清空；新老访客依赖访客哈希集合，超过去重上限（5000/天）时为近似值。
- 外链与下载自动事件计入「自定义事件」维度，事件名上限 40 字，过长会被截断。
- 转化目标基于日聚合的页面（Top 80）与事件（Top 40）计数，极长尾的目标可能显示为 0；事件属性只聚合 Top 40 个「事件名 · 键=值」并在看板显示 Top 20；升级前已结算的旧日聚合没有 `props`，读取时按空值兼容。
- 转化漏斗与常见路径来自日聚合里的会话步骤序列：升级前已结算的旧日聚合没有该序列，只统计升级后的访问；单日超过 4000 个会话或 240 个不同页面时，当日漏斗 / 路径为样本估算（接口 `funnel.sampled` 为 true）；每个会话最多记录前 16 步，漏斗按会话内先后顺序匹配，不跨会话、不跨自然日；无访问或步骤未出现时对应计数为 0。
- 页面标题来自浏览器 `document.title`，同一路径以当日最后一次上报为准，最多 80 字；旧数据与未上报标题的访问回退显示站点别名或原始路径。
- 访客标识按月轮换：同一访客跨月会被当作新访客，月初的范围 UV 与回访识别会重新开始；这是无 Cookie 方案下兼顾跨天去重与隐私的折中。
- 活跃时段热力图按站点时区的星期与小时累计浏览量，不做访客去重；停留时长与访问深度分布只统计升级后产生的新会话，旧日聚合按空值兼容。
- 分享令牌以明文存在自己的 Blob 存储里，链接等同于该站点的只读密码；泄露后在分享弹窗里撤销即可，撤销立即生效。
- 数据保留清理靠读取看板或保存设置触发，没有独立定时任务：长期无人访问的站点，过期数据会等到下一次读取或保存设置时才清理。
- 周报与异常提醒是界面侧规则计算（对比昨日 / 近 7 日、目标转化率），不发送外部通知；样本较小时不触发，避免误报。
- CORS 白名单与统计读取限流按实例生效；`*` 会允许任意网页跨域读取公开数据或已授权的分享令牌数据，请谨慎配置。
- 多管理员 / 成员权限未提供：仍是单管理员账号 + 只读分享令牌。
