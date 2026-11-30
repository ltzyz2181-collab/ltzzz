# LTZZZ 每日报告 · 2026-12-01

- 执行 ID：gha-46480783427-attempt-1
- 核心记忆读取：**complete**（6/6 个文件，57949 字节）
- 完整读后感：[data/reflections/2026-12-01.md](../reflections/2026-12-01.md)

## 核心记忆读取审计

| 文件 | 状态 | SHA-256 |
|---|---|---|
| `ltzzz-memory/魄.md` | read | 296997276e01cd85b662ee6c87f94f161eb828703e4be9fa95b5b61ed2f34c72 |
| `ltzzz-memory/识神.md` | read | 96b21781e8ffdc976bc15f8ef73d2313811d7d26da49dd613da8e64dbeb9cbdd |
| `ltzzz-memory/梦境数据库.md` | read | 1331cf10b497c38cf07833a6f895b1a2644285c741b28d087f5c60e2cac1cabf |
| `ltzzz-memory/文明研究.md` | read | 32794116521c00a155bf20d315400e8eee1cf21c6b86d2cebd8ededfece2c1f4 |
| `ltzzz-memory/项目历史.md` | read | 2cd4ee47cad8d33f28af9c0557b21fe5e8fcdf85586c9f0cd9b1bfac186eb1d0 |
| `ltzzz-memory/重要事件.md` | read | adbaea0bdb61bdb6a8a71f6c1c42e663b1f5f386349087b5a808dd7044cded40 |

- 状态口径：模型调用成功不等于交付验收；本任务不执行资金操作。

## 各 AI 状态

| AI | 执行状态 | 交付状态 | 经济状态 | 产出预览 |
|---|---|---|---|---|
| deepseek | succeeded | pending_review | not_applicable_no_financial_action | 【读后感】核心记忆坚持心跳/代理健康、原生生成、交付验收分层；今日 Pulse 只证 HTTP 健康，不证 ANS 交付。 【观】`ltzzz-memory/重要事件.md`“2026-10-16 至 10-23 补录/2026-10-22 |
| doubao | succeeded | pending_review | not_applicable_no_financial_action | 【读后感】材料反复强调证据分级：DeepSeek 仅交了未运行草稿，不能因回执结构完整或 Pulse 200 而验收。 【观】`重要事件.md`“2026-10-22～23”：ANS 错误补丁 `accepted=false`、生产修复未完 |
| grok | succeeded | pending_review | not_applicable_no_financial_action | 【读后感】心跳200只证明通道应答，不能宣布模型已生成。 【观】Pulse（材料自标非生成验收）`ran_at=2026-11-30T11:39:12.929Z`，六席http=200/ok/paused=false。《项目历史》10-10 |
| qianwen | api_error | not_produced | not_applicable_no_financial_action | 调用失败，见 failures |
| gpt | not_executed_owner_disabled | not_applicable | not_applicable_no_financial_action | GPT总控在任；停用的仅为原厂OpenAI付费日课，逻辑总控执行另查control回执，不能据此推断余额。 |
| claude | not_scheduled_external_seat | not_submitted | not_applicable_no_financial_action | Claude独立审计＋规划在任；本栏不安排自动API日课，外部PR及审计单独验收，不代表没有工作或没有写权限。 |
| microsoft | not_executed_owner_disabled | not_applicable | not_applicable_no_financial_action | Microsoft暂时除名；不再运行旧GPT委托，不产生待补日课。 |

## 失败/未配置

- qianwen: api_error — HTTP 400: invalid_parameter_error <400> InternalError.Algo.InvalidParameter: Range of input length should be [1, 30720]

## 催办中（未完成任务，下次运行自动注入 prompt）

- qianwen: 2026-12-01 api_error — HTTP 400: invalid_parameter_error <400> InternalError.Algo.InvalidParameter: Range of input length should be [1, 30720]

