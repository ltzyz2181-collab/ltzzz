# 千问监督补派 / 原任务 CONTROL-2026-12-31-doubao

- Task ID: `CONTROL-2026-12-31-doubao`
- Idempotency-Key: oversight:CONTROL-2026-12-31-doubao
- 补派时间：2026-12-31T14:01:23.420Z
- 补派来源：千问监督规则执行器；不是千问模型本人接单，也不是 Claude 原生派单。
- 原派单责任：gpt；执行席：doubao；监督：qianwen。
- 状态：reminder_assigned_waiting_acceptance；问题：claim_missing
- 原截止时间：2026-12-31T22:00:00+08:00
- 输入：knowledge/results/control/2026-12-30.json
- 目标：接 DeepSeek 上面的 ANS 对账产物做异提供商独立审核，复用原豆包 ANS 任务 ID。只读复核被审文件并产出 knowledge/results/ans-cycle/<原ID>-review.json，字段含 reviewer_actual_model、reviewed_sha256、verdict=accepted/rejected、blockers。量测：文件存在、reviewed_sha256 与 DeepSeek 产物一致；若缺签名、回读或哈希不匹配则写 rejected，不写“已验收/已奖惩”。
- 输出：认领/阻塞说明及引用本 Task ID 的实物回执；代码任务必须有 commit/测试/PR，部署另附运行回执。
- 验收：证据能回读、哈希与任务一致、作者与审计实际供应方不同；草稿不算生产完成。
- 禁止：创建第二个业务订单、重购未知模型请求、重复转账或投资、补造认领；本提醒不授权资金执行。
- 监督只警告、提醒、补派，不撤销总控权限，不扣真钱或声誉分。

状态唯一来源：`knowledge/results/dispatch/oversight/latest.json`；此卡只补派，不写已执行。
