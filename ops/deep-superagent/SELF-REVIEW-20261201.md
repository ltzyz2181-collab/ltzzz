# Deep 自检与检讨（2026-12-01）

## 结论（先答三问）

1. **能不能自动读邮件**：能，且今天跑了。`deep-superagent-daily` 00:31Z 运行 success，`mail-intake/latest.json` 记录 `status=ok, gmail=ok, agent_mail=ok, qq=not_configured`，open_items=200。
2. **能不能自动回邮件**：发信从今天起是自动的（00:30Z 与 01:07Z 两次机会，同日去重）；今天已真实发出并回读 126 发件箱。**回信到具体线程**仍只做了“判重与待办标记”，5 条 `answered_but_unread` 今天没有逐条消费，见下。
3. **明天还要不要你来催**：不需要。判据只有一条：`knowledge/results/deep-superagent/daily-merge/send-<日期>.json` 的 `status` 是否为 `sent`。没发出去时该文件不会写成 sent，不会假装发过。

## 今天实际做了什么（可核验）

- 派单：今日 4 张卡在 main 上——`DEEP-SUPERAGENT-20261201-DAILY-1/2`、`OPS-1`、`ISSUE-749`；#749 卡由派单桥生成并被队列消费（run 46607461074 success）。
- 发信：126 发件箱可回读到今日 2 封日报（08:24Z 与 08:27Z），`To ltzyz2181@gmail.com`、`Cc 306122054@qq.com`，SMTP 250、`refused_count=0`。
- 读信：intake 成功（见上）；Gmail 今日裁决类回信计数 0。
- 月度技能迭代：`knowledge/results/skill-iteration/2026-12.json` 已于 11-30 23:56Z 生成并发出（3 条提案，awaiting_gpt_decision）；今天追加 P4（见 addendum）。
- 修掉的真实故障：日报曾经“生成了但发不出”——`send-mail.py` 把非 relay 调用降级为文件队列，而 relay 的 30 分钟 cron 没有触发，队列 7 小时无人消费。今天改为两个日报工作流在固定 scope 内直发，并共用同一份回执判重。

## 没做到的部分（不找借口）

1. **5 条 answered_but_unread 没有逐条消费**。这 5 条在 Agent Mail 通道（`msg_` 前缀），消费需要 `agently-cli`；本机和 GitHub CI 都没有这个 CLI，只有云主机有。今天直连 Gmail IMAP 是通的（login OK，INBOX 6408 封），所以 Gmail 侧不是瓶颈；瓶颈是 Agent Mail 侧的读取工具不在本机。
2. **月度迭代的 Deep 复核没拿到结果**。`DEEP-SKILL-ITER-202612-01` 的 worker 返回空骨架（`invalid_deepseek_plan`，model_calls=3），按纪律记为 not_returned，没有拿别的席位顶替。这是执行失败，不是没派。
3. **#749 的“开工”还差一步**：卡已派出，Deep 路由判为 `needs_gpt_decision`，需要 GPT 一句“按提案直接实现”。判定逻辑层面已修掉关键词误挡（新增 45 条回归，含 #749 原卡面）。

## 为什么“天天同样问题”

因为之前只有“发现问题”的通道，没有“发不出去就 fail”的硬约束：发信失败只写一条 `queued_file`，没人再读它。今天补的是硬约束：缺证据也发、发信失败不回滚主任务、回执必须落 main、两个工作流互为兜底。

## 明天的时间表

- 08:30（北京）`deep-superagent-daily` 派卡并发日报（126 → gmail，抄送共享箱）。
- 09:07（北京）`daily-ops-report` 兜底；若 08:30 已发，看到 `status=sent` 直接跳过，不重复。
- 任何一天 09:30（北京）仍没有 `status=sent`，即为故障，不需要你判断。
