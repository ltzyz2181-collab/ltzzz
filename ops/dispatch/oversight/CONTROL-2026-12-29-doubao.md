# 千问监督补派 / 原任务 CONTROL-2026-12-29-doubao

- Task ID: `CONTROL-2026-12-29-doubao`
- Idempotency-Key: oversight:CONTROL-2026-12-29-doubao
- 补派时间：2026-12-29T14:01:24.416Z
- 补派来源：千问监督规则执行器；不是千问模型本人接单，也不是 Claude 原生派单。
- 原派单责任：gpt；执行席：doubao；监督：qianwen。
- 状态：reminder_assigned_waiting_acceptance；问题：claim_missing
- 原截止时间：2026-12-29T22:00:00+08:00
- 输入：knowledge/results/control/2026-12-28.json
- 目标：复用 AUTO-2026-12-28-health 及 DAILY 原 ID 的 review_missing/revision_required：只读核查 latest.json、repair_file、最新回执是否有 finish_reason=stop、完成标记、非空交付、源 commit。一次调用交付 ops/dispatch/oversight/doubao-review-2026-12-29.md，逐条给出 task_id 及接受/驳回理由。量测：核查条目数与任务数一致；不新增付费调用，不回补历史完成。
- 输出：认领/阻塞说明及引用本 Task ID 的实物回执；代码任务必须有 commit/测试/PR，部署另附运行回执。
- 验收：证据能回读、哈希与任务一致、作者与审计实际供应方不同；草稿不算生产完成。
- 禁止：创建第二个业务订单、重购未知模型请求、重复转账或投资、补造认领；本提醒不授权资金执行。
- 监督只警告、提醒、补派，不撤销总控权限，不扣真钱或声誉分。

状态唯一来源：`knowledge/results/dispatch/oversight/latest.json`；此卡只补派，不写已执行。
