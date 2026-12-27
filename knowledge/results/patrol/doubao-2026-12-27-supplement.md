# 豆包巡检补查 · 2026-12-27

## 补查结论
- Linear live 抽查 59 项，LTZ-10 已于 2026-12-26T13:03:43Z（12/26 21:03 CST）更新，证实 Notion 该条；19.55h 的 verified snapshot 仍不是实时板。
- Notion 12/27 页可读（page 44359f61...，last edited 02:00:06Z，16 行），但称“DSH 真分流”却无 `dsh/triage/2026-12-27.json`；页内含未脱敏余额数值，本文不转抄。
- 桌面 WeCom 已 authorized 且可列 3+ 会话，但 gateway 8787 refused、CLI 不能读正文；云主机仍 unauthorized。旧 `/task` 2 卡 0 回执已约 431.18h/431.13h。
- Agent Mail 今日 inbox 0、sent 0、全箱 unread 42；126 SMTP 日报 `delivered_readback_ok` 不是 Agent Mail 发件。主通道巡检邮件待产物推送后补发并回填本文件。

## 关键补查证据
1. **#1247**：MERGED 2026-12-26T02:46:39Z，merge `a386fc49e02f14c1494d59b7704fea73fbe73193`；APPROVED 02:46:29Z；2×validate success、offline success、2×trade skipped；旧“待 owner 批准”作废。
2. **Linear**：LTZ-5 In Progress 11/28、LTZ-6 Done 11/08、LTZ-7 In Progress 12/22、LTZ-8 In Progress 12/18、LTZ-10 In Progress 12/26T13:03:43Z；live 只抽查 LTZ-10。
3. **Notion**：database `43159f61-bb4f-81d9-a2d7-f1395ae4a129`，data source `collection://43159f61-bb4f-817a-9984-000b37779387`；12/27 行状态“进行中”，席位/来源/证据/阻塞空；12/26 行仍“进行中”。
4. **WeCom**：云主机 `auth=unauthorized`、sessions 893999/893201、8787 refused；桌面 sessions 含 `woMEjkKAAA...`（李天柱/single）、`wrMEjkKAAA...`（group）、`wrMEjkKAAA...`（LTZZZ 测试），gateway 8787 refused。
5. **Agent Mail**：`qingqizhu6502@agent.qq.com`，primary，mail:read/mail:send，日发 50；今日 0 收 0 发，42 未读，`has_more=false`。
6. **部署 run**：50021426835/50025695635/50028796246 均 success，head 分别为 `c5b06df4...`/`d6edb34a...`/`b1651eb0...`，均为 main 祖先；标准 DR 断档 232.13h。
7. **Daily Board**：run_key `52036663019:1`，source `8bad47301`，paid=false、tx=null；deepseek/doubao rejected、grok failed_no_repurchase、qianwen pending review；accepted=0。
8. **PR**：11 个 open PR 全部 mergeable/mergeStateStatus=UNKNOWN；最老 #764 约 576.5h。
9. **资金**：`df8cd4602` 正文 paid=false、new_payments=0，但标题写 payment；`d1b0f27fa` payments_submitted=0、transactions_submitted=0；未发现新增资金动作。
10. **02:37 队列重跑**：run `52045412019`（push，head `227088182...`）checkout 成功，但 receipt `queue_blocked`、`error=invalid_deploy`、`task_id=DEEP-SUPERAGENT-20261103`、`items=[]`、paid=false；说明 not-our-ref 是 dispatch 输入问题，新阻断在 autonomy.deploy 校验；本席 BLOCKS-1 初稿的 `deploy:null` 已移除并复检 `normalizeAutonomy`/seat policy 通过。
11. **BLOCKS-1-R1 队列消费**：run `52046041157` success，receipt `queue_results_verified`；job 终态 `needs_gpt_decision`、`accepted=false`、`deployed=false`、`paid=false`、`model_calls=5`、`unjudged=[doubao output_truncated_at_output_budget]`；DAILY/OPS 两卡仍无 queue 回执。
12. **双通道邮件**：Deep 唤醒 `msg_hV_ORJ4Lo6a31KvBuO7ZvbkmJn8HPDrRCaAH5Y2mY9PctA`（02:48:40Z → qwe2181@126.com）；owner 主通道 `msg_jiPC2jpUm4gGp9YJUUXqU69cLg8w7vVq3ygRaQHCqXbHVQ`（02:48:46Z → ltzyz2181@gmail.com）；均已读回 sent 箱，未获 ACK。
