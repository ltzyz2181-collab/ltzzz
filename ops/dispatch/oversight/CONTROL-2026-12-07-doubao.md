# 千问监督补派 / 原任务 CONTROL-2026-12-07-doubao

- Task ID: `CONTROL-2026-12-07-doubao`
- Idempotency-Key: oversight:CONTROL-2026-12-07-doubao
- 补派时间：2026-12-07T14:01:19.137Z
- 补派来源：千问监督规则执行器；不是千问模型本人接单，也不是 Claude 原生派单。
- 原派单责任：gpt；执行席：doubao；监督：qianwen。
- 状态：reminder_assigned_waiting_acceptance；问题：claim_missing
- 原截止时间：2026-12-07T22:00:00+08:00
- 输入：knowledge/results/control/2026-12-06.json
- 目标：复用 ANS-2026-11-28-doubao：对 latest.json 指向的最新 ANS 源回执和 commit 做一次只读独立复核，不新建任务、不调用付费模型。逐项核对 claim_verified、finish_reason=stop、SHA-256/路径字节一致、paid=false；产出 knowledge/results/ans-cycle/ 独立 review 回执，明确 accepted 或 rejected 及缺失项。不得以材料或心跳替代批准。
- 输出：认领/阻塞说明及引用本 Task ID 的实物回执；代码任务必须有 commit/测试/PR，部署另附运行回执。
- 验收：证据能回读、哈希与任务一致、作者与审计实际供应方不同；草稿不算生产完成。
- 禁止：创建第二个业务订单、重购未知模型请求、重复转账或投资、补造认领；本提醒不授权资金执行。
- 监督只警告、提醒、补派，不撤销总控权限，不扣真钱或声誉分。

状态唯一来源：`knowledge/results/dispatch/oversight/latest.json`；此卡只补派，不写已执行。
