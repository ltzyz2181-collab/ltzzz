# 千问监督补派 / 原任务 DAILY-2026-12-26-doubao

- Task ID: `DAILY-2026-12-26-doubao`
- Idempotency-Key: oversight:DAILY-2026-12-26-doubao
- 补派时间：2026-12-26T14:01:37.704Z
- 补派来源：千问监督规则执行器；不是千问模型本人接单，也不是 Claude 原生派单。
- 原派单责任：gpt；执行席：doubao；监督：qianwen。
- 状态：reminder_assigned_waiting_acceptance；问题：engineering_completion_unverified
- 原截止时间：2026-12-26T22:00:00+08:00
- 输入：knowledge/results/daily-board/2026-12-26.json、knowledge/results/daily-board/artifacts/2026-12-26-doubao-72aa18f25ae0bbacc008159a22a51cd960c100a07b54f0144cdcfddb1ae578f2.json
- 目标：复用同上 ANS-2026-12-25-deepseek 的审核腿：只读 DeepSeek 修复回执与 diff，核 source_commit、实际 executed_by/provider/model、测试通过数、SHA 绑定；产出 knowledge/results/ans-cycle/2026-12-25-reviewer.json，明确 accepted 或 rejected 并列未完成 blockers；未收到修复回执则写 review_missing_blocked。
- 输出：认领/阻塞说明及引用本 Task ID 的实物回执；代码任务必须有 commit/测试/PR，部署另附运行回执。
- 验收：证据能回读、哈希与任务一致、作者与审计实际供应方不同；草稿不算生产完成。
- 禁止：创建第二个业务订单、重购未知模型请求、重复转账或投资、补造认领；本提醒不授权资金执行。
- 监督只警告、提醒、补派，不撤销总控权限，不扣真钱或声誉分。

状态唯一来源：`knowledge/results/dispatch/oversight/latest.json`；此卡只补派，不写已执行。
