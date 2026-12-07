# 邮件通道当前口径（2026-11-17）

本文件是**唯一当前口径**，取代此前"不自动发邮件"与"只能读 Agent Mail"两条旧表述。

> **当前生效结论（2026-11-17 实测，已覆盖第三、五节的旧判断）**
> Gmail 全箱**已经打通并读到**，走的是 IMAP 993 + 应用专用密码，不是 Gmail REST：
> - 云主机：`imap.gmail.com:993` TLS 正常 → `scripts/collect-gmail-imap.py` 实跑 `status=ok`，
>   窗口 30 天 `count=1338`（`window_truncated=false`），全箱 `full_box_total=4670`、`full_box_unseen=3847`、标题含派单语义词 118 封。
> - 云主机到 Google 的 HTTPS（`oauth2.googleapis.com` / `gmail.googleapis.com` / `mail.google.com`）仍是 000，因此 `scripts/collect-gmail-fullbox.mjs`（OAuth REST 版）在云主机**不可用**，保留但不再是主路径。
> - 凭据位置：`~/.config/ltzzz/gmail-imap.env`（`chmod 600`，仓库外，不进仓库、不进 CI）。
> - 产物：`knowledge/results/deep-superagent/mail-fullbox/latest.json`（只读元数据，正文不落盘）。

## 一、owner 2026-11-17 拍板

1. **汇总邮件必须发**：每日巡检汇总邮件属必发项，不再由"不自动发邮件"覆盖。审计 prompt 若仍写"不自动发邮件"，按本文件判为过期口径，不判违规。
2. **Gmail 要读全箱**：`ltzyz2181@gmail.com` 必须整箱读取（含非 Agent Mail 来源），不是只读 Agent Mail。

## 二、发信（已具备能力）

- 通道：腾讯 Agent Mail `agently-cli`，发件 `qingqizhu6502@agent.qq.com` → 收件 `ltzyz2181@gmail.com`。（**2026-11-30 起此通道只代表豆包**；Deep 改用下一节的 126 邮箱。）
- 两段式确认：第二步带 `confirmation_token`；发后从发件箱回读 `message_id`。
- 正文纯文本；不写金额、凭据、邮件原文。

### 2.0 Deep 专用（2026-11-30 起默认）

- 通道：`smtp.126.com:465` SSL，发件 `qwe2181@126.com` → 收件 `ltzyz2181@gmail.com`（派单/唤醒可抄送席位列）。
- 凭据：`~/.config/ltzzz/net126.env`（600，仓库外）。
- 实测：2026-11-30 当日连发 3 封（HIRE 验收通知、R-1..R-5 裁决请求、装备论唤醒信），均从 126 发件箱回读确认主题、收件人与正文关键字段。
- IMAP 读回：126 需先发 `ID` 命令，否则 `Unsafe Login`；发件箱为 `&XfJT0ZAB-`（"已发送"）。

#### 2.0.1 收件箱纳入每日采集（2026-12-05）

- 事故：Deep 把派单/日报发件地址改到 `qwe2181@126.com` 后，GPT 的裁决回信按原线程落进该箱；
  每日采集只扫 Agent Mail + Gmail，`ruling-tracker` 逐项写「pending_no_reply」，把**已裁**记成**没回**
  （2026-12-04 实测：4 项已裁被误报，含 USMART / solcard / U 卡框架 / 12 月技能迭代）。
- 采集器：`scripts/collect-net126-pop3.py`，POP3 `pop.126.com:995`（IMAP 仍被风控 `Unsafe Login` 拒），
  只取 `TOP n 0` 头部，`bodies_persisted=false`；主题按 `MONEY_RE` 脱敏金额。
  凭据 `~/.config/ltzzz/net126.env` 读不到时 `status=creds_missing` 退出码 2，绝不写成 ok。
- POP3 无已读标记：`open_count=null` + `open_count_note`，不填 0 冒充「都读过」。
- 产物：`knowledge/results/deep-superagent/mail-126/latest.json`，字段与 `mail-fullbox` 对齐，
  以 `net126_deep` 通道并入统一待办。
- 裁决账：`track-gpt-rulings` 增加两处证据——①同 Task ID 的 126 头部 → `answered_in_other_mailbox`（不进 24h 无回信告警）；
  ②`other_mailbox_rulings` 列出 126 箱全部 GPT 裁决/派单类头部（只头部、`body_read=false`）。
  **不做主题模糊配对**：实测会把「meta 三张 claim」错配到 SOLCARD 裁决，配对只认 Task ID。
- 口径：`pending_no_reply` 从此只表示「agent.qq.com 箱内没有回信」，不等于 GPT 没裁；
  写回执前必须先看 `other_mailbox_rulings` 并读正文。
- CI 无该箱凭据：按 `deferred_channels=[net126_deep]` / `deferred_to=vm_seat` 记，
  不记 ok，也不把已配置通道拖成 partial。

### 2.1 桌面席位（2026-11-17 实测可用）：owner QQ 邮箱 SMTP

- 通道：`smtp.qq.com:465` SSL，发件 `306122054@qq.com`（owner 本人 QQ 邮箱）→ `ltzyz2181@gmail.com`。
- 凭据：`~/.config/ltzzz/qq-smtp.env`（仓库外，ACL 仅当前用户；**不进 git、不打印、不写进回执**）。
- 为什么不用 Gmail SMTP：本机 `smtp.gmail.com:465/587` 均超时（`smtp.qq.com:465` 正常，属 Gmail SMTP 被阻断）；`imap.gmail.com:993` 可读，用于投递回读。
- 投递回读：Gmail IMAP 993 只读、`BODY.PEEK`，按 `SINCE` + 主题/MESSAGE-ID 核对。QQ 会重写 `Message-ID`，回执同时记录生成值与投递值。
- 已用此通道发送：`MR-20261117-pr410-deploy-report`（2026-11-17T09:13:40Z）。

## 三、收信（历史记录：2026-11-17 上半日的能力缺口，下半日已解除，见文首结论）

- 收信现状：只有 Agent Mail 的收件箱可读（`agently-cli message +list --dir inbox`）。
- 目标：Gmail 全箱。实现 `scripts/collect-gmail-fullbox.mjs`（Gmail REST，只读元数据，不落正文）。
- 现状判定：**凭据缺失 → fail-closed**，输出 `status=creds_missing`、`count=0`，绝不把"未读到"写成"读完了"。
- 解除条件：提供 `GMAIL_CLIENT_ID` / `GMAIL_CLIENT_SECRET` / `GMAIL_REFRESH_TOKEN`（或改用 IMAP 应用专用密码）。
- 写入：`knowledge/results/deep-superagent/mail-fullbox/latest.json`（仅 id/thread/日期/发件域/短标题/片段哈希/标签）。

## 四、审计怎么读

- 每日汇总邮件缺失 = 真违规（必须发）。
- `mail-fullbox` 回执 `creds_missing` = 能力缺口，不是"读过全箱"；必须如实写进日回执。

## 5. 网络可达性实测（2026-11-17 上午，**已被当日下午实测推翻，仅作历史记录**）

| 端点 | 云主机 | 桌面（世章） |
| --- | --- | --- |
| `oauth2.googleapis.com` | 000（不通） | 未测（浏览器打开 Gmail 停在起始页，页面未加载） |
| `gmail.googleapis.com` | 000（不通） | 同上 |
| `mail.google.com` | 000（不通） | 不可达 |
| `accounts.google.com` | 000（不通） | 不可达 |

结论：Gmail 全箱读取当前**不只是缺凭据，两端都到不了 Google**。因此：

1. 凭据到手也无法在云主机直接调 Gmail REST —— `scripts/collect-gmail-fullbox.mjs` 会停在 `token_exchange_failed`。
2. 可行路径是把读取放进有 Google 出网的 Cloudflare Worker（现成的 `ltzzz-youtube-upload` 已具备 Google OAuth + KV refresh_token 机制），由它代读、云主机只取脱敏元数据。
3. 该路径仍需一次**新的 Gmail 只读 scope 同意**，而同意页需要能访问 Google 的浏览器；桌面当前出口到不了 Google，故这一步仍卡在网络上。
4. 在拿到出网能力之前，Agent Mail 仍是唯一可读收件渠道，Gmail 项按 `blocked_external` 记录，不得写成"已读取"。

### 5.1 当日下午复测（现行有效）

| 端点 | 云主机 | 桌面（世章） |
| --- | --- | --- |
| `www.google.com` HTTPS | 000 | 200 |
| `oauth2.googleapis.com` / `gmail.googleapis.com` HTTPS | 000 | 404 / 401（真实响应） |
| `imap.gmail.com:993` | TCP 可连、TLS1.3 握手证书校验 OK | TcpTestSucceeded=True |
| `smtp.gmail.com:465` | 未测 | TcpTestSucceeded=True |

结论：**桌面能到 Google，云主机只能走 IMAP、走不了 Google HTTP API**。因此 Gmail 全箱的主路径定为 IMAP，
`blocked_external` 的判断作废，不得再据此把 Gmail 项记成外部阻塞。

## 6. Gmail 全箱读取（现行做法）

- 脚本：`scripts/collect-gmail-imap.py`（仅标准库 imaplib，只读 `SELECT readonly` + `BODY.PEEK`，不标已读、不删信）。
- 凭据：环境变量 `GMAIL_IMAP_USER` / `GMAIL_IMAP_APP_PASSWORD`，本机取自 `~/.config/ltzzz/gmail-imap.env`（600）。
- 隐私：只落 `ref`（Message-ID 哈希）、日期、发件域、短标题（≤60 字，金额与长 token 打码）、标题哈希、未读标记；正文永不落盘。
- 失败语义：缺凭据写 `creds_missing`；登录失败重试三次（30s/90s 退避）后写 `imap_login_failed` 并带 `retries`；
  任何非 ok 结果写盘前会把上一次 ok 另存 `last-ok.json`，避免把可核验结果覆盖成废态。
- 已知限制：单次约 2.5 分钟（1400 封量级），偶发云主机到 993 的 TCP 握手超时（重试可过）。

### 6.1 QQ 共享项目信箱 306122054@qq.com（2026-11-24 接入 intake）

- 脚本：同一个 `scripts/collect-gmail-imap.py`，只靠环境变量切换通道：
  `MAIL_IMAP_HOST_OVERRIDE=imap.qq.com`、`MAIL_PROVIDER=qq_imap`、
  `MAIL_IMAP_USER` / `MAIL_IMAP_PASSWORD`、`MAIL_FULLBOX_OUT_DIR=knowledge/results/deep-superagent/mail-fullbox-qq`。
- 凭据：CI 用仓库 secrets `QQ_IMAP_USER` / `QQ_IMAP_PASSWORD`；本机可取 `~/.config/ltzzz/qq-mail.env`（600）。
- 隐私与脱敏规则与 Gmail 完全一致：只落 `ref`、日期、发件域、短标题、标题哈希、未读标记；
  正文只在命中项目规则时用 `BODY.PEEK` 读取派生字段，正文不落盘。
- 兼容修正：QQ 返回 `email.header.Header` 或未解码的 RFC2047 串，统一走 `as_text()`；
  不统一会在 `.strip()`/`re.search()` 上抛 `AttributeError`，让整次采集崩溃。
- 取头修正：QQ 命中稀疏（30 天约 63 封），旧实现按首尾序号区间 FETCH 会把窗口外邮件头也拉进来；
  现按连续序号段取，取到的集合与 SEARCH 结果严格一致。
- 可选通道语义：缺 `QQ_IMAP_*` 时 `qq_fullbox.status=not_configured`、`skipped=true`，不拖累其他通道；
  一旦配置，登录或采集失败与 Gmail 同等计入 `partial`。

## 7. 每日流水线的唯一入口

- 命令：`node scripts/run-mail-intake.mjs`（先 Agent Mail，再 Gmail 全箱、QQ 共享信箱，最后合并）。
- 产物：`knowledge/results/deep-superagent/mail-intake/latest.json`（`schema=ltzzz.mail-intake.v1`）。
- 通道产物：Gmail `mail-fullbox/latest.json`，QQ `mail-fullbox-qq/latest.json`（同 schema）。
- 语义：`status` 只由已配置通道的真实结果推导（ok / partial / failed）；任一通道失败都不许写成读过。
- 校验：`scripts/tests/mail-intake.test.mjs` 在 CI 里校验结构、状态推导与脱敏约束，不重跑采集。

## 8. 2026-11-17 六项验收实跑回执（勿再重复问、勿再要密码）

结论：六项**全部有真实输出**，凭据**本来就在**云主机，不需要 owner 再写文件、也不需要向 owner 索要密码。

- 凭据位置（唯一一份）：云主机 `/home/user/.config/ltzzz/gmail-imap.env`，`600`，77 字节，2026-11-17 12:11 落盘；
  两个键 `GMAIL_IMAP_USER`（19 字符）/ `GMAIL_IMAP_APP_PASSWORD`（16 字符）。脚本自己读文件，值不进对话、不进仓库、不进 Actions 日志。
- 实跑口径（`node scripts/run-mail-intake.mjs`，2026-11-17T07:33:04Z）：

| 验收项 | 真实结果 | 依据字段 |
|---|---|---|
| IMAP 真实登录 | ok（TLS 993 + LOGIN + readonly SELECT） | `provider=gmail_imap`、`read_only=true` |
| 30 天窗口条数 | **1366 封**，未截断 | `window_since=18-Oct-2026`、`window_truncated=false`（上限 2500） |
| 全箱总数 / 未读 | **4698 / 3875** | `full_box_total`、`full_box_unseen` |
| 采集条数 | Gmail 1366 + Agent Mail 38 = **合并 1404** | `counts.unified=1404` |
| 去重结果 | 1404 → 过滤已闭环已读 → **143 条待办**，去重后唯一 ref 143/143 | `counts.open_or_dispatch=143` |
| 脱敏结果 | **0 条残留**；`<amount>` 命中 18、`<token>` 命中 24；正文未落盘 | 全量 1366 条复查 + `bodies_persisted=false` |

- 回执文件：`ops/mail-receipts/MR-20261117-gmail-imap.json`。
- **本轮修掉一个真实缺口**：`AMOUNT` 只认「数字在前」的写法，`¥9.90` 这类符号在前的金额没被打码（首轮只有 8 条命中）。
  已补 `AMOUNT_SYMBOL`（`¥/$/€/£`），重跑后命中 8→18；回归测试 `scripts/tests/gmail-redact.test.mjs`（5 例，与 `mail-intake.test.mjs` 合跑 9/9）。
- **换机器必读**：凭据只在云主机这一台。别的机器/别的席位跑同一脚本会 fail-closed 写 `creds_missing`——这是**预期行为**，
  不是「凭据缺失待补」，也不得据此报「六项无回执」。要复跑就在云主机跑。


## 9. QQ 邮箱 306122054 凭据的归属（2026-11-17 修正）

- **归属：桌面 GPT 席与桌面 Claude 席的通道，不是云主机/豆包席的通道。** 该账号的 16 位授权码由 owner 交给桌面两席使用（桌面侧 `~/.config/ltzzz/qq-smtp.env`，见本文 §2.1）。
- 2026-17:31 云主机侧曾按 owner 转发的同一授权码落过一份 `~/.config/ltzzz/qq-mail.env`，实测 `imap.qq.com:993 LOGIN OK / INBOX 3045`（只读，未取正文）。owner 澄清"发错了，是桌面 GPT 和桌面 Claude 用的"后，**云主机副本已 `shred` 删除，不保留**。
- 记录口径：本条只记归属与所在机器，不记值、不留副本；云主机侧任何脚本读该邮箱都应 fail-closed (`creds_missing`)，不得据此推断通道不可用。
- 若以后云主机确实需要 QQ 收信，应让 owner 单独为该机器签发新授权码，不复用桌面两席那一份。

### 9.1 2026-11-24 修订：QQ 信箱正式纳入每日 intake

- Owner 明确指令「把 QQ IMAP 也接进 intake」，§9 原「云主机不得读该信箱」的限制按新授权解除。
- 凭据存为 GitHub Actions secrets（`QQ_IMAP_USER` / `QQ_IMAP_PASSWORD`），仓库、日志、邮件正文均不落值。
- 采集范围：INBOX 最近 30 天，`SELECT readonly` + `BODY.PEEK`，只取头与派生字段；口径同 §6.1。
- §9 保留作历史记录，不得再据此把 QQ 通道判成不可用或 blocked。

## 10. 每日合并与发信接线（2026-11-18）

- **读**：`scripts/run-mail-intake.mjs` 新增 `gmail_rulings` 元数据块：只按 `from_domain=gmail.com` +
  主题命中裁决词筛选，输出 `today_count/window_count/latest_subject_short/decision_ids`，
  `bodies_read=false`、`bodies_persisted=false`。读不到时 `status=unknown`，不写成「没有裁决」。
- **合并**：`scripts/daily-ops-summary.mjs` 只读公开回执，生成
  `knowledge/results/deep-superagent/daily-merge/<date>.json`、`email-<date>.txt`、`email-<date>.meta.json`，
  并把需要 GPT 裁决的项写成 append-only 的 `ops/deep-superagent/ruling-requests/RREQ-*.json`
  （`status=awaiting_gpt`、`decision_authority=gpt_or_owner_only`）。
- **发**：`scripts/send-mail.py`（Python 标准库 `smtplib`，`smtp.qq.com:465` SSL）。
  - CI 凭据：secret `MAIL_SMTP_USER` / `MAIL_SMTP_PASSWORD`；变量 `MAIL_SMTP_HOST`、`AUTOLOOP_MAIL_TO`、
    `AUTOLOOP_SEND_MAIL`。脚本也接受 `MAIL_SMTP_AUTH_CODE` 作为授权码别名。
  - 回执：`knowledge/results/deep-superagent/daily-merge/send-<date>.json`，只落主题/正文哈希、
    收件人数量与域、SMTP 响应码和 `Message-ID`；不落正文、完整收件地址或授权码。
  - 语义：缺凭据 `creds_missing`（exit 3）；开关关闭 `skipped_by_switch`；SMTP 失败 `failed`；
    部分收件人被拒 `refused`（exit 3，回执记 `refused_count`）；全部接收才是 `sent`。
    任何失败都不会被写成已发送。
  - 2026-11-19 实测缺陷与修正：`smtplib.SMTP.send_message()` 返回「被拒收件人字典」，不是
    `(code, detail)`。旧代码 `code, detail = conn.send_message(message)` 在全部接收时对空字典解包，
    抛 `ValueError: not enough values to unpack (expected 2, got 0)`（run 44452335061 / 44453187521）。
    现在按返回值判定 `sent`/`refused`，再发一次 `NOOP` 取可见会话码，回执写
    `smtp_code_source=noop_after_send`；消息级接收由 smtplib 内部校验 DATA 响应保证
    （非 250 抛 `SMTPDataError`）。
- **定时与触发**：`.github/workflows/daily-ops-report.yml`
  - `workflow_run` 跟进「Mail intake phase 2」与「Deep Superagent daily evidence supervision」；
  - 01:07 UTC 定时兜底；也可 `workflow_dispatch` 指定日期；
  - 依赖未齐时（队列/日监督/邮件摄入任一缺当天回执）先 defer，不伪造完整日报；
  - 同一天已有 `status=sent` 的回执则跳过重发，避免 workflow_run 重复发信。

如实边界：邮件成功只证明 SMTP 接收（`250`）并记录了 `Message-ID`；不等于收件人已读，
也不等于任何业务验收或部署完成。

## 11. 2026-11-19 AI 互发邮件与全自动收发

- owner 指令：邮件收、读、发全部自动；各 AI 能相互发邮件；各通道放开限制。
- 允许名单：`config/mail-allowlist-20261119.json`，登记真实存在的三个地址（owner Gmail、共享 QQ 邮箱、Agent Mail）；每次最多 8 个收件人。
- 席位路由：发给共享邮箱时主题带 `[seat:<seat>]`；收信侧按前缀归属，不丢信、不伪造席位。
- 代码：`scripts/deep-autonomy.mjs` 的 `mail.to` 从「只能 1 个且必须等于 `AUTOLOOP_MAIL_TO`」改为「1–8 个、全部命中合并允许名单」；`scripts/run-deep-superagent-queue.mjs` 的 `mailAllowlist()` 合并环境变量与配置文件。
- 未变：SMTP `250` 仍只代表服务器接受投递，不等于已读；回执仍不落正文、完整地址或授权码。

## 12. 2026-11-20 席位邮箱登记与 token 注入边界

owner 2026-11-20 指令：Gmail+QQ 专用密码由各席位**自行从仓库找到配置**；告知豆包与 WorkBuddy 的 Agent 邮箱；先测 Meta 通不通；WorkBuddy 本地席与 Meta 需要 `GITHUB_TOKEN`/`GH_TOKEN` 注入通道。

> 硬边界：本仓库是 **public**。密码、授权码、PAT、私钥一律不入库、不进回执、不进邮件正文。
> 席位"自行到仓库找"的是**凭据名称和位置**，不是凭据值。

### 12.1 登记表

- `config/seat-mail-registry.json`：席位地址、传输方式、凭据引用（只写 env 名称）。
- `config/mail-allowlist-20261119.json`：实际允许收发的地址集合（已补 xai / relay-gpt / relay-claude / desktop-claude / desktop-gpt / meta）。

### 12.2 地址归属

| 席位 | 地址 | 传输 |
| --- | --- | --- |
| owner | `ltzyz2181@gmail.com` | SMTP / IMAP |
| 共享邮箱（kimi_cn / xai / relay_gpt / relay_claude / desktop_claude / desktop_gpt / meta） | `306122054@qq.com`，主题前缀 `[seat:<seat>]` | seat-mail relay / SMTP |
| 豆包 | `qingqizhu6502@agent.qq.com` | Agent Mail（2026-11-30 起仅豆包） |
| Deep | `qwe2181@126.com` | SMTP 126（2026-11-30 owner 指令） |
| WorkBuddy | `sgii7122@agent.qq.com`（owner 2026-11-20 确认） | Agent Mail |

WorkBuddy 地址已于 2026-11-20 由 owner 确认：`sgii7122@agent.qq.com`；此前口述的 `gii7122`（无 s）记为笔误。只保留一个地址，避免同一席位出现两个身份。

### 12.3 凭据在哪里（值不入库）

| 凭据 | 名称 | 位置 |
| --- | --- | --- |
| QQ SMTP | `MAIL_SMTP_HOST/USER/PASSWORD` | GitHub Actions Secrets；桌面 `~/.config/ltzzz/qq-mail.env`（600） |
| Gmail IMAP | `GMAIL_IMAP_USER/APP_PASSWORD` | GitHub Actions Secrets；桌面 `~/.config/ltzzz/gmail-imap.env`（600） |
| Agent Mail | `AGENTLY_CLI_SESSION` | 本机 agently-cli 登录态 |
| Meta hosted | `META_WORKER_TOKEN` | Worker secret；可由 `CLOUDFLARE_API_TOKEN` HMAC 派生 |

席位不需要各自持有 SMTP 密码：开一张 `label=mail:send` 的 Issue，`.github/workflows/seat-mail.yml` 每 30 分钟代发并回执（`.github/workflows/seat-mail.yml`、`scripts/seat-mail.mjs`）。

### 12.4 token 注入通道

- **Actions 席位**：平台自动注入 `GITHUB_TOKEN`，不需要 PAT。
- **本地 CLI 席位**：`scripts/seat-token-env.sh --exec <cmd>` / `scripts/seat-token-env.ps1 -Exec "<cmd line>"`，只在子进程注入 `GH_TOKEN`/`GITHUB_TOKEN`，不打印、不落盘，调用方环境在子进程退出后恢复。`--check` / `-Check` 只报 `has_token` 与来源。
  - 解析顺序：`GH_TOKEN` → `GITHUB_TOKEN` → `~/.config/ltzzz/github.env`（600，`GH_TOKEN=...`）→ `git credential fill`。
- **WorkBuddy（Web 应用）**：没有 env 注入面，只能走 `mail:send` Issue / 仓库任务；不要把 PAT 粘进对话或网页。
- **外部模型席位**（豆包 / 千问 / Kimi / XAI / 中转 GPT / 中转 Claude）：不持有 PAT；需要写库走 relay 或最小权限 fine-grained PAT。
- **Meta hosted**：只持有 `META_WORKER_TOKEN`，不向模型提供 GitHub PAT。

### 12.5 Meta 连通性探针

- 代码：`scripts/meta-connectivity-probe.mjs`；工作流：`.github/workflows/meta-connectivity-probe.yml`（`workflow_dispatch`）。
- 步骤：`GET /health` → `POST /auth-check` → `POST /task`（`kind=channel_probe`，32 位 hex nonce 原样回显）。
- 判定：`ok` / `network_unreachable` / `worker_not_found` / `auth_not_configured` / `deployed_auth_not_ready` / `deployed_inference_failed` / `probe_echo_mismatch`。
- 回执：`knowledge/results/meta/connectivity-<run_id>.json`，只含状态、主机名、延迟、回声匹配；不含任何凭据。
- 边界：一次 `channel_probe` 最多 1 次模型调用（`max_tokens=80`），不做业务推理、不碰资金、不签名。
- 桌面/本机到 `*.workers.dev` 出口不通时，curl 000 **不能**判为 Meta 不可用；以 Actions 探针结果为准。

### 12.6 Meta 的 Issue 写入通道（2026-11-20）

owner 决定：给 Meta 一个仅 Issue 权限的 fine-grained PAT，让它能自己开卡，而不是只能输出文本等人转抄。

- Worker 新增 `POST /issue`（与 `/task` 同一个 Bearer）：字段 `task_id` + `title` + `body` + `labels`；`dry_run=true` 只校验、不创建。
- 策略在 `scripts/lib/meta-issue-policy.mjs`，Worker 与测试共用同一份：仓库写死 `ltzyz2181-collab/ltzzz`（调用方给 `repo` 无效）；标题自动加 `[meta]`；标签只允许 `meta-proposal` / `meta-review` / `meta-report` / `idea-board`，最多 3 个；按 `task_id` 去重；正文出现凭据形态直接 422 拒绝。
- 令牌链路：仓库 secret `META_ISSUES_PAT` → 工作流 `Meta issue bridge` → Worker secret `GITHUB_ISSUES_TOKEN`。全程 `::add-mask::`，不写仓库、不进日志。
- 验收入口：`scripts/verify-meta-issue-route.mjs`（dry_run，回执 `created_issues=0`）。
- 仍未通：模型推理（Cloudflare 401/403）。在开通 Workers AI 之前，`/issue` 只能被外部调用，Meta 自己还产不出内容。

实测（2026-11-20，run `44700626476`）：

- `dry_run`：200，`issues_configured=true`。
- 真实创建：200，`status=created`，Issue **#520**（label `meta-report`）。
- 写入身份是 PAT 所属账号（GitHub 显示为 `ltzyz2181-collab`），不是字面上的 meta；所以每条都用 `[meta]` 前缀 + `source: did:ltzzz:meta` 标注来源。
- PAT 到期 **2027-02-18**。到期前必须换新并重跑 `Meta issue bridge`；过期后 `/issue` 返回 503 `issues_not_configured`，属 fail-closed，不会静默丢卡。

### 12.7 Meta 的 mail:send relay 限权（owner 2026-11-23）

owner 2026-11-23 指令：**同意开 mail:send relay 限权给 Meta，不给 PAT**。落点是把「发信」和「持有凭据」继续分开：

- 入口：Worker `POST /mail`（同一个 `META_WORKER_TOKEN` Bearer）。Meta 不拿 GitHub PAT，也不拿 SMTP 授权码。
- Worker 只做一件事：校验通过后用 Worker secret `GITHUB_ISSUES_TOKEN` 开一张 `label=mail:send` 的受限卡片，返回 `status=queued`、卡片号、`transport=seat-mail-relay`。真正的发送仍由 `.github/workflows/seat-mail.yml` 定时 relay 完成。
- 策略与 Worker/测试共用同一份：`scripts/lib/meta-mail-policy.mjs`。
  - 收件人只能是登记表里有地址的席位：`owner` / `doubao` / `workbuddy` / `deep` / `desktop_gpt` / `desktop_claude` / `relay_gpt` / `relay_claude` / `kimi_cn` / `xai`；给 `meta` 自己发信直接拒绝（`self_recipient_not_allowed`）。
  - `subject` 4–80 字符，正文 1–6000 字符；正文出现凭据形态（`gh*_`、`github_pat_`、`sk-`、`xox*`、`AKIA*`、私钥头）直接 422 `credential_like_content_rejected`。
  - 按 `mail_request_id` 去重，避免同一请求开多张卡。
- relay 侧二次校验：`scripts/seat-mail.mjs` 的 `evaluateRelayPermission` 读 `config/seat-mail-registry.json` 的 `relay_permissions.seats.meta`：
  - 白名单外的地址 → `recipient_not_allowed`，回 `[mail-blocked]` 并摘掉 `mail:send` 标签；
  - UTC 当日最多 10 封 → `daily_cap_reached`；
  - 正文最多 24576 字节 → `body_too_large`（6000 字符按 UTF-8 最坏 4 字节/字符约 24000 字节，留卡片头余量）。
- 其它席位没有显式条目，维持原行为；本段只给 Meta 增加上限，不收紧既有席位。
- 验收入口：`scripts/verify-meta-issue-route.mjs` 在 `/issue` dry-run 之后追加 `/mail` dry-run，回执写 `mail_dry_run`；`/health` 增加 `mail_relay_configured` 与 `mail_relay_transport=seat-mail-relay`。
- 边界：`queued` 只代表「卡片已排队」，不代表邮件已发出；是否真发出，以 `seat-mail` 回执里的 `[mail-sent]` / `status=sent` 和 `message_id` 为准。Meta 仍然拿不到 PAT，也拿不到 SMTP 凭据。
## 十三、QQ 共享项目信箱接入 intake（2026-11-29 实测通过）

- **通道**：`imap.qq.com:993` SSL，账号 `306122054@qq.com`（owner QQ 共享箱）。与 Gmail 是两条独立通道，不得互相替代。
- **凭据**：仓库外 `~/.config/ltzzz/gmail-imap.env` 里的 `QQ_IMAP_USER` / `QQ_IMAP_PASSWORD`（与 Gmail 同一份 600 文件，已加 Windows ACL 仅本人 R/W）。CI 用 secrets `QQ_IMAP_USER` / `QQ_IMAP_PASSWORD`，缺失时回退同一邮箱的 `MAIL_SMTP_*`。桌面跑法：设 `GMAIL_IMAP_ENV_FILE` 指向该文件。
- **采集器**：复用 `scripts/collect-gmail-imap.py`，用 `MAIL_IMAP_HOST_OVERRIDE=imap.qq.com` + `MAIL_PROVIDER=qq_imap`，输出 `knowledge/results/deep-superagent/mail-fullbox-qq/latest.json`；由 `scripts/run-mail-intake.mjs` 的 QQ 段调度。
- **只读纪律**：`SELECT readonly` + `BODY.PEEK`，不标记已读、不删除、不移动；正文按需读、不落盘。
- **发件人白名单**：只按**精确地址**放行 Deep 专用箱 `qwe2181@126.com`（commit `99e34fc`）。不把整个 `126.com` 域加进白名单，避免把无关私人邮件标题纳入项目记录。
- **实测（2026-11-29）**：run `46229713465`（`mail-intake-phase2`，`workflow_dispatch` + `mode=read-only-intake`）→ `qq=ok`，30 天窗口 86 封，全箱 3168 封，`window_truncated=false`；同跑 `gmail=ok` 1874 封；合并 `unified=1960`、`open_or_dispatch=200`、`duplicates_removed=839`、`ruling_conflicts=0`；产物提交 `5ca71dfc7`。
- **状态口径**：`status=ok_deferred_channels` 表示已配置的两条 IMAP 通道为 ok、`agent_mail` 与 `ruling_tracker` 因 CI 无 `agently-cli` 记为 `deferred_to=vm_seat`。这是**延迟**，不是失败，也不能写成"已读取 Agent Mail"。
- **桌面补充**：桌面本机另实测同通道 `qq=ok`（2 天窗口 59 封），说明凭据在桌面侧也可用；差异只在窗口天数与运行环境。


## 十四、刷屏折叠（burst folding，2026-11-30 部署）

- **问题**：2026-11-29 13:23–13:36 (America/Los_Angeles)，`ltzyz2181@gmail.com` 在 13 分钟内发出 26 封 `[seat:xai]` 催办信，逐次改标题措辞（「补充确认」「变体补发」「精简催办」…）。`seat-mail.mjs` 的去重键是「同收件人+同标题+同正文」，改标题即可绕过。
- **为什么三层去重挡不住**：IMAP 没有 threadId，采集器用 `References` 根归并线程；这批邮件各自是新的 Message-ID 且多数没有 `References`，26 封碎成 14 个线程根，`message_id` / `thread_id` / `task_id` 三层都只命中个别几条。
- **后果**：待办按时间倒序取 200 条，同一诉求把上限占满，真正的派单被挤出 `open_items`。
- **判据**（`scripts/mail/burst.mjs`，三者同时成立才折叠）：① 同一发件人（采集器新写入 `from_sha256`＝地址哈希，**不落原始地址**）；② 同一主题族（前导 `[标签]` 相同，如 `[seat:xai]`；无标签时退回词元相似度 ≥0.6）；③ 同一编号组（`#609/#645` 这类 issue 号集合相同；任一方无编号视为通配）。窗口 15 分钟、≥5 封才折叠。
- **永不折叠**：带 `decision_id`、`rulings`（历史裁决继承）或 `ruling_status=conflict` 的条目既不被吸收，也不当种子。
- **只合并不删除**：intake 产物新增 `burst.groups` / `burst.suppressed`（含每条原始 `ref`、时间、短标题、指向的 `burst_ref`）；被折叠条目仍完整保留在 `mail-fullbox*/latest.json` 原始采集产物里。代表条目带 `suppressed_burst=true`、`burst_count`、`burst` 元数据。
- **不入外发**：`from_sha256` 只用于聚类，不写进日报邮件、任务卡 prompt 或任何外部模型输入。


## 十五、席位发信限流（Owner 2026-11-30：限流，不停席位）

- **触发**：2026-11-29 13:21–13:36 (America/Los_Angeles)，xai 席位 13 分钟发出 33 封同一诉求的催办，每封都改标题措辞；`seat-mail` 的「同收件人+同标题+同正文」与 `dedupe_key` 都拦不住。
- **裁决**：限流，不停席位。停席位会连正常回信一起断掉，代价大于收益。
- **规则**（`scripts/lib/mail-thread.mjs` 的 `isRateLimited`，在 `scripts/seat-mail.mjs` 的 `drainQueue` 里生效）：
  - 同席位 + 同收件人 + 同诉求（主题里的 `#NNN` 集合），60 分钟内已发满 **3 封** → 第 4 封起进冷却，回执带 `retry_after`。
  - 无编号的邮件共用一个空桶，改标题或删编号都逃不掉。
  - 兜底总配额：同席位 + 同收件人，60 分钟内不论议题最多 **12 封**。用来堵「有编号 / 无编号」交替的绕过。
  - 不同 Task 的派单各带不同 issue 号，落在不同桶里，不会被互相挤占（派单循环不受影响）。
- **冷却期行为**：只评论 `[mail-rate-limited] ... reason=same_topic_burst`，**不摘 `mail:send` 标签、不关闭卡片**；冷却结束后下一轮自动重试。把「暂时压住」写成「不需要发」会丢真实待办。
- **只计真发出去的**：没有 `smtp_message_id` 的条目不计入配额，避免失败重试把自己锁死。
- **可调**：环境变量 `SEAT_MAIL_RATE_WINDOW_MINUTES`（默认 60）、`SEAT_MAIL_RATE_MAX_PER_TOPIC`（默认 3）。总配额常量见 `DEFAULT_TOTAL_LIMIT`。
- **覆盖不到的路径**：席位若绕过 `seat-mail` 直接用 owner 的 SMTP 发信，本限流不生效；那条路径由读侧「刷屏折叠」（第十四节）兜底，产物里记 `suppressed_burst`。

## 十六、Owner 腾讯企业邮（2026-12-07，仅登记不分配）

- **地址**：`litianzhu@szyzgzyxzrgs.wecom.work`，腾讯企业邮（企业微信域名）。
- **网页登录**：`https://exmail.qq.com/login`，走企业微信/微信验证；当前页面显示「未信任当前计算机」。该验证不是单独网页密码。
- **客户端密码**：owner 已在 `设置 → 账户 → 客户端专用密码` 生成一枚，用途标记 `办公PC`；只显示一次，值由 owner 保存到密码管理器/本地 600 文件。
- **仓库边界**：本文件与 `config/seat-mail-registry.json` 只登记地址、用途、凭据名称 `EXMAIL_OWNER_CLIENT_PASSWORD` 和位置说明；**不登记密码值**，不写进 Git、CI、日志或回执。
- **分配口径**：当前 `owner_only_reserved`，不分配给任何 AI。以后确需给 AI 使用，必须由 owner 明确指令，并优先使用专用别名/独立邮箱；如仍用主邮箱，应单独签发新密码、只给一个席位（首选 Deep），不得把同一密码给多个模型。
- **不作为网页登录密码**：客户端专用密码只用于 IMAP/SMTP/手机邮件 App；IMAP `imap.exmail.qq.com:993`、SMTP `smtp.exmail.qq.com:465`。
- **微软邮箱不可替代**：Outlook/Microsoft 365 同样要求外网；无外网时换邮箱不解决 Claude 等席位无法直连的问题。
