# 接口与接入

观潮的全部接口由 `cloud-functions/api/` 下的云函数提供，与看板同域名；鉴权、跨域与限流规则见各接口说明。公开的数据处理说明见 [privacy.html](../privacy.html)。

## 接入站点

```html
<script defer src="https://你的观潮域名/t.js" data-site="站点编号"></script>
```

- 放到 `</head>` 或 `</body>` 前；`defer` 异步加载，不阻塞首屏。
- 自定义事件：`guanchao.track("复制代码")`（事件名 ≤ 40 字）；可传第二个参数附带属性：`guanchao.track("复制代码", { lang: "zh", plan: "pro" })`（最多 5 个键，键 ≤ 20 字、值 ≤ 40 字，仅字符串 / 数字 / 布尔值）。
- 声明式事件（不写 JS）：给任意元素加 `data-gc-event="事件名"`，点击时自动上报；`data-gc-prop-键="值"` 附带属性（最多 5 个）；带 `data-gc-event` 的元素不再重复触发外链 / 下载自动事件，`data-no-track` 可跳过。
- 转化目标、页面别名在站点表单里填写；私有看板的分享链接在右上角图标里生成与撤销，不需要改接入代码。
- 自动事件：点击站外链接记为 `外链 · 域名`；点击常见文件类型（pdf、zip、docx 等）或带 `download` 属性的链接记为 `下载 · 文件名`；不记录完整目标地址。单个链接加 `data-no-track` 可跳过，script 标签加 `data-clicks="off"` 可关闭外链与下载自动记录；表单提交自动记为 `表单提交 · 标识`（标识取 `name` / `id` / `action`），单个表单加 `data-no-track` 跳过、script 标签加 `data-forms="off"` 关闭。script 标签还可加 `data-release` / `data-environment`（如 `v1.2.3` / `production`），给脚本错误标注版本与环境。
- 单页应用：脚本自动监听 `history.pushState / replaceState / popstate`，路由变化补发浏览量。
- 可选属性：`data-host` 覆盖上报地址（默认取 `t.js` 所在域名，一般无需设置）；`data-dnt="off"` 不遵守 Do Not Track。
- 本地 `localhost`、`127.0.0.1`、`*.local`、`file://` 不上报。
- 忽略路径在站点设置里配置，命中后服务端直接丢弃；历史已记录的数据不受影响。
- 与 EdgeOne Makers 控制台「指标分析」互补：控制台看请求数、状态码、URL、Referer 与终端排行（无 UV 去重、会话与事件）；观潮看访客去重、会话、跳出、入口/退出、事件与推广渠道。

## 接口

### `POST /api/collect`

请求体（`text/plain` 或 `application/json`，≤ 4 KB）：

```json
{ "s": "tools", "k": "p", "e": "", "p": "/tool.html?t=b64-encode", "r": "https://www.baidu.com/s?wd=x", "z": "Asia/Shanghai" }
```

- `s` 站点编号；`k` 为 `p`（浏览）、`e`（自定义事件，`e` 为事件名，≤ 40 字）、`g`（内容阅读）、`v`（加载性能）、`x`（脚本错误）或 `f`（体验信号：`ft: "rage"`，`el` 为元素描述 ≤ 40 字）；`p` 页面路径；`r` 来源地址；`z` 浏览器时区（只用于推断国家/地区）；`ti` 为可选页面标题（仅 `p` 记录，去控制字符并压缩空白，≤ 80 字）；`lg` 为可选浏览器语言（仅 `p` 记录，统一转小写，如 `zh-cn`、`en-us`，≤ 16 字）；`sw` 为可选屏幕宽度像素（仅 `p` 记录，服务端只保存档位 `xs` <480 / `sm` 480–767 / `md` 768–1023 / `lg` 1024–1439 / `xl` 1440–1919 / `xxl` ≥1920）；`a` 为可选事件属性对象（仅事件，最多 5 个键，键 ≤ 20 字、值 ≤ 40 字，存进事件字段 `a`）。`q` 为站内搜索词（仅页面浏览，从 `p` 的常见搜索参数 `q / wd / keyword / keywords / kw / query / search / s` 中提取，长度 ≥ 2、≤ 40 字，存进事件字段 `q`）。`rel` / `env` 为可选的脚本版本与环境标注（仅 `x` 错误事件记录，清洗后 ≤ 20 / 16 字，来自 script 标签的 `data-release` / `data-environment`），存进事件字段 `rel` / `env`。
- 内容阅读 `k: "g"`：`sd` 为滚动深度百分比（0–100，越界截断），`ed` 为可见阅读时长秒数（0–1800，越界截断）；只用于阅读分布，不计入浏览量、会话与跳出。
- 加载性能 `k: "v"`：`ttfb`（0–60000 毫秒）、`dcl`（0–120000）、`load`（0–300000）、`lcp`（0–120000；0 或缺省表示浏览器未提供，不计入 LCP 分布与平均值）、`fcp`（0–60000；0 或缺省表示浏览器未提供，不计入 FCP 分布与平均值）、`cls`（0–100，保留 3 位小数）；只用于加载性能统计。
- 忽略路径：站点配置的 `exclude` 规则在入库前匹配规范化路径，命中的上报直接丢弃（返回 `204`，不写入）；自定义事件同样按当前页路径匹配。
- 推广渠道：服务端会从 `p` 的查询串里解析 `utm_source`、`utm_medium`、`utm_campaign`，按「来源 / 媒介 / 活动」拼成标签（每段最多 40 字、整体最多 96 字）存进事件字段 `u`，仅页面浏览记录该字段；`p` 入库前仍会去掉 `utm_*` 参数。
- 校验：站点存在、`Origin`/`Referer` 主机在站点允许域名内（支持 `*.example.com` 与 `*`）、UA 非机器人、非预取；同一 IP 每分钟最多 120 次（实例内）。访客标识为 `HMAC-SHA256(站点盐, 年月|站点编号|原始IP|User-Agent)` 前 14 位十六进制：站点盐固定（首次初始化生成，或由 `HASH_SALT` 指定），年月按站点时区切分并参与 HMAC，同月内跨天保持一致、次月自动换新；原始 IP 不落库。
- 成功后返回 `204`。路径会去掉 hash 与 `utm_*`、`fbclid`、`gclid` 等跟踪参数，`/index.html` 归一为 `/`，`?t=` 这类业务参数保留。
- `exclude` 规则：每条以 `/` 开头、最多 80 字、最多 30 条；不含 `*` 时按前缀匹配（`/admin` 命中 `/admin`、`/admin/x`、`/admin?tab=1`，不命中 `/administrator`）；含 `*` 时按通配符整串匹配。

### `GET /api/stats?site=<id>&days=1|7|30|90[&from=YYYY-MM-DD&to=YYYY-MM-DD][&cmpFrom=YYYY-MM-DD&cmpTo=YYYY-MM-DD][&fresh=1][&share=<只读分享令牌>]`

返回：`site`（含 `goal`、`goals`、`labels`、`funnel`、`retention`、`cors`、`notes`、`views`、`webhookOn`；不返回 Webhook 地址）、`days`、`from`、`to`、`cmp`、`cmpFrom`、`cmpTo`、`prevFrom`、`prevTo`、`prevDays`、`today`、`series[]`、`prevSeries[]`（上一周期逐日序列，与 `series` 按天对齐；两者每项为 `{ d, pv, uv, sessions, bounces, dur }`，`series` 另有逐日 `newUv` / `returningUv`，新访客 = 区间及上一周期内首次出现）、`range`（pv/uv/sessions/bounces/dur/hours/pages/entries/exits/pageStats/pageGroups/segments/refs/channels/campaigns/utms/devices/browsers/os/countries/languages/screens/events/props/errors/errorPages/eventDetail/pageDetail/newUv/returningUv，设置目标时还有 `goal` 与 `goals`，设置漏斗时还有 `funnel`）、`prev`、`realtime`、`recent[]`、`notes[]`、`generatedAt`。`entries` / `exits` 为入口 / 退出页面，`campaigns` 为推广渠道标签，`channels` 为流量渠道归类（`direct/search/social/paid/email/ai/referral`，按访问的入口来源计数），`props` 为事件属性汇总，`languages` 为浏览器语言分布，`screens` 为屏幕宽度档位分布（`xs/sm/md/lg/xl/xxl`）；`newUv` / `returningUv` 为新访客与回访访客（同一自然月内、当前周期出现 ≥2 天或上一周期也出现过算回访）；`goal = { name, conversions, rate, prevConversions, sources, sourceTotal, series }` 为第一个目标（兼容旧字段），`goals` 为全部目标数组（最多 5 个，字段相同；`series` 为与 `series` 按天对齐的每日转化次数；每个目标另含 `sessions` 完成会话数、`repeat` 重复转化 = 转化次数 ÷ 完成会话，以及 `breakdown` 分群转化拆解 `{ devices / browsers / os / countries / channels: [[分群, 完成会话, 该分群会话], …] }` 各最多 8 条；属性目标或升级前旧聚合的 `sessions` / `breakdown` 为 `null`；`pages` 为完成会话常经过的页面 `[[页面, 包含该页的完成会话数], …]` 最多 6 条，属性目标或旧聚合为空数组）；`pageStats` 为页面表现 `[[页面, 浏览, 访问次数, 跳出次数, 平均停留秒], …]`（按浏览量取前 20 个页面，升级前的旧聚合为空数组）；`errors` 为脚本错误 `[[错误信息, 次数], …]`（最多 20 条），`errorPages` 为错误所在页面 `[[页面, 次数], …]`（最多 12 条），`errorMeta` 为脚本错误的版本 / 环境分布 `{ release: [[版本, 次数], …], env: [[环境, 次数], …] }`（各最多 6 条，来自 `data-release` / `data-environment`）；`utms` 为推广明细 `[[来源, 媒介, 活动, 浏览量, 主要落地页], …]`（最多 20 条，由推广渠道标签拆分，主要落地页为带 utm 的会话第一次落到的页面）；`ai` 为 AI 引流 `{ pv, sources, pages }`（来自 AI 助手 / AI 搜索的浏览、来源与落地页面，没有时为 `null`）；`frust` 为体验信号 `{ rage, els, pages }`（连续快速点击次数、元素与页面，没有时为 `null`）；`visitDays` 为访客到访天数 4 档分布（1 天 / 2–3 天 / 4–7 天 / 8 天以上），`returnGaps` 为访客回访间隔 5 档分布（次日 / 2–3 天 / 4–7 天 / 8–14 天 / 15 天以上，按相邻两次到访的日期间隔计数）；`search` 为站内搜索 `{ n, terms: [[搜索词, 次数], …] }`（最多 12 条，没有搜索时为 `null`）；`segments` 增加 `detail: { channels: [[渠道, [[页面, 浏览量], …], [[事件, 次数], …]], …], devices: [[设备, …], …] }`（各分群下的热门页面 Top 10 与自定义事件 Top 8）；`pageDetail` 每项新增 `channels` / `devices`（该页按会话入口渠道 / 设备归类的浏览量 Top 4）；`pageGroups` 为页面分组 `[[分组, 浏览, 入口, 退出, 最大页面, 最大页面浏览], …]`（未配置分组规则时为空数组，未命中规则的页面归入「未分组」）；`segments` 为分群表现 `{ devices: [[设备, 浏览, 访问次数, 跳出次数, 停留秒数], …], channels: [[渠道, 浏览, 访问次数, 跳出次数, 停留秒数], …] }`；`eventDetail` 为事件分析明细（前 20 个事件）`[{ name, total, prevTotal, series, props, channels, devices, pages }]`（`series` 与 `series` 按天对齐，`props` 为该事件的属性 `{键=值, 次数}` Top 8，`channels` / `devices` / `pages` 为事件发生时的渠道 / 设备 / 常见页面 Top 4）；`pageDetail` 为页面分析明细（前 20 个页面）`[{ page, pv, sessions, bounces, avgSec, entries, exits, title, series, channels, devices, prev, next }]`（`series` 为该页每日浏览量，`prev` / `next` 为上一页 / 下一页 Top 5，来自会话步骤序列），`rate` 为百分比，`sources` 为包含该目标的会话按入口来源计数 `[[来源, 次数], …]` 最多 6 条、`sourceTotal` 为命中会话总数；`recent` 为今日最近最多 15 条页面访问 `{ t, p, r, d, b, o, c }`（不含访客哈希与 IP），统计区间不含今天时为空数组、`realtime` 为 `{ pv: 0, uv: 0, minutes: [], pages: [] }`；`realtime = { pv, uv, minutes, pages }`，`minutes` 为近 30 分钟每分钟 `{ t, pv, uv }`（30 项，最新一分钟在最后），`pages` 为近 30 分钟浏览最多的页面 `[[页面, 次数], …]` 最多 6 条；`prevHours` 仅在单日视图（`days === 1`）返回，为前一天 24 小时浏览量数组；`titles` 为页面路径 → 自动采集到的页面标题（只保留仍在热门页面内的）；`journeys` 为常见路径 `[[[页面, …], 次数], …]`（最多 8 条）；`durHist` 为停留时长 5 档（10 秒内 / 10–30 秒 / 30–60 秒 / 1–3 分钟 / 3 分钟以上）的会话数，`depthHist` 为访问深度 5 档（1 / 2 / 3–5 / 6–10 / ≥11 页）的会话数；`heat` 为 7×24 矩阵（第 0 行为周一，按浏览量）；`funnel = { steps: [{ step, count, rate, drop }], entered, completed, tracked, rate, prevCompleted, sampled, sources, sourceTotal, series, breakdown }`，`rate` / `drop` 为百分比，`tracked` 为含会话步骤序列的可统计访问次数（整体转化率分母，兼容升级前没有序列的旧日聚合），`sampled` 表示当日会话或页面过多、结果为抽样估算，`series` 为逐日完整完成次数（与 `series` 按天对齐），`sources` 为完成全部步骤的会话按入口来源计数（最多 6 条）、`sourceTotal` 为完成会话总数（升级前的旧聚合没有来源记录时为空）；`breakdown` 为按入口分群的各步拆解 `{ devices / browsers / os / countries / channels: [[分群, 第 1 步人数, …, 第 N 步人数, 该分群访问次数], …] }`（各最多 6 个分群，旧聚合为空数组）；`flows` 为页面流向 `[[from, to, count], …]`（最多 8 条，来自会话步骤序列里相邻页面）；`read = { n, avgSec, avgDepth, edHist, sdHist, pages }` 为内容阅读（`avgSec` 平均可见阅读秒数、`avgDepth` 平均滚动深度百分比、`edHist` 阅读时长 5 档、`sdHist` 滚动深度 5 档、`pages` 为页面阅读明细 `[[页面, 次数, 平均阅读秒, 平均读完%], …]` 最多 8 条），没有阅读样本时为 `null`；`perf = { n, lcp, fcp, fcpN, ttfb, dcl, load, cls, lcpHist, fcpHist, ttfbHist, clsHist, pages }` 为加载性能（`lcp` / `fcp` 单位毫秒，只统计有对应样本的加载；`cls` 为平均值保留 3 位小数；`lcpHist` / `ttfbHist` 各 5 档、`fcpHist` 4 档（1.8 / 3 / 4 秒）、`clsHist` 4 档；`pages` 为较慢页面明细 `[[页面, 次数, 平均 LCP, 平均 TTFB, LCP 样本数], …]` 最多 8 条，按平均 LCP 降序），没有性能样本时为 `null`；`retention` 仅 `days >= 30` 时计算，为 `{ weeks: 8, rows: [{ start, end, size, rates }] }`（最新队列在前，`rates[j]` 为第 j 周回访占比，未到的周不出现），不足 30 天时为 `null`；`notes` 为落在统计区间内的事件标注 `[{ d, t }, …]`；`cmp` 为是否启用了自定义对比区间，`cmpFrom` / `cmpTo` 为生效的对比区间（未启用时为空字符串），`prevFrom` / `prevTo` / `prevDays` 为实际参与对比的区间起止日期与天数（默认对比时为紧邻的前一段）；`site.views` 为保存的视图 `[{ name, days, from, to, cmpFrom, cmpTo }, …]`（`from` / `to` 成对非空表示固定区间，否则按 `days` 预设周期）。

自定义区间：同时传 `from` 与 `to`（`YYYY-MM-DD`）时按区间统计，`days` 由区间跨度决定（含首尾，1–90 天）；`to` 不能晚于站点时区的今天，区间倒置、结束晚于今天或超过 90 天时自动退回近 `days` 天；默认对比紧邻区间开始日期之前的等长区间。自定义对比区间：同时传 `cmpFrom` 与 `cmpTo`（`YYYY-MM-DD`，同样 1–90 天、`cmpTo` 不晚于今天）时，目标 / 漏斗 / 事件 / 留存等所有「上期」统计改为对比这段区间；`prevSeries` 按对比区间的结束日与当前区间对齐（对比区间较短时前面几天为 0）；单日视图对比多天区间时 `prevHours` 为按日均折算的 24 小时分布；参数不合法时忽略并退回默认对比。

鉴权：`public: true` 的站点无需登录；私有站点需 `Authorization: Bearer <会话 token>`，或该站点的只读分享令牌（查询参数 `share=` 或请求头 `X-Share-Token`，无效或过期返回 401）。

跨域与限流：站点 `cors` 白名单内的 `Origin` 请求会返回 `Access-Control-Allow-Origin` 与 `Vary: Origin`；`OPTIONS /api/stats?site=<id>` 对白名单来源返回 204 及允许的方法 / 请求头（`Authorization, X-Share-Token, Content-Type`），其余来源 403。同一实例内每个 IP 每分钟最多 240 次统计读取（超出返回 429）。

### `GET /api/captcha`

返回 `{ id, svg }`：4 位数字图形验证码（SVG 不含 text 节点），5 分钟内有效；答案与过期时间签在 `id` 里，无状态校验。

### `GET /api/badge?site=<id>&days=1|7|30&metric=uv|pv|sessions[&share=<只读分享令牌>]`

返回 `image/svg+xml` 小徽标（左侧「观潮 · 今日/近 7 天/近 30 天 + 访客/浏览/访问」，右侧数值），可直接用 `<img>` 嵌入网站页脚；`Cache-Control: public, max-age=60`，允许跨域。`public: true` 的站点直接可读；私有站点需要该站点的有效分享令牌（查询参数 `share=` 或请求头 `X-Share-Token`），否则 401。同一实例每 IP 每分钟最多 120 次（超出 429）。分享弹窗会给出可直接复制的徽标代码（私有站点自动带上最近一条有效分享令牌）。

### `GET /api/sessions?site=<id>[&share=<只读分享令牌>][&fresh=1]`

返回当天最近最多 12 个访问会话：`{ ok, today, sessions: [{ t, end, e, x, n, dur, r, d, b, o, c, u, pages }], generatedAt }`。`t` / `end` 为会话开始 / 结束时间（毫秒），`e` / `x` 为首末页面，`n` 为页面浏览数，`dur` 为停留秒数，`r` 为入口来源，`d/b/o/c` 为设备 / 浏览器 / 操作系统 / 地区，`u` 为推广渠道，`pages` 为页面序列（最多 8 个，连续重复合并），`events` 为会话内发生的自定义事件 `[[事件名, 所在页面], …]`（最多 8 个，事件时间也会顺延会话结束时间）。鉴权与 `/api/stats` 相同：公开站点免登录，私有站点需会话 token 或该站点的只读分享令牌。会话来自当天原始明细（最多读取最近 160 条页面浏览与事件，实例内缓存 15 秒）。

### `POST /api/auth`

请求体 `{ "action": "...", ... }`：

| action | 参数 | 说明 |
| --- | --- | --- |
| `status` | — | 返回 `{ initialized, totp }`（`totp` 表示是否已开启两步验证） |
| `setup` | `username, password, captchaId, captchaAnswer` | 首次初始化管理员，返回会话 token |
| `login` | `username, password, captchaId, captchaAnswer, totpCode?` | 账号密码 + 验证码登录，返回 7 天有效的会话 token；已开启两步验证时还需 `totpCode`（6 位动态码） |
| `change-password` | `oldPassword, newPassword, captchaId, captchaAnswer`（需 Bearer） | 修改密码并返回新 token，旧 token 立即失效 |
| `totp-setup` | —（需 Bearer） | 生成两步验证密钥（未开启时），返回 `{ secret, uri }`；已开启返回 409 |
| `totp-enable` | `totpCode`（需 Bearer） | 校验 6 位动态码并开启两步验证 |
| `totp-disable` | `password`（需 Bearer） | 用当前密码关闭两步验证 |

同一 IP 每分钟最多 30 次尝试；密码以 scrypt 加盐哈希保存在 `meta/auth.json`。

### `POST /api/admin`

请求头 `Authorization: Bearer <会话 token>`，请求体 `{ "action": "...", ... }`：

| action | 参数 | 说明 |
| --- | --- | --- |
| `sites.list` | — | 站点列表（含各站点 `webhook: { url, type }`，仅管理接口返回，公开接口只给 `webhookOn`） |
| `sites.create` | `id, name, domains, public?, exclude?, goal?, goals?, labels?, groups?, funnel?, retention?, cors?, notes?, webhookUrl?, webhookType?` | 新建站点；`id` 为 2–24 位小写字母/数字/短横线；`exclude` 忽略路径；`goal` / `goals` 转化目标（单个字符串，或最多 5 个的数组 / 每行一个的文本，事件名或 `/路径`；`goal` 保留为第一个目标）；`labels` 页面别名（对象或 `路径 = 名称` 文本行）；`groups` 页面分组（`[{ p, n }]` 或每行一条 `规则 = 分组名`，最多 20 条）；`funnel` 转化漏斗（2–6 步的数组或每行一步的文本，以 `/` 开头为页面路径，其余为事件名）；`retention` 数据保留天数（0 永久，或 30–3650）；`cors` 跨域来源白名单（数组或按行 / 逗号分隔，最多 10 条）；`notes` 事件标注（`[{ d, t }]` 或 `YYYY-MM-DD = 文字` 文本行，最多 20 条）；`webhookUrl` 异常提醒地址（只接受公网 `https://`，留空不启用）；`webhookType` 为 `auto`（默认）/ `wecom` / `feishu` / `dingtalk` / `json` |
| `sites.update` | `id, name?, domains?, public?, tz?, exclude?, goal?, goals?, labels?, groups?, funnel?, retention?, cors?, notes?, webhookUrl?, webhookType?` | 修改站点；传空串 / 空数组可清除目标、别名或漏斗；`goals` 传新值覆盖（`goal` 仍可用，会同步成单目标）；`retention` / `cors` 传新值覆盖（设为 30 天以上时立即清理过期数据）；`notes` 传新值覆盖；`webhookUrl` 传空串关闭提醒，`webhookType` 单独传可改推送类型 |
| `sites.clear` | `id` | 清空站点统计数据（明细、小时缓存、日聚合与提醒去重记录），保留站点配置与只读分享令牌；返回 `removed: { events, hours, days }` |
| `sites.delete` | `id` | 删除站点并清理其明细、小时缓存、日聚合、分享令牌与提醒去重记录 |
| `hook.test` | `site, url, type?, name?` | 用当前填写的地址与类型立刻发送一条测试消息，返回 `{ ok, type, status }`；地址不合法 400，目标返回错误或超时 502 |
| `hook.report` | `site, title?, text` | 把周报 / 月报文字推送到站点已配置的 Webhook（企业微信 / 飞书 / 钉钉 / 通用 JSON）；未配置 Webhook 或内容为空 400，目标失败 502 |
| `backup.export` | — | 导出全部站点配置与只读分享令牌：`{ ok, data: { version, exportedAt, sites[], shares[] } }`（不含统计数据与管理员账号） |
| `backup.import` | `data`（备份对象或 JSON 字符串） | 导入站点配置与分享令牌：同编号站点覆盖、分享令牌按 token 写入；非法条目跳过并返回 `{ sites, shares, skipped }`；备份里没有的站点不删除 |
| `shares.list` | `site` | 列出该站点的分享令牌（含过期状态） |
| `shares.create` | `site, days?, label?` | 生成分享令牌；`days` 取 0（永久）/ 7 / 30 / 90 / 365，默认 30；`label` 为备注（≤ 40 字） |
| `shares.update` | `site, token, days` | 修改分享令牌的有效期（从当前时间重新计算） |
| `shares.delete` | `site, token` | 撤销该站点的一条分享令牌 |
| `debug` | — | 返回本次请求的头部名称与 IP/地区相关头部（用于核对平台头） |

