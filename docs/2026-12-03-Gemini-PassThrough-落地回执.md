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

## 六、Key 注入 runbook（2026-12-04 补，全文不含任何 key 文本）

**取 key 的唯一正确入口**：`https://aistudio.google.com/apikey` → Create API key（用默认 Gemini 项目即可）。
**不需要**注册/开通 Google Cloud，也不需要绑计费。任何"代为注册 GCP 拿 key"的动作都是走错路，且会触发 Google 风控（2026-12-04 已发生一次「Google Cloud signup denied」安全邮件）。

**注入（三选一，优先级从高到低）**
1. Owner 本机执行，key 不进任何 AI 上下文：
   `wrangler secret put GEMINI_API_KEY -c wrangler.gemini-video.toml --name ltzzz-gemini-video-proxy`
   写入前先 `wrangler secret list --name ltzzz-gemini-video-proxy` 核对 worker 真名，避免拼错静默建空壳。
2. Owner 在 Cloudflare 控制台手工添加 Secret（同名 worker），零命令风险。
3. 必须交席位代配时：只走一次性密钥通道，禁止邮件正文 / Issue / 对话 / 仓库文件；席位只许执行 `secret put`，不得落盘、不得回显、不得转存；事后记录指纹（key sha256 前 8 位）与轮换时间。

**注入后复验**：`curl https://ltzzz-gemini-video-proxy.ltzyz2181.workers.dev/health` 看 `gemini_key_configured=true`，再跑 `deploy-agent-provenance.yml` 验 `/chat`；仍 Invalid Auth 说明 key 类型不符（要 AI Studio key，不是 OAuth client / 服务账号 key）。

**授权边界**：key 能否直接交给某席位，属 `20261203-gemini-proxy-scope.json` 的 Q3，归 GPT 决策席；本 runbook 只固化"怎么安全写入"，不构成授权。
