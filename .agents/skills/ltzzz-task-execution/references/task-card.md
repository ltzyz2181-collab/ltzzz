# Task ID: ORIGINAL-ID

- 目标：可观察的具体结果。
- 输入：文件/平台、source commit、必要哈希和当前状态入口。
- 输出：实物路径、PR或平台结果；沿用现有schema。
- 验收：实际命令/回读与通过条件；区分mock和生产。
- 执行席与真实能力：岗位、工具客户端、实际提供商由执行器记录。
- 截止：时间和时区；未约定就写未约定，不补造历史承诺。
- 授权与禁止：复用已授权范围、幂等键、成本/资金策略路径。
- 已有状态：认领/预留/交付/审核路径；先查原单，防重复。

## 队列卡字段白名单

Deep Superagent 队列卡只允许以下顶层字段：

- 必填：`task_id`、`package_id`、`prompt`、`data_classification`、`platform`。
- 派单桥可剥离的元数据：`importance`、`seats`、`autonomy`、`source_task_ids`；它们不进入 worker。
- 禁止添加 `created_at_utc`、`created_by`、`notes`、`status` 等未登记字段。worker 会把多出的键判为 `unknown_job_field`，整轮 queue 失败。
- 推送前运行 `node scripts/check-card-contract.mjs --dir ops/deep-superagent/tasks`；`WARN_UNKNOWN_FIELDS` 必须清零后再推送。
- 一次 push 只新增卡；修改或删除历史卡会被 append-only 拒绝。

## 路由输出契约

- 需要 coordinator 分流的卡，prompt 必须明确要求：

```json
{"routes":[{"ref":"B1","route":"needs_gpt_decision","reason":"具体依据","ask":"要谁做什么"}]}
```

- 分流结果只能使用卡面给定的 route 集合；不得自造 route。
- 旧卡仍返回纯文本 `ROUTE | ...` 时，解析器只做兼容降级，并在回执记录 `parse_mode=legacy_text`；新卡不得继续要求纯文本。
- 同一张卡不得同时要求规划 JSON 和 worker 的 ROUTE 行；角色混写先用 `check-card-contract` 拆成两张卡。

## 授权负面条款不是路由

- “资金/签名/钱包/凭据不得由某席执行”“真实退款必须人工确认”等是授权边界，不是 route 值，也不是关闭事项的理由。
- 命中负面条款时应升级为 `needs_gpt_decision` 或 `needs_owner_decision`，并写明卡点；不得写成 `coordinator_close_with_receipt`。
- 负面条款也不能被反向解释为“永远不做”；它只限制执行主体和终态，不阻止准备、测试、证据收集和提案。
