# 千问监督补派 / 原任务 CONTROL-2026-12-31-deepseek

- Task ID: `CONTROL-2026-12-31-deepseek`
- Idempotency-Key: oversight:CONTROL-2026-12-31-deepseek
- 补派时间：2026-12-31T14:01:23.420Z
- 补派来源：千问监督规则执行器；不是千问模型本人接单，也不是 Claude 原生派单。
- 原派单责任：gpt；执行席：deepseek；监督：qianwen。
- 状态：reminder_assigned_waiting_acceptance；问题：claim_missing
- 原截止时间：2026-12-31T22:00:00+08:00
- 输入：knowledge/results/control/2026-12-30.json
- 目标：复用监督材料中最近一个 ANS DeepSeek engineering_completion_unverified 的原 Task ID。只读核对该任务最新回执、相关脚本/源码与实际结果文件，产出 knowledge/results/ans-cycle/<原ID>-reconciled.json，字段含 execution_identity、provider/model、source_commit、sha256、finish_reason、status、blockers。量测：文件存在、sha256 与路径实际字节一致；status 只能写 verified 或 blocked，未见到部署/验收回执不得写 deployed/submitted。
- 输出：认领/阻塞说明及引用本 Task ID 的实物回执；代码任务必须有 commit/测试/PR，部署另附运行回执。
- 验收：证据能回读、哈希与任务一致、作者与审计实际供应方不同；草稿不算生产完成。
- 禁止：创建第二个业务订单、重购未知模型请求、重复转账或投资、补造认领；本提醒不授权资金执行。
- 监督只警告、提醒、补派，不撤销总控权限，不扣真钱或声誉分。

状态唯一来源：`knowledge/results/dispatch/oversight/latest.json`；此卡只补派，不写已执行。
