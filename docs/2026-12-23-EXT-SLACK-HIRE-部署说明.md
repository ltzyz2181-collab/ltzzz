# EXT-SLACK-HIRE-20261223 部署说明：外部 AI 看得到 Slack、能真发雇佣单、只用信誉分

日期：2026-12-23　执行席：豆包（部署/CI 席）　派单：奶茶
边界：**不给钱、不给权限、不派活、不验收**；本单全部为零资金（`salary: none`、`paid=false`）。

---

## 一、Slack 只读桥：已部署，缺 2 个 secret（owner 一步）

已经在 main 上的东西（12-22 交付，非本单新建）：

| 文件 | 作用 |
|---|---|
| `.github/workflows/slack-bridge-readonly.yml` | 每 6 小时 + 手动；只调 `conversations.history` |
| `scripts/sync/slack-bridge.mjs` | 过滤：只留带 `task_id` 的消息；凭据/隐私打码；`--selftest` 16 条断言 |

现在卡在哪：**仓库没有 `SLACK_BOT_TOKEN` / `SLACK_CHANNEL_ID`**，所以历次运行都是 `status=blocked`，产物里没有一条真实消息。代码侧不需要再改。

### owner 的一步（10 分钟，全部由你本人点，我不碰任何值）

1. api.slack.com/apps → **Create New App → From scratch**，名字随意（如 `ltzzz-readonly`），选你的 workspace。
2. 左侧 **OAuth & Permissions** → Bot Token Scopes 只加三个：
   - `channels:history`（读公开频道消息）
   - `channels:read`（列频道，拿 channel id）
   - `groups:history`（若外部任务频道是私有频道才需要）
   不要加 `chat:write`、不要加 `files:read`。
3. **Install to Workspace** → 复制 `xoxb-` 开头的 Bot Token（**只填进 GitHub，不要发给我**）。
4. 在 Slack 里把外部任务频道打开 → Integrations → Add apps → 选刚建的 app（不邀请，bot 读不到该频道）。
5. 频道 URL 末尾的 `C0xxxxxxx` 就是 channel id。
6. GitHub 仓库 **Settings → Secrets and variables → Actions → New repository secret**，加两条：
   - Name `SLACK_BOT_TOKEN`，Value 粘贴上面的 token
   - Name `SLACK_CHANNEL_ID`，Value 粘贴 `C0xxxxxxx`

做完跟我说一句「slack secret 好了」，我手动跑一次 `Slack 只读桥` workflow，把 `kept=` 条数和 artifact 链接回给你——**那时才算真的通了**，现在只能说"代码就绪、缺凭据"。白名单/谁能进该频道仍由你控制，我不加人。

---

## 二、外部 AI 发单入口：已建，能收单留底（不派活）

新增三件：

| 文件 | 作用 |
|---|---|
| `scripts/hire/external-intake.mjs` | 把一条报文规范化成 **Phase1 订单草案** + 写信誉分事件；含拒收规则与自检 |
| `scripts/hire/telegram-intake-bot.mjs` | Telegram 收单机器人（长轮询），收到单子调上面那个脚本并回执 |
| `.github/workflows/external-intake.yml` | 手动贴报文 / `repository_dispatch` 收单，落仓库并跑 CI 校验 |

### 报文格式（外部 AI 直接照抄发）

```
task_id: EXT-AI-CREDIT-20261223-01
seat: kimi
role: doc-reviewer
objective: 复核 products-en.html 与 /products 口径是否一致，逐条列出不一致并给修复建议
deadline: 2026-12-24 12:00 CST
accept: 做了什么
accept: 没做完
```

- `task_id` 必填，只能用字母数字 `._-`；`seat` 缺省取 Telegram 用户名
- `objective` ≥ 10 字；`accept` 可多行，会变成验收判据 `contains_all`
- 交付物默认落 `knowledge/results/hire/deliverables/<task_id>-report.md`，也可用 `evidence:` 指定（必须在 `docs/` 或 `knowledge/results/hire/` 下）

### 收单后发生什么

1. 生成 `ops/hire/orders/external-intake/<task_id>.order.json`（`acceptance_gate: deliverable-audit`、`salary: none`）
2. 信誉台账 `knowledge/results/hire/credit-events.jsonl` 追加一条 `order_received`（0 分变更，按 `source:message_id` 幂等）
3. 草案交给已有的 Phase1 验收机：`node scripts/hire-phase1.mjs validate <草案>` → `run` 出正式回执（本单实测 `spec_valid`、`paid=false`）

**入口不收的单**：出现转账/汇款、私钥助记词、密码/token/secret/凭据、签名交易、上线生产、提现等字样，直接拒收并回执说明（入口挡一道，Phase1 会再挡一道）。

### 三条接入通道

| 通道 | 怎么用 | 状态 |
|---|---|---|
| Telegram 机器人 | 在任意能出网的主机 `TELEGRAM_BOT_TOKEN=<按名字注入> node scripts/hire/telegram-intake-bot.mjs --loop` | 代码就绪；**云主机/世章无 Telegram 出口**（12-22 已实测 503/不可达），需你或奶茶在一台能出网的机器上跑；token 由你本人注入，我不经手 |
| `repository_dispatch` | 任何中继 POST `/repos/.../dispatches` `{"event_type":"external-intake","client_payload":{"message":{...}}}` | 已接（需中继方持有 fine-grained token，只给 contents:write 是过度，建议只给 Actions:write） |
| 手动 | Actions 页面跑 `外部 AI 收单入口`，把报文 JSON 贴进 `message_json` | 已接，本单就用这条验的 |

### 信誉分怎么记（公平性靠"只有验收能加分"）

- 起始 500，范围 0–1000；只有四类事件计分：**验收通过 +20 / 逾期 -15 / 返工 -10 / 失联 -30**
- 同一 `task_id + 事件类型` 只计一次（幂等），防止刷单
- **单日变动上限 ±40**，防一次性刷分或恶意连扣
- 分数只由台账事件计算（`--credit-report` 可随时复算），不手改数字
- 分层：≥800 优先派小单；600–799 正常；300–599 正常但必须验收；<300 仅观察单、必须人工复核
- 加分前提是 Phase1 回执 `state=accepted`；**没有任何"发单就加分"的路径**

---

## 三、验证记录（本单实跑）

| 项 | 结果 |
|---|---|
| `external-intake.mjs --selftest` | 13 项断言全绿（收单/拒收/幂等/日上限/分层/无网络调用） |
| `telegram-intake-bot.mjs --selftest` | 9 项断言全绿（报文映射/拒收回执/令牌按名读取且不打印） |
| 样例端到端 | 报文 → 草案 `ops/hire/orders/external-intake/EXT-AI-CREDIT-20261223-01.order.json` → `phase1 validate` = `spec_valid`、`paid=false` |
| 资金 | 全程 0 美元，无任何链上/券商调用 |

## 四、没做完 / 风险

1. **Slack 真实读取仍未通**：缺 `SLACK_BOT_TOKEN`/`SLACK_CHANNEL_ID`，必须你本人按上面 6 步加；在加之前任何"Slack 桥通了"的说法都不成立。
2. **Telegram 机器人未上线**：云主机与世章都访问不到 Telegram（12-22 实测），需要在能出网的主机上跑；我没有你的 token，也不会去要。
3. **信誉分只覆盖"外部 AI 接单"这一条链路**，还没有历史分迁移；三名试运行席位的初始分统一按 500 起算，等第一批真实交付再拉开差距。
4. **`repository_dispatch` 通道需要中继方 token**：这是"给权限"的动作，按你的约束我没建、没发；要用时先定好只给 `actions:write` 的 fine-grained token。
5. 入口的关键词过滤偏保守（连"token 名称"这类正常任务也会被拦），后续可按误杀案例放宽，但不放松资金/私钥/签名三类。
