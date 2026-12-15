# 千问监督补派 / 原任务 CONTROL-2026-12-15-deepseek

- Task ID: `CONTROL-2026-12-15-deepseek`
- Idempotency-Key: oversight:CONTROL-2026-12-15-deepseek
- 补派时间：2026-12-15T14:01:20.909Z
- 补派来源：千问监督规则执行器；不是千问模型本人接单，也不是 Claude 原生派单。
- 原派单责任：gpt；执行席：deepseek；监督：qianwen。
- 状态：reminder_assigned_waiting_acceptance；问题：claim_missing
- 原截止时间：2026-12-15T22:00:00+08:00
- 输入：knowledge/results/control/2026-12-14.json
- 目标：复用 ANS-2026-12-13-deepseek。读取 knowledge/results/ans-cycle/2026-12-13 全部回执和 ops/dispatch/oversight/ANS-2026-12-13-deepseek.md，核验真实模型输出、finish_reason=stop、完整结束标记、provider/model、源commit、文件SHA256与字节一致。通过则写 knowledge/results/dispatch/oversight/ANS-2026-12-13-deepseek-closure.json，含 check_passed,total_items,blocked,nontruncated_count,source_commit,artifact_sha256；失败写 blockers 与 next_action。量测=JSON字段非空且可回读；哈希绑定实际文件。禁止新建Task ID、新增付费调用、改动资金/钱包。
- 输出：认领/阻塞说明及引用本 Task ID 的实物回执；代码任务必须有 commit/测试/PR，部署另附运行回执。
- 验收：证据能回读、哈希与任务一致、作者与审计实际供应方不同；草稿不算生产完成。
- 禁止：创建第二个业务订单、重购未知模型请求、重复转账或投资、补造认领；本提醒不授权资金执行。
- 监督只警告、提醒、补派，不撤销总控权限，不扣真钱或声誉分。

状态唯一来源：`knowledge/results/dispatch/oversight/latest.json`；此卡只补派，不写已执行。
