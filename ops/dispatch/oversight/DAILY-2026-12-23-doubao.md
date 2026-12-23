# 千问监督补派 / 原任务 DAILY-2026-12-23-doubao

- Task ID: `DAILY-2026-12-23-doubao`
- Idempotency-Key: oversight:DAILY-2026-12-23-doubao
- 补派时间：2026-12-23T14:01:24.653Z
- 补派来源：千问监督规则执行器；不是千问模型本人接单，也不是 Claude 原生派单。
- 原派单责任：gpt；执行席：doubao；监督：qianwen。
- 状态：reminder_assigned_waiting_acceptance；问题：review_missing
- 原截止时间：2026-12-23T22:00:00+08:00
- 输入：knowledge/results/daily-board/2026-12-23.json、knowledge/results/daily-board/artifacts/2026-12-23-doubao-21c75477971ebb279b78ba72d3b3c914d13fa9437bf4352dc1a3e556768fc98f.json
- 目标：复用原 Task ID `AUTO-2026-12-21-health`：读 health 最新回执与源 commit，做一次真实心跳/自动恢复边界回读；成功记 200 与用量，失败保留原始错误；更新 receipt：provider/model、status、sha256、tx_hash=null、blockers；不新增付费模型定时，不回填历史成功。
- 输出：认领/阻塞说明及引用本 Task ID 的实物回执；代码任务必须有 commit/测试/PR，部署另附运行回执。
- 验收：证据能回读、哈希与任务一致、作者与审计实际供应方不同；草稿不算生产完成。
- 禁止：创建第二个业务订单、重购未知模型请求、重复转账或投资、补造认领；本提醒不授权资金执行。
- 监督只警告、提醒、补派，不撤销总控权限，不扣真钱或声誉分。

状态唯一来源：`knowledge/results/dispatch/oversight/latest.json`；此卡只补派，不写已执行。
