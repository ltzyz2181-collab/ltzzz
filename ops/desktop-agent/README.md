# 桌面 Claude 执行席：云端日巡检

同一套巡检 playbook 有两个执行端；**同一时间只允许一个主跑**，否则会重复认领、重复发信。

| 执行端 | 触发 | 依赖 | 状态 |
|---|---|---|---|
| 云端（本目录 + `.github/workflows/desktop-claude-daily-cloud.yml`） | GitHub schedule 09:45 / 12:45 Asia/Shanghai | Actions + 已充值模型通道（默认 DeepSeek Anthropic 兼容端点） | 主跑（2026-12-02 起） |
| 桌面（`C:\ltzzz-daily-agent`） | Windows 计划任务 `LTZZZ-Desktop-Claude-Daily` | 本机开机 + 用户登录 | 云端跑绿前保持启用，桌面自带云端优先/云端在跑两道跳过守卫 |

## 云端怎么跑

1. `actions/checkout@v4` 检出 main（有 `.git`，`git push` 可用）。
2. `node scripts/desktop-agent-cloud.mjs guard` 检查 `knowledge/results/desktop-agent/<date>.json`：当天已 success 就跳过，避免两次 cron 重复付费。
3. 安装固定版本 Claude Code CLI，以 `--permission-mode bypassPermissions --max-budget-usd 12 --output-format json` 跑一次，系统提示 = `ops/desktop-agent/prompt.md`。
4. 用 CLI 的 JSON 输出写回执（`status` / `total_cost_usd` / `num_turns` / 报告哈希），推回 main。

**回执里不放报告正文**：仓库是公开的，报告只进邮件。回执只留指标与哈希。

## 模型通道

owner 2026-12-02 授权改用已充值通道，默认 `channel=deepseek`：

| 通道 | 端点 | 凭据 | 模型 | 回执 `actual_provider` |
|---|---|---|---|---|
| `deepseek`（默认） | `https://api.deepseek.com/anthropic` | `secrets.DEEPSEEK_API_KEY` → `ANTHROPIC_AUTH_TOKEN` | `deepseek-chat`（可用仓库变量 `ANTHROPIC_MODEL` 覆盖） | `deepseek` |
| `anthropic` | 官方 | `secrets.ANTHROPIC_API_KEY` | CLI 默认或变量 | `anthropic` |

- `workflow_dispatch` 可选 `channel`，schedule 事件固定走 `deepseek`。
- 上游变成 DeepSeek 后，巡检发出的邮件信头摘要等内容会经过 `api.deepseek.com`；仓库仍是公开的，正文/凭据边界不变。
- 成本：`--max-budget-usd 12` 对 CLI 不认识的模型名可能估不出金额，实际兜底是 job `timeout-minutes: 70` 与 DeepSeek 账户余额；`total_cost_usd` 若为 0 不代表没花钱，回执按原样记录不自造数字。
- 回执的 `executor.actual_provider` 必须与实际通道一致，不能因为席位叫 desktop-claude 就写 Anthropic 原厂。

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
