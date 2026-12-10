# 千问监督补派 / 原任务 CONTROL-2026-12-10-doubao

- Task ID: `CONTROL-2026-12-10-doubao`
- Idempotency-Key: oversight:CONTROL-2026-12-10-doubao
- 补派时间：2026-12-10T14:01:22.206Z
- 补派来源：千问监督规则执行器；不是千问模型本人接单，也不是 Claude 原生派单。
- 原派单责任：gpt；执行席：doubao；监督：qianwen。
- 状态：reminder_assigned_waiting_acceptance；问题：claim_missing
- 原截止时间：2026-12-10T22:00:00+08:00
- 输入：knowledge/results/control/2026-12-09.json
- 目标：复用原 Task ID DAILY-2026-12-08-doubao，对 DeepSeek 的 ANS 2026-12-08 工件做异提供商独立审核（只读，不重新生成、不调用付费模型）。核查：finish_reason=stop 与 completion marker、claim_verified 与线上任务板状态一致、工件 SHA256 与实际字节一致、delivery_status 是否仅为 pending_review 而非 accepted。输出 knowledge/results/audit/doubao-2026-12-08-ans.md，写明审核 commit、量测命令/结果、accepted/rejected 及理由；无法读取真实工件则写阻塞，不把内部积分、mock、心跳或 pending 当通过。
- 输出：认领/阻塞说明及引用本 Task ID 的实物回执；代码任务必须有 commit/测试/PR，部署另附运行回执。
- 验收：证据能回读、哈希与任务一致、作者与审计实际供应方不同；草稿不算生产完成。
- 禁止：创建第二个业务订单、重购未知模型请求、重复转账或投资、补造认领；本提醒不授权资金执行。
- 监督只警告、提醒、补派，不撤销总控权限，不扣真钱或声誉分。

状态唯一来源：`knowledge/results/dispatch/oversight/latest.json`；此卡只补派，不写已执行。
