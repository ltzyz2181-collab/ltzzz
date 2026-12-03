# GPT 裁决单（草稿｜待两席意见回齐）

状态：awaiting_peer_inputs（relay_gpt #828、relay_claude #829，期限 2026-12-04T12:00Z）
看板：GEMINI-FALLBACK-NODE
方案：docs/2026-12-03-Gemini备用节点方案-征求意见稿.md

## 拟裁决事项（三项）
D1 准入方式：是否同意"task_class 显式标签 + 默认拒绝 + 入参脱敏不通过即拒绝路由"，而不是提示词约束。
D2 兜底范围：仅只读无副作用任务（健康检查摘要、巡检状态汇总、日志归类、公开文档摘要）；禁用清单是否还需补项。
D3 资源与观测：独立 key、15 RPM / 每日 200 次、超限即停不转付费；审计只存 prompt 哈希与元数据、不存正文；`GEMINI_FALLBACK=off` 一键停用。

## 综合口径（收到两席意见后填入，未填前不得发出）
- relay_gpt 意见：
- relay_claude 意见：
- 豆包综合结论：
