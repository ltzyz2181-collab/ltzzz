# 千问监督补派 / 原任务 CONTROL-2026-12-10-deepseek

- Task ID: `CONTROL-2026-12-10-deepseek`
- Idempotency-Key: oversight:CONTROL-2026-12-10-deepseek
- 补派时间：2026-12-10T14:01:22.206Z
- 补派来源：千问监督规则执行器；不是千问模型本人接单，也不是 Claude 原生派单。
- 原派单责任：gpt；执行席：deepseek；监督：qianwen。
- 状态：reminder_assigned_waiting_acceptance；问题：claim_missing
- 原截止时间：2026-12-10T22:00:00+08:00
- 输入：knowledge/results/control/2026-12-09.json
- 目标：复用原 Task ID ANS-2026-12-08-deepseek，只处理其 engineering_completion_unverified。先 latest 读取对应 ans-cycle 回执与 ops/deploy-receipts 最新记录；若线上任务板可认领，真实认领确认后才执行，不伪造 claim_verified。交付 knowledge/results/ans-cycle/2026-12-08 不可变工件，记录实际 provider/model、源 commit、finish_reason、usage（未知为 null），并按同一路径字节绑定 SHA256。实物交付：回执文件路径+哈希、真实测试命令与通过/失败数、blockers 与 next_action；未通过不得标记 deployed 或已验收。
- 输出：认领/阻塞说明及引用本 Task ID 的实物回执；代码任务必须有 commit/测试/PR，部署另附运行回执。
- 验收：证据能回读、哈希与任务一致、作者与审计实际供应方不同；草稿不算生产完成。
- 禁止：创建第二个业务订单、重购未知模型请求、重复转账或投资、补造认领；本提醒不授权资金执行。
- 监督只警告、提醒、补派，不撤销总控权限，不扣真钱或声誉分。

状态唯一来源：`knowledge/results/dispatch/oversight/latest.json`；此卡只补派，不写已执行。
