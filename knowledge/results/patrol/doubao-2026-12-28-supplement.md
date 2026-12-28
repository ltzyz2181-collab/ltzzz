# 豆包席巡检补查 2026-12-28

- **UUMit**：今日已由另一豆包进程发出两封回执（UUMIT-BUY-20261227、UUMIT-BUY2-20261228），均未下单、未扣积分、未付款；本巡检不重复购买、不触资金。
- **Notion**：12/28 页可读（page 44459f61-bb4f-81dc-a1db-d2949f375799，last edited 2026-12-28T02:03:58.732Z），但仓库无 `dsh/triage/2026-12-28.json`、无 `patrol-20261228.md`，`send-2026-12-28.json` 又在 00:36:21.957Z 已 sent；页面“08:36 日报未见”与事实冲突。
- **企业微信**：云主机 `unauthorized`；桌面 `authorized` 但 8787 拒连，只能列 3 个会话（最后消息 12/26 11:37:45），不能读正文/任务卡；未启动本机 gateway。
- **CI 根因**：Small payment 两次 jobs=0 无日志；PR #1157 四个 startup_failure 均 jobs=0 无 job 日志；队列桥 ref `d133f904...` 本地/远端 absent，后续 MODULE_NOT_FOUND，属可追的 checkout 触发面。
- **已闭环登记**：登记文件 677 行，末条为 2026-12-17；12/25-12/28 未登记，本轮不把 12/25-12/27 已闭环项重复列为遗漏。
- **Linear**：快照 59 项（2026-12-27T06:46:46Z），live 66 项，新增 LTZ-60..LTZ-66，LTZ-10 12/27T13:02Z 更新未入快照。
- **BLOCKS 卡回执**：queue run 52214907417 success；execution 19ce16b2-10ae-4027-a03c-661931655164；job needs_gpt_decision、terminal=true、accepted=false、model_calls=5；doubao 复核输出被截断（unjudged），不是业务验收。
- **巡检邮件**：Deep `[WAKE][seat:deep] 2026-12-28 豆包巡检阻塞` @03:16:20Z `msg_lRLJZoEdIh-Jof-0atXsCapJs3VUyNJK6axaf_lFZ3qL6A`；owner `[LTZZZ][巡检] 豆包 2026-12-28 阻塞与遗漏` @03:16:49Z `msg_HrLAxnmdUskk6v4T2ow_I9MHnFWJ3c4Qm4ZnHnsNJi76WQ`。
- **公开仓库敏感回执**：public 仓库跟踪 `uumit-order-settle-receipt.json`（commit 9a9364c89），字段含 `settlement_amount`/`wallet_ut_balance_after`/`order_no`；只登记，未改动。
