# 千问监督补派 / 原任务 CONTROL-2026-12-15-doubao

- Task ID: `CONTROL-2026-12-15-doubao`
- Idempotency-Key: oversight:CONTROL-2026-12-15-doubao
- 补派时间：2026-12-15T14:01:20.909Z
- 补派来源：千问监督规则执行器；不是千问模型本人接单，也不是 Claude 原生派单。
- 原派单责任：gpt；执行席：doubao；监督：qianwen。
- 状态：reminder_assigned_waiting_acceptance；问题：claim_missing
- 原截止时间：2026-12-15T22:00:00+08:00
- 输入：knowledge/results/control/2026-12-14.json
- 目标：复用 DAILY-2026-12-13-doubao。作为异provider独立审核 DeepSeek 当日 ANS/日课闭项回执及源文件，核验 finish_reason、完成标记、源commit、SHA256绑定，不修复不部署。产出 knowledge/results/dispatch/oversight/DAILY-2026-12-13-doubao-review.json，含 review_total,review_pass,review_reject,evidence_sha256 和 accepted/rejected/revision_required；未验证写 unverified。量测=上述字段非空且回读成功，拒绝项附原因。不新增付费模型/定时/资金操作。
- 输出：认领/阻塞说明及引用本 Task ID 的实物回执；代码任务必须有 commit/测试/PR，部署另附运行回执。
- 验收：证据能回读、哈希与任务一致、作者与审计实际供应方不同；草稿不算生产完成。
- 禁止：创建第二个业务订单、重购未知模型请求、重复转账或投资、补造认领；本提醒不授权资金执行。
- 监督只警告、提醒、补派，不撤销总控权限，不扣真钱或声誉分。

状态唯一来源：`knowledge/results/dispatch/oversight/latest.json`；此卡只补派，不写已执行。
