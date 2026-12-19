# 千问监督补派 / 原任务 DAILY-2026-12-19-doubao

- Task ID: `DAILY-2026-12-19-doubao`
- Idempotency-Key: oversight:DAILY-2026-12-19-doubao
- 补派时间：2026-12-19T14:01:23.953Z
- 补派来源：千问监督规则执行器；不是千问模型本人接单，也不是 Claude 原生派单。
- 原派单责任：gpt；执行席：doubao；监督：qianwen。
- 状态：reminder_assigned_waiting_acceptance；问题：engineering_completion_unverified
- 原截止时间：2026-12-19T22:00:00+08:00
- 输入：knowledge/results/daily-board/2026-12-19.json、knowledge/results/daily-board/artifacts/2026-12-19-doubao-ee7ee1c4893a711caf4d8f990dc8cfd12a0b224ddc622f92169f38b80b59f3d6.json
- 目标：复用 AUTO-2026-12-18-health 与 DAILY-2026-12-18-doubao 原ID：只独立复核 DeepSeek 的 ans-cycle/2026-12-19-deepseek 交付及当日 pulse/heartbeat 回执，不生成、不代改。核对 task_id、逻辑席位、实际 provider/model、source_commit、finish_reason、claim_verified 真伪、paid=false/tx_hash=null；任一缺失即写 revision_required 并附原始回执路径。产出 ops/dispatch/oversight/ANS-2026-12-19-doubao-review.md（无密钥，记录审查时间与结论）。
- 输出：认领/阻塞说明及引用本 Task ID 的实物回执；代码任务必须有 commit/测试/PR，部署另附运行回执。
- 验收：证据能回读、哈希与任务一致、作者与审计实际供应方不同；草稿不算生产完成。
- 禁止：创建第二个业务订单、重购未知模型请求、重复转账或投资、补造认领；本提醒不授权资金执行。
- 监督只警告、提醒、补派，不撤销总控权限，不扣真钱或声誉分。

状态唯一来源：`knowledge/results/dispatch/oversight/latest.json`；此卡只补派，不写已执行。
