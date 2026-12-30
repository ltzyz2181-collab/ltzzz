# 千问监督补派 / 原任务 CONTROL-2026-12-30-deepseek

- Task ID: `CONTROL-2026-12-30-deepseek`
- Idempotency-Key: oversight:CONTROL-2026-12-30-deepseek
- 补派时间：2026-12-30T14:01:23.535Z
- 补派来源：千问监督规则执行器；不是千问模型本人接单，也不是 Claude 原生派单。
- 原派单责任：gpt；执行席：deepseek；监督：qianwen。
- 状态：reminder_assigned_waiting_acceptance；问题：claim_missing
- 原截止时间：2026-12-30T22:00:00+08:00
- 输入：knowledge/results/control/2026-12-29.json
- 目标：复用原 Task ID：取最近 ANS-*-deepseek 中 engineering_completion_unverified/revision_required（优先 2026-12-25）。只读源码与回执，产出 knowledge/results/ans-cycle/ 核对回执，含 source_commit、实际 provider/model、finish_reason、sha256、paid=false/tx_hash=null、blockers。量测：回执存在且其 sha256 可复算，状态只写 verified 或 blocked。
- 输出：认领/阻塞说明及引用本 Task ID 的实物回执；代码任务必须有 commit/测试/PR，部署另附运行回执。
- 验收：证据能回读、哈希与任务一致、作者与审计实际供应方不同；草稿不算生产完成。
- 禁止：创建第二个业务订单、重购未知模型请求、重复转账或投资、补造认领；本提醒不授权资金执行。
- 监督只警告、提醒、补派，不撤销总控权限，不扣真钱或声誉分。

状态唯一来源：`knowledge/results/dispatch/oversight/latest.json`；此卡只补派，不写已执行。
