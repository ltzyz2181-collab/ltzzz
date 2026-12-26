# 豆包巡检补查 2026-12-26

本文件只承接主报告之外的补查证据；主报告 `doubao-2026-12-26.json` / `.md`。

## S1 PR #1247 startup_failure（partial）

**证据**：PR head 208a0621、open、非 draft、mergeable=null、review_decision=null；head 208a0621 的 3 个 startup：51835160341 patchgate-a1.yml、51835161502 patchgate-a2-base-checks.yml、51835159052 workpool.yml，均 12/25T19:17Z、event=pull_request_target、pull_requests=1、jobs=0、attempt=1；旧 head 9b179c2 的 4 个 startup：51749739739/51749742950/51749741384/51749756348，12/25T07:45Z。三工作流自 12/22T05:13Z 起在 claude/okx-xai-roundtrip-20261218、workbuddy/old-batch-originals-checklist-20261222、claude/okx-p1-fix-20261225 等分支反复 startup_failure。

**说明**：startup 不是 test failure；pull_requests 非空且 jobs=0，先查 workflow/run/Actions 设置，不能归因 PR 代码。owner 批前应有解释。

## S2 Notion 12/26 页跨源（partial）

**证据**：page 44259f61-bb4f-8192-b958-d713e7db89c0，edited 2026-12-26T02:00:01.011Z，状态进行中，席位/来源/证据/阻塞空；正文称 DSH 分流全文见 patrol-20261226.md，仓库无该文件，dsh/triage/2026-12-26.json 也不存在；页称 WeCom 可到 12-30 下午，实测桌面 message 850003；页称豆包报 #1190 部署，GitHub #1190 是 PR deep(auto) DEEP-SUPERAGENT-20261220-ISSUE-1178（merged 12/20T04:10:22Z、merge fd25c1253），无 DR；LTZ-10 页写 21:02 CST，snapshot 11:34 CST。

**说明**：Notion 只能作线索；以仓库、GitHub API、CLI 实测为准。四项都不当完成证据。

## S3 WeCom 两处状态（partial）

**证据**：vm：wecom 1.1.0，auth=unauthorized，127.0.0.1:8787/health refused，message aibot sessions list 893201/893999；桌面：wecom 1.1.0，auth=authorized，/health 200、connected/authenticated/orchestratorConfigured=true、seatTokenCount=12、tasks received1/routed3/running0/blocked0/done31/failed5，但 message sessions list 850003 authorization expired。两张旧 /task 卡 ops/dispatch/inbox/qianwen/ORCH-20261208-191707-qianwen.md、ORCH-20261208-192036-qianwen.md，无 -RECEIPT.md。

**说明**：云主机 not_connected，桌面消息权限过期；CLI auth 不等于消息 API 可用。不扫码、不启动 gateway 抢 Bot 长连接。

## S4 GPT/邮件快照与日报版本（partial）

**证据**：ruling-tracker 12/24T22:49:51Z（27.7h）；mail-126 12/24T22:49:51Z、400 扫描/50 头部、body_read=false；mail-intake 12/25T06:17:28Z（20.2h）、agent_mail=not_configured_deferred；daily-merge 12/26T01:16:24Z，counts ordinary 4/owner 0/intake 19h，email 字段无 status/message_id/sent_at；send-2026-12-26 00:34:31Z，delivered_readback_ok，message_id <179824521701.2806.5061081066816021484@126.com>，counts ordinary 3/owner 1/intake 0h，body sha 5f0d6419…，当前 daily-merge body a6d9aa4c…，subject sha 相同。 另有 knowledge/results/deep-superagent/mail-imap-deep-2026-12-26.json 02:38:47Z，status=ok、20 条、window_days=1、bodies_persisted=false；该箱为 306122054@qq.com，含 12/26 日报与 xai 回执，needs_rulings 仅淘宝退款终态，不是 126 裁决箱。

**说明**：当前正文未再发；不能用 send receipt 证明当前日报已发。4 个 needs_gpt job 的 escalation email_sent=false。

## S5 GitHub/Task Hub 差额（partial）

**证据**：GitHub open issues=162；Task Hub open=121；差额 41。Task Hub 是任务标签/任务卡读出，不等于全量 issue。

**说明**：未把 41 全列遗漏；只记覆盖差，待 Deep 说明是否有非任务 issue。
