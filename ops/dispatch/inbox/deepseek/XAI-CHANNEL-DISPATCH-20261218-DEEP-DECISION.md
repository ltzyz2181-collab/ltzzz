# XAI-CHANNEL-DISPATCH-20261218 — Deep 分流裁定回执（口径 B）

- task_id: `XAI-CHANNEL-DISPATCH-20261218`
- decision_id: `DEEP-XAI-CHANNEL-20261218-B`
- decided_by: Deep（协调/分流席，按 Owner「按 deep 分流部署」）
- decided_at_utc: 2026-12-18T10:02:48.920Z
- status: **DECIDED — OPTION B: maintain seat-mail relay; xai.env TEMP-ROUTE inbound/verification only**

## 一、裁定结论

选择 **口径 B（维持 seat-mail relay 分流）**。`config/seat-mail-registry.json` 中 xai 保持：
- `kind=shared_mailbox` / `address=306122054@qq.com` / `seat_prefix=[seat:xai]` / `transport=seat_mail_relay` / `status=route_only`。
- xAI 出站继续通过既有 `seat-mail` relay（主题前缀 `[seat:xai]` 改写）；不改成 `own_mailbox` 或 `smtp_gmail`。
- 云主机 `~/.config/ltzzz/seat-mail/xai.env` 的 TEMP-ROUTE（借用 `ltzyz2181@gmail.com` 有效专用密码）仅作为**入站读取与验收取证**的临时 profile，不据此宣称 xAI 已有独立邮箱/独立凭据，也不写入 registry 为 verified own mailbox。

## 二、理由

1. `qew2181@gmail.com` 专用密码尚未生成，当前 xai.env 借用的是 `ltzyz2181@gmail.com` 凭据（TEMP-ROUTE）。把它登记为 own_mailbox/smtp_gmail 会把借用凭据伪装成独立自有邮箱，违反事实口径。
2. Option B 保留最小权限：SMTP 凭据继续集中在 relay，不让 xAI 席自行持有发信凭据，符合既有「席位不持有 SMTP 凭据」原则；无需放宽 `mail_egress.py` / `seat-mail-routing.mjs` 闸门。
3. 未来若 Owner/奶茶补齐 qew2181 专用密码、替换 xai.env 的 EMAIL/USER/PASS 三行并完成独立实发/回读，可另行评估 Option A；本轮不预支该状态，不自动放宽任何闸。

## 三、入站执行器缺口（随 B 合并登记）

- 现有 `DEEP-SEAT-MAIL-VERDICT-20261203` 的「入站 `[seat:xai]` 邮件喂给 xAI 并回信」执行器仍未落地；本裁定不把它写成已完成。
- 现状只是前缀路由/入站读取 profile 具备，不等于自动消费与原生模型回信已实现。执行器由 Deep 制定落地计划（仅读取收件、按 seat/sender/task_id 校验、脱敏、回执与失败审计）；在实现/验收前，xAI 回执仍按既有邮件/Issue 手工回读。

## 四、四态回执

- **draft**: 本裁定回执完成；口径 B 结论已确定。
- **tested**: 只读核对当前 main registry（xai 仍 shared/route_only）与任务事实；选择 B 不需要 registry/脚本 diff，因此无代码改动、无新测试声称通过；现行 relay 路由保持已部署状态。
- **deployed**: 本次无新部署；现有 registry `route_only` 维持；云主机 xai.env TEMP-ROUTE 仅用于入站/验证，不新增 own_mailbox 配置。
- **submitted**: PR #1160（head 分支 deep/xai-channel-dispatch-20261218）；裁定结果另以 `[seat:xai]` 主题发到 xAI 当前可用收件箱 `ltzyz2181@gmail.com`（TEMP-ROUTE），并抄送豆包/奶茶/GPT 工作邮箱。

## 五、边界

不改凭据值，不打印密钥；未改资金/签名/钱包；未放宽任何邮件闸门；未把未验证的独立发信写成已可用。

## 六、后续（唯一 owner/奶茶步骤）

Owner/奶茶生成并交付 qew2181 专用密码后，由豆包只替换 xai.env 的 EMAIL/USER/PASS 三行并重新实发+双端回读；之后再评估是否切换口径 A。当前继续口径 B。
