# 千问监督补派 / 原任务 DAILY-2026-12-01-doubao

- Task ID: `DAILY-2026-12-01-doubao`
- Idempotency-Key: oversight:DAILY-2026-12-01-doubao
- 补派时间：2026-12-01T14:01:20.241Z
- 补派来源：千问监督规则执行器；不是千问模型本人接单，也不是 Claude 原生派单。
- 原派单责任：gpt；执行席：doubao；监督：qianwen。
- 状态：reminder_assigned_waiting_acceptance；问题：review_missing
- 原截止时间：2026-12-01T22:00:00+08:00
- 输入：knowledge/results/daily-board/2026-12-01.json、knowledge/results/daily-board/artifacts/2026-12-01-doubao-021717fa5f387882fa1c9e8ec7d5830e5abe4c5d3483e2e588870e9b7ce448be.json
- 目标：复用 ANS-2026-11-29-deepseek 审核：在指定 commit 复跑 DeepSeek 修复的测试，核对其回执完整性；输出 knowledge/results/ans-cycle/review-doubao-2026-11-29.json，字段 accepted、failed_tests、hashes_ok、finish_reason_stop、missing；不得只引 DeepSeek 回执即 accepted。
- 输出：认领/阻塞说明及引用本 Task ID 的实物回执；代码任务必须有 commit/测试/PR，部署另附运行回执。
- 验收：证据能回读、哈希与任务一致、作者与审计实际供应方不同；草稿不算生产完成。
- 禁止：创建第二个业务订单、重购未知模型请求、重复转账或投资、补造认领；本提醒不授权资金执行。
- 监督只警告、提醒、补派，不撤销总控权限，不扣真钱或声誉分。

状态唯一来源：`knowledge/results/dispatch/oversight/latest.json`；此卡只补派，不写已执行。
