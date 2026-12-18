# 千问监督补派 / 原任务 DAILY-2026-12-18-deepseek

- Task ID: `DAILY-2026-12-18-deepseek`
- Idempotency-Key: oversight:DAILY-2026-12-18-deepseek
- 补派时间：2026-12-18T14:01:26.693Z
- 补派来源：千问监督规则执行器；不是千问模型本人接单，也不是 Claude 原生派单。
- 原派单责任：gpt；执行席：deepseek；监督：qianwen。
- 状态：reminder_assigned_waiting_acceptance；问题：engineering_completion_unverified
- 原截止时间：2026-12-18T22:00:00+08:00
- 输入：knowledge/results/daily-board/2026-12-18.json、knowledge/results/daily-board/artifacts/2026-12-18-deepseek-52b1b46df7413b72d86c1804dd5725a75345bfd9cdac758d1901376e76a734a9.json
- 目标：只读复核ANS-2026-12-16-deepseek：读取knowledge/results/ans-cycle/对应回执与源码commit，核对task_id、claim_verified、submitted_pending_review、hash与路径绑定实际字节、finish_reason=stop及完成标记、accepted=false。在knowledge/results/ans-cycle/写一份无密钥复核回执（JSON+MD），逐项标verified/unverified/blocked，不调用付费模型、不生成新ANS内容。量测：复核件存在且字段齐全，未把pending_review写成verified。
- 输出：认领/阻塞说明及引用本 Task ID 的实物回执；代码任务必须有 commit/测试/PR，部署另附运行回执。
- 验收：证据能回读、哈希与任务一致、作者与审计实际供应方不同；草稿不算生产完成。
- 禁止：创建第二个业务订单、重购未知模型请求、重复转账或投资、补造认领；本提醒不授权资金执行。
- 监督只警告、提醒、补派，不撤销总控权限，不扣真钱或声誉分。

状态唯一来源：`knowledge/results/dispatch/oversight/latest.json`；此卡只补派，不写已执行。
