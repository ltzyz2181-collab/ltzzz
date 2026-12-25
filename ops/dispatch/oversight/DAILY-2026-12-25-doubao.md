# 千问监督补派 / 原任务 DAILY-2026-12-25-doubao

- Task ID: `DAILY-2026-12-25-doubao`
- Idempotency-Key: oversight:DAILY-2026-12-25-doubao
- 补派时间：2026-12-25T14:01:22.511Z
- 补派来源：千问监督规则执行器；不是千问模型本人接单，也不是 Claude 原生派单。
- 原派单责任：gpt；执行席：doubao；监督：qianwen。
- 状态：reminder_assigned_waiting_acceptance；问题：review_missing
- 原截止时间：2026-12-25T22:00:00+08:00
- 输入：knowledge/results/daily-board/2026-12-25.json、knowledge/results/daily-board/artifacts/2026-12-25-doubao-1c7e4dd0dbac8649b034b9ec978ae2e786bf11a19458cde7b7542f02f29d4e48.json
- 目标：复用 ANS-2026-12-24 原豆包审核任务：读取 DeepSeek 修复回执与测试输出，逐项核验源 commit、finish_reason、sha256 与测试数字后写独立审核回执 accepted=true/false；未通过保持 pending_review，不结算奖惩；不重生成、不新增模型调用、不编造哈希。
- 输出：认领/阻塞说明及引用本 Task ID 的实物回执；代码任务必须有 commit/测试/PR，部署另附运行回执。
- 验收：证据能回读、哈希与任务一致、作者与审计实际供应方不同；草稿不算生产完成。
- 禁止：创建第二个业务订单、重购未知模型请求、重复转账或投资、补造认领；本提醒不授权资金执行。
- 监督只警告、提醒、补派，不撤销总控权限，不扣真钱或声誉分。

状态唯一来源：`knowledge/results/dispatch/oversight/latest.json`；此卡只补派，不写已执行。
