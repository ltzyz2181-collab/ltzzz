# LTZZZ 企业微信智能机器人网关（v0.1）

API 模式 + WebSocket 长连接，作为 LTZZZ 各 AI 席位的统一通信入口。  
Gateway 只做**入口、路由、审计**，不替各席位做业务裁决。

## 当前已接

- 企业微信智能机器人 `LTZZZ调度台`（API 模式，长连接）
- 接收：文本、图片、文件（图片/文件 v1 只提示，不解析）
- 回复：`replyStream` 流式文本，Markdown
- 主动推送：HTTP `POST /notify` → `sendMessage`
- 任务：`/task <内容>` 建任务，Task ID + 七态 + 幂等
- 审计：`sent / received / processed / replied` 四态，JSONL 按天落盘
- 安全：`WECOM_ALLOWED_USERIDS` 白名单；对外监听必须配 `GATEWAY_NOTIFY_TOKEN`
- 编排：可选接 `https://api-orch.ltzzz.com/orchestrate`，不配则只本地登记

## 目录

```
wecom-gateway/
├── src/
│   ├── gateway.mjs        # 入口：长连接、HTTP、锁、生命周期
│   ├── config.mjs         # 环境变量与 fail-closed 校验
│   ├── router.mjs         # 命令解析与会话回复
│   ├── task-store.mjs     # 任务七态 + append-only JSONL
│   ├── dedupe.mjs         # msgid 幂等
│   ├── audit.mjs          # 四态审计
│   └── orchestrator.mjs   # 调用现有编排 Worker
├── test/                  # node:test 单测
├── .env.example
└── data/                  # 运行期落盘（已 gitignore）
```

## 运行

```bash
cd wecom-gateway
npm install
cp .env.example .env
# 编辑 .env：WECOM_BOT_ID / WECOM_SECRET
npm run check
node --env-file=.env src/gateway.mjs
```

Windows PowerShell：

```powershell
cd C:\Users\李天柱\Desktop\ltzzz-repo\wecom-gateway
npm install
Copy-Item .env.example .env
notepad .env
npm run check
node --env-file=.env src/gateway.mjs
```

## 环境变量

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| `WECOM_BOT_ID` | 是 | 机器人 Bot ID |
| `WECOM_SECRET` | 是 | 机器人 Secret（只放 `.env` 或运行环境密钥，不入库） |
| `WECOM_DATA_DIR` | 否 | 默认 `./data` |
| `WECOM_ALLOWED_USERIDS` | 否 | 逗号分隔白名单；为空时 bootstrap 允许所有人，抓到 userid 后必须配 |
| `GATEWAY_HTTP_HOST` | 否 | 默认 `127.0.0.1`；非回环必须配 token |
| `GATEWAY_HTTP_PORT` | 否 | 默认 `8787` |
| `GATEWAY_NOTIFY_TOKEN` | 否 | 旧版单 token；`/notify`、`/task`、`/tasks` 的 Bearer token，审计记为 `seat=legacy` |
| `GATEWAY_SEAT_TOKENS` | 否 | 多席位 token，JSON：`{"seat":"token"}`；与旧 token 至少配一个才能对外监听，详见 [SEATS.md](SEATS.md) |
| `ORCHESTRATOR_URL` | 否 | 例如 `https://api-orch.ltzzz.com/orchestrate` |
| `ORCHESTRATOR_KEY` | 否 | 与 Worker 的 `ORCHESTRATOR_KEY` 一致；只放运行环境 |
| `MAX_REPLY_CHARS` | 否 | 默认 20000，防超长回复 |
| `GATEWAY_INSTANCE_ID` | 否 | 实例标识；默认 `<hostname>-<pid>`，多机部署时建议显式设置 |
| `GATEWAY_CLUSTER` | 否 | 集群/环境名，出现在 `/whoami` 的上游一栏 |
| `GATEWAY_GIT_COMMIT` | 否 | 部署的 commit；systemd 里可由打包脚本写入，出现在 `/health` 与 `/whoami` |
| `NODE_ENV` | 否 | 默认 `production`，出现在 `/health` 与 `/whoami` |

## 命令

- `/whoami` 部署自检（**不受白名单限制**，任何能与机器人单聊的成员都可触发）：服务名、hostname / instance_id、`NODE_ENV`、版本（package.json version）、可选 commit、Asia/Shanghai 服务端时间与运行时长、chat_id、userid、上游端点（已去掉 query/userinfo）与集群名、三项凭据是否已配置（只回布尔）。凭据值永不回显。
- `/ping` 连通性
- `/status` 连接、任务统计、鉴权与编排状态
- `/task <内容>` 建任务；配置编排时调用并回摘要，未配置只登记
- `/tasks` 最近 5 个任务
- 直接发文本 = `/task`

### 白名单配置方式

`WECOM_ALLOWED_USERIDS` 逗号分隔，例如 `zhangsan,lisi`。为空时是 bootstrap 模式（所有人可用），只适合首次抓 userid：让目标成员给机器人发一次 `/whoami`，从回复里取 `userid`，写入白名单后重启服务。`/whoami` 本身永远绕过白名单，回复里只有非敏感身份信息。

## HTTP 接口

只监听回环时可不配 token；对外监听必须配。

```bash
# 健康检查（无需鉴权；返回含 hostname / version / instanceId / nodeEnv / commit / timezone，可与 /whoami 对账）
curl http://127.0.0.1:8787/health

# 主动通知（旧版单 token）
curl -X POST http://127.0.0.1:8787/notify \
  -H "Authorization: Bearer $GATEWAY_NOTIFY_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"chatid":"USERID_OR_CHATID","content":"**LTZZZ** 日报已生成"}'

# 多席位：使用 GATEWAY_SEAT_TOKENS 中对应席位的 token；响应与审计都带 seat
curl -X POST http://127.0.0.1:8787/notify \
  -H "Authorization: Bearer $DESKTOP_CLAUDE_SEAT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"chatid":"USERID_OR_CHATID","content":"**LTZZZ** desktop-claude 回执"}'
# => {"ok":true,...,"seat":"desktop-claude"}；见 SEATS.md


# 外部建任务
curl -X POST http://127.0.0.1:8787/task \
  -H "Authorization: Bearer $GATEWAY_NOTIFY_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"text":"检查今日日报","userid":"seat-deep","chattype":"single"}'

# 最近任务
curl http://127.0.0.1:8787/tasks -H "Authorization: Bearer $GATEWAY_NOTIFY_TOKEN"
```

## 安全边界

1. Secret 只从环境变量读取；`.env` 与 `data/` 已 gitignore。
2. 同一 Bot 只能一个长连接：`data/gateway.lock` 防双开。
3. 对外监听不配 `GATEWAY_NOTIFY_TOKEN` 或 `GATEWAY_SEAT_TOKENS` 直接启动失败（fail-closed）；席位 token 重复、为空或使用保留名 `legacy` 同样拒绝启动。
4. 白名单为空时是 bootstrap 模式，只适合首次抓 userid；抓到后立即写入 `WECOM_ALLOWED_USERIDS`。
5. Gateway 不持有资金、不签名、不改 GitHub Issue 状态；v1 只回写评论/摘要的能力尚未接。

## 测试

```bash
npm test
```

覆盖：七态定义、任务幂等与重放、msgid 去重、命令路由、白名单拒绝、编排成功/失败、配置 fail-closed。

## 部署建议

- 长连接必须常驻单实例，推荐云主机 `vm`（Linux）跑 `systemd`/`tmux`，不要和桌面同时开。
- 可先在本机 `npm run check` + 单测，再上云主机。
- 若接 `api-orch.ltzzz.com`，`ORCHESTRATOR_KEY` 与 Worker secret 一致；不要把 Key 写进网页或聊天。
- v1 不做 GitHub Issue 自动建单/改状态；后续按 GPT 增强要求逐项加。

## 常见问题

### `errcode=853000 invalid bot_id or secret`

1. 打开 企业微信后台 → 智能专区 → 智能机器人 → 机器人管理 → 点开机器人详情，**直接从页面复制** Bot ID 和 Secret。
   不要手抄，也不要让模型看截图转写：`l/I`、`v/W`、`e/E`、`0/O` 极易抄错，位数对也可能仍然错。
2. 写入 `.env` 后先跑 `npm run check`，再真实启动；日志出现 `ws authenticated` 才算通过。
3. 只改 `.env` 不够时，同步更新密钥存储副本（如 `~/.ltzzz/secrets/wecom-bot.json`），避免两处再次漂移。

### `errcode=846607 aibot send msg frequency limit exceeded`

主动推送（`POST /notify` → `sendMessage`）受企业微信侧频控；机器人尚未与用户建立会话时更容易触发。
先让使用人在企业微信里给机器人发一条消息（如 `/ping`），再试主动推送；回复通道（`replyStream`）不受此限。

### 授权到期

机器人详情页的「可使用权限」有有效期（当前到 2026-12-14 00:19）。到期前需重新授权，否则消息能力会失效。