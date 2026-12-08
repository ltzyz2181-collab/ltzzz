# 企微网关多席位接入（#947）

本文说明如何给 desktop-claude、desktop-gpt 等席位分配独立 Bearer token，并让 `/notify`、`/task`、`/tasks` 的审计记录到具体席位。

## 1. 配置

`GATEWAY_SEAT_TOKENS` 是 `seat -> token` 的 JSON 对象，只放在受保护的 `.env` 或运行环境密钥中，不进仓库、不进 Issue、不打印：

```bash
# 每个 token 至少 16 位，建议 >=32 位随机字符
export GATEWAY_SEAT_TOKENS='{"desktop-claude":"<token-a>","desktop-gpt":"<token-b>"}'
```

生成示例：

```bash
openssl rand -hex 32
```

约束（不满足时网关直接启动失败）：

- 必须是 JSON 对象，不能是数组或字符串。
- 席位名只允许字母、数字、`_`、`-`，长度 1-32，且不能叫 `legacy`。
- 每个 token 不能为空，长度至少 16，且不同席位不能共用同一个 token。
- 旧的 `GATEWAY_NOTIFY_TOKEN` 仍可用，审计记为 `seat=legacy`；但不能与任一席位 token 相同，建议迁移完成后移除。

## 2. 调用示例

```bash
# desktop-claude 主动通知
curl -X POST http://127.0.0.1:8787/notify \
  -H "Authorization: Bearer $DESKTOP_CLAUDE_SEAT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"chatid":"USERID_OR_CHATID","content":"**LTZZZ** desktop-claude 回执"}'
# => {"ok":true,"chatid":"...","chars":...,"seat":"desktop-claude"}

# desktop-gpt 建任务
curl -X POST http://127.0.0.1:8787/task \
  -H "Authorization: Bearer $DESKTOP_GPT_SEAT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"text":"检查今日日报","userid":"desktop-gpt","chattype":"single"}'
# => {"ok":true,"task":{...,"seat":"desktop-gpt"},"seat":"desktop-gpt"}

# 读最近任务
curl http://127.0.0.1:8787/tasks \
  -H "Authorization: Bearer $DESKTOP_CLAUDE_SEAT_TOKEN"
```

错误 token 返回 `401 {"error":"unauthorized"}`；未配置任何 token 时返回 `503 {"error":"notify_token_not_configured"}`。

审计（`data/audit.jsonl`）会记录：

- `/notify`：`event=sent, source=http_notify, seat=<席位>`
- `/task`：`event=task_created, source=http_task, seat=<席位>`

## 3. 公网入口

推荐让网关继续只监听回环，由隧道/反代接公网：

1. 网关：`GATEWAY_HTTP_HOST=127.0.0.1`，`GATEWAY_HTTP_PORT=8787`，配置 `GATEWAY_SEAT_TOKENS`。
2. Cloudflare Tunnel（或已有反代）：公网 hostname → `http://127.0.0.1:8787`；TLS 在隧道/反代终止。
3. 公网只暴露 `/health`、`/notify`、`/task`、`/tasks`；`WECOM_SECRET` 永远不进隧道配置、环境变量输出或日志。
4. 验收：公网 `GET /health` 200；两个不同席位 token 各发一次 `/notify` 均 200，审计分别出现对应 `seat`；错误 token 401。

如果必须直接监听非回环地址（`GATEWAY_HTTP_HOST=0.0.0.0`）：

- 必须配置 `GATEWAY_SEAT_TOKENS` 或 `GATEWAY_NOTIFY_TOKEN`，否则启动失败。
- 用防火墙/安全组只允许反代来源访问 8787，不要直接对公网开放。
- 仍需 TLS 终止在反代；不要把 8787 明文暴露到公网。

## 4. 轮换与续授权

- 轮换：新增新 token → 部署 → 通知调用方切换 → 观察审计 seat 正常 → 删除旧 token。不要先删旧 token。
- 企微机器人授权到期时间：2026-12-14 00:19 +08；需在 **2026-12-13** 前在企微管理后台完成续授权，并记录回执。此项不能由仓库代码自动完成。

## 5. 测试

```bash
cd wecom-gateway
npm test
```

覆盖：配置解析与 fail-closed、两个席位 token 分别解析、`/notify` 两个 token 均 200 且审计 seat 正确、错误 token 401、`/task` 任务对象与审计带 seat、`/tasks` 返回 seat。

## 边界

未动资金/退款终态/签名/私钥/五签；token 值不打印、不入库、不进日志。
