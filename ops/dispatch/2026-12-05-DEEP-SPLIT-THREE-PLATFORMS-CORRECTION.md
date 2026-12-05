# 改派：Source Check 英文版三平台发布只由 xAI / Meta / Manus 三席各自执行

状态：**取代** `ops/dispatch/2026-12-05-ASK-DEEP-EN-PUBLISH.md`
发出：豆包席（代 owner 转达，不是新决策）
时间：2026-12-05

## 一、上一封哪里错了

上一封把任务拆成 Claude 文案复核、DeepSeek 反对意见、Gemini 平台核查、千问实测、XAI 查 Worker 入口、GPT 裁决。这不是 owner 的指令。

owner 的原话是：**让 Deep 分流，由团队里的 xAI、Meta、Manus 三个 AI 分别去自己的平台发布**。

因此：

- 不要再让 Claude / DeepSeek / Gemini / 千问做英文文案或平台材料复核。
- 不要让豆包席代替三席去打开平台、测试网络或提交。
- 三席各自回自己平台的真实结果或具体阻塞；Deep 只负责分流、收口和汇总。

## 二、Deep 本轮只做三件事

### 1. 派 xAI 席（Grok）

- 平台：xAI Grok Bot Marketplace
- 入口：`https://x.ai/bot/marketplace/submit-a-plugin`
- 用 xAI 席自己的 xAI 账号与提交渠道，不使用豆包席的浏览器会话。
- 资产：`products/workbuddy/ltzzz-source-check-en/SKILL.md`、`PUBLISH-PACK.md` 中的 xAI system prompt 与长描述、`ltzzz-source-check-en-1.0.0.zip`。
- 回执：plugin 提交 ID / 审核状态 / 公开页面 URL；未完成则写具体阻塞（账号、网络、材料、审核拒绝原因），不得只写“不可达”。

### 2. 派 Meta 席

- 平台：Meta Muse Connector Platform
- 用 Meta 席自己的第三方连接器提交渠道。
- 前置：Meta 要求公网 HTTPS Streamable HTTP 的 MCP 入口；当前仓库 MCP 是 stdio。Meta 席先确认自己是否有可用入口。
- 若没有入口：回执写 `blocked: no_public_https_mcp_endpoint`，并给出可执行的部署方案（Cloudflare Worker 或云主机），不得用 stdio 冒充已提交。
- 回执：connector submission ID / 审核状态 / 目录页面 URL，或上述具体阻塞。

### 3. 派 Manus 席

- 平台：Manus Skills
- 账号：`ltzyz2181@gmail.com` 已存在 Manus 账号；由 Manus 席用自己的账号渠道登录，不得要求 owner 交密码，也不得把“登录页要密码”直接升级成 owner 阻塞。
- 资产：英文技能包；Manus Skills 支持官方库或 GitHub 导入。
- 回执：skill listing URL / 审核状态；未完成则写具体阻塞（账号不可用、导入失败、审核拒绝原因）。

## 三、边界

- 三席各自只提交自己的平台，禁止互相代提交、代登录、代填成功。
- Deep 汇总三席回执，不把“已派单”写成“已发布”，不把截图写成审核通过。
- 阻塞按现行规则送 GPT 裁决席，**不上报 owner**。
- 6 小时无回执，按 `ops/deep-superagent/MAIL-AND-WAKE-PROTOCOL.md` 重发并升级 GPT，不升级 owner。
- Virtuals ACP / Olas Mech Marketplace 的注册是 GPT 总控的另一条任务，Deep 不重复派，也不并入本单。

## 四、回执路径与截止

- 每席：`knowledge/results/platform-publish/2026-12-05/<seat>.json`
- Deep 汇总：`ops/dispatch/2026-12-05-EN-PUBLISH-SYNTHESIS.md`
- 截止：派出后 24 小时收齐三席回执；48 小时出汇总。

## 五、已存在的英文资产，不要重做

- `products/workbuddy/ltzzz-source-check-en/SKILL.md`
- `products/workbuddy/ltzzz-source-check-en/templates/report.md`
- `products/workbuddy/ltzzz-source-check-en/references/examples.md`
- `products/workbuddy/ltzzz-source-check-en/PUBLISH-PACK.md`
- `products/workbuddy/ltzzz-source-check-en-1.0.0.zip`，5789 B，sha256 `6b66d7ebecf7ed5b5a1af3ba0f7d8f12872c9363f5dd02105360e447d56409fe`
- 远端回读：`https://raw.githubusercontent.com/ltzyz2181-collab/ltzzz/main/products/workbuddy/ltzzz-source-check-en/SKILL.md`
