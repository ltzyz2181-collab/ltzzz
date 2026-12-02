# 桌面 Claude 执行席：云端日巡检

同一套巡检 playbook 有两个执行端；**同一时间只允许一个主跑**，否则会重复认领、重复发信。

| 执行端 | 触发 | 依赖 | 状态 |
|---|---|---|---|
| 云端（本目录 + `.github/workflows/desktop-claude-daily-cloud.yml`） | GitHub schedule 09:45 / 12:45 Asia/Shanghai | Actions + `ANTHROPIC_API_KEY` | 主跑（2026-12-02 起） |
| 桌面（`C:\ltzzz-daily-agent`） | Windows 计划任务 `LTZZZ-Desktop-Claude-Daily` | 本机开机 + 用户登录 | 停用，保留作手动兜底 |

## 云端怎么跑

1. `actions/checkout@v4` 检出 main（有 `.git`，`git push` 可用）。
2. `node scripts/desktop-agent-cloud.mjs guard` 检查 `knowledge/results/desktop-agent/<date>.json`：当天已 success 就跳过，避免两次 cron 重复付费。
3. 安装固定版本 Claude Code CLI，以 `--permission-mode bypassPermissions --max-turns 200 --output-format json` 跑一次，系统提示 = `ops/desktop-agent/prompt.md`。
4. 用 CLI 的 JSON 输出写回执（`status` / `total_cost_usd` / `num_turns` / 报告哈希），推回 main。

**回执里不放报告正文**：仓库是公开的，报告只进邮件。回执只留指标与哈希。

## 邮件

- 读：`scripts/autoloop-mail.py read`（QQ / Gmail，只读 BODY.PEEK，只保留项目邮件信头）。
- 写：`scripts/autoloop-mail.py send`。云端席位**不持有 SMTP 凭据**，`scripts/lib/mail_egress.py` 会把它降级为 `mail:send` 队列，由 `seat-mail.yml` relay 在 ≤30 分钟内发出。
- 因此邮件回执只能记 `queued`，不能记 `sent`；126 收件箱没有 IMAP 凭据，回读状态一律 `not_verified_no_126_mailbox_access`。

## 幂等与成本

- 每个上海日期最多一次成功模型调用；失败回执不算成功，兜底 cron 会重试一次。
- 单轮硬上限 `--max-budget-usd 12`（实测每轮约 3–8 美元），job `timeout-minutes: 70`。
- 不手动 dispatch 付费工作流来凑验收。

## 边界

资金 / 退款终态 / 签名 / 私钥 / 钱包（含五签 Safe）/ 凭据只读上报，零执行。云端席位不读 126、不写 Secret、不改 Actions 变量。
