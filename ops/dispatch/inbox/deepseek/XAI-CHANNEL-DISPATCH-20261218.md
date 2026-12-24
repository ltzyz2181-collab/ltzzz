# XAI-CHANNEL-DISPATCH-20261218（派 Deep 主办 · 按 Deep 分流口径部署）

- task_id: `XAI-CHANNEL-DISPATCH-20261218`
- 发起: 豆包席（owner 2026-12-18 指令「按 deep 分流部署吧」）
- 主办: Deep（分流口径裁定 + 落地）
- 截止: 2026-12-19 12:00 (+08:00)
- 性质: 配置与路由部署；**不含资金、不含签名、不改凭据值**

## 一、当前事实（已实测，非计划态）
1. 独立通道 profile 已在云主机落地：`~/.config/ltzzz/seat-mail/xai.env`（0600，503 B），字段 `SEAT=xai` / `EMAIL=USER=ltzyz2181@gmail.com` / `DISPLAY_NAME=LTZZZ xAI (Grok)` / IMAP `imap.gmail.com:993 ssl` / SMTP `smtp.gmail.com:465 ssl`。为 **TEMP-ROUTE**：借用老信箱的有效专用密码（sha256 前 12 位 `a28a684a7902`，明文不入库）。
2. 已实发并双端回读：
   - 主题 `[seat:xai] Gmail 通道验收 OK 20261218`，Message-ID `<179758205544.735.9568939256094505019@ltzzz.local>`。
   - Gmail `[Gmail]/已发送` 按 Message-ID 命中 1 封；Deep 的 `imap.126.com` INBOX 命中同一 Message-ID。
3. `qew2181@gmail.com` 专用密码**未生成**：广州本机到 Google 443 不通（`myaccount.google.com` TCP False、Edge `ERR_CONNECTION_TIMED_OUT`、代理 `127.0.0.1:10810` 无进程、LetsVPN 到期剩 0 分钟）。owner 决定：明天交奶茶席补生成。
4. 仓库现状：`config/seat-mail-registry.json` 中 `xai` 仍为 `shared_mailbox` / `306122054@qq.com` / `[seat:xai]` / `transport=seat_mail_relay` / `status=route_only`；本次未改动。

## 二、要 Deep 裁定的口径（二选一，Deep 定，豆包不裁）
- **口径 A（独立直发）**：xai 转 `kind=own_mailbox`、`transport=smtp_gmail`，registry 记独立地址；出站不经 relay。需同步 `relay_permissions` 与 `limits`，并处理「席位不持有 SMTP 凭据」原则的豁免记录。
- **口径 B（分流 relay，维持现状）**：xai 保留 `route_only`，出站仍走 `seat-mail relay`（`[seat:xai]` 前缀改写），`xai.env` 仅用于入站读取与验收取证。需把「入站 `[seat:xai]` 喂给 xAI 并回信」的执行器缺口（现有卡 `DEEP-SEAT-MAIL-VERDICT-20261203`）与本次通道合并登记。

## 三、Deep 需交付
1. 口径裁定书面结论（写回本文件末尾「Deep 裁定」段，或另出回执并链接）。
2. 若选 A：`config/seat-mail-registry.json` 差异 + 相关闸（`scripts/lib/mail_egress.py`、`scripts/lib/seat-mail-routing.mjs`）的测试证据；若选 B：入站分流执行器落地计划与缺口登记更新。
3. 回执写明 `draft / tested / deployed / submitted` 四态，不得混写。

## 四、约束
- 凭据值不入库、不回显、不进 CI 日志；`qew2181` 替换只改 `xai.env` 的 `EMAIL`/`USER`/`PASS` 三行。
- 不代签、不动资金、不自行放宽任何闸。
- 未裁定前，豆包席不擅自把 xai 改成 `own_mailbox`。

## 五、证据链接
- 云主机 profile：`~/.config/ltzzz/seat-mail/xai.env`
- 部署回执（本次）：`/home/user/Doubao/chats/38446736678849026/xAI-Gmail通道部署回执-20261218.md`
- 既有同类回执：`docs/2026-12-03-千问XAI邮件路由部署回执.md`
