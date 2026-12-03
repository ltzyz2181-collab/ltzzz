# Gemini 通道落地回执（owner 2026-12-03 直令：不要任何限制）

## 做了什么
1. `ltzzz-gemini-video-proxy` 增加 OpenAI 兼容透传路由：`POST /chat`（别名 `/openai/chat/completions`、`/v1/chat/completions`）、`GET /models`。请求体原样转发到 `https://generativelanguage.googleapis.com/v1beta/openai/chat/completions`，流式也原样回传。
2. 按 owner「不要任何限制」执行：**不做 task_class 准入、不做内容分级、不设人为速率上限**；Google 侧的 429/400/5xx 原样透传，不本地改写、不自动重试。
3. Key 仍只存在 Cloudflare Worker Secret `GEMINI_API_KEY`，调用方只认 Worker URL，拿不到 Key 原文；仓库与 GitHub Actions 均无 Key 副本。
4. 新增调用适配器 `scripts/call-gemini.mjs`（base 默认 `https://ltzzz-gemini-video-proxy.ltzyz2181.workers.dev/chat`，默认 `gemini-2.5-flash`，可切 `gemini-2.0-flash`），7 条单测全过。
5. `config/ai-providers.json` 增加 `gemini` 条目（mode=`github_actions_via_cloudflare_worker`，`secret=none`，`access_policy=无限制`）。
6. 部署走既有 `deploy-agent-provenance.yml`（不新建 workflow，OAuth App 无 workflow scope），新增 `scripts/deploy-gemini-proxy.mjs` 在部署末尾执行 worker deploy + health 回读 + 双模型真实探活。

## 实测结果（run 47131549521 / 47132586548 / 47133272668）
- `GET /health` → 200，`version 1.1.0`，`chat.path=/chat`，`gemini_key_configured=true`。
- `POST /chat`（gemini-2.5-flash / gemini-2.0-flash）→ **400**，Google 原文：`Invalid Auth key`（`INVALID_ARGUMENT`）。
- 排除认证写法误判：已同时发送 `Authorization: Bearer` 与 `x-goog-api-key`，两种写法结果相同，仍为 `Invalid Auth key`。
- 结论：Worker 里那把 `GEMINI_API_KEY` 本身无效（撤销/类型不符/不是 AI Studio key）。这也意味着此前 Veo 视频通道（README 记「未实测生成」）实际上从未真正可用。

## 还需要什么（唯一阻塞）
一把在 `ltzyz2181@gmail.com` 的 Google AI Studio 上真实可用、且已开通 Gemini 2.x 的 API key，替换 Worker Secret：
```
wrangler secret put GEMINI_API_KEY -c wrangler.gemini-video.toml
```
替换后无需改代码，重跑 `deploy-agent-provenance.yml` 即自动复验：回执 `status=deployed_health_and_chat_verified` 表示 Key 可用（`knowledge/results/identity/gemini-proxy-<run>.json`）。

## 口径边界
- 本次只验证到「Worker 路由已上线、Key 被 Google 拒绝」；**没有**任何一次成功的模型调用，`model_calls=0`。
- 未做的：没有把 Key 写进仓库、没有降级成脱敏/白名单、没有给任何席位发 Key 原文。
