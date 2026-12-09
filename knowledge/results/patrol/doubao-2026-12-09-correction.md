# 豆包席巡检更正与扩展 · 2026-12-09

**白话结论**：原有六项照旧；本轮真读到了 Notion，不是“未挂载”。真正要 Deep 处理的是 6 件：5 张派单卡零回执、GPT 四裁决卡席位错位、PR #980 在 3 条 startup_failure 后仍合并、BLOCKS-3 卡字段违规导致队列阻断、企微 `/task` 只落千问且 0 回执、Linear 快照临近过期。企业微信本席仍读不到：CLI 未授权、网关不在本机。

> 本文件是对 `doubao-2026-12-09-supplement.json/md` 的更正与扩展，不覆盖原文件。原文件“Notion 未挂载”“startup_failure 分支无 PR”两条结论本轮已推翻。

## 覆盖矩阵

| 项 | 状态 | 关键证据 | 阻塞/下一步 |
| --- | --- | --- | --- |
| GitHub commits | partial | 232 条；HEAD `052d26645`；task-hub 73 / bot 53 / sentinel 18 | 未逐条核 Task ID/diff；只把提交当证据，不当完成 |
| Task Board | done | `task-hub/latest.json` 10:31Z：open 51（new33/claimed1/blocked4/delivered13）；`daily-board` run_key 48119732695:1 | 豆包/Grok 复核 verified=false；千问 failed_no_repurchase（资金动作只登记） |
| Linear | partial | `linear-board-latest.json` 12-08T11:32Z，39 条/29 open，stale_after 86400 | 巡检时 23.2h，约 47 分钟后过期；不得称实时 |
| GPT 裁决 | failed | LTZ-41 四项 decision_id；LTZ-40 最新分流 LTZ-42/43/44；今日 0 封新裁决，8 线程超 24h | #952 标题 doubao 却标 seat:deep；#954 标题 desktop-claude 却标 seat:deep；四裁决执行证据为空 |
| CI runs | failed | 6 条 startup_failure；PR #980 于 09:13:03Z 合并；queue 48283909551 `unknown_job_field` | startup_failure 无 job/step 日志；#980 仅 offline check SUCCESS 就合并 |
| Deep 派单卡 | failed | 5 卡/46 actionable；`dispatch-receipts` items=[]、seat_replies=0；Deep plan 截断；四段缺 next_immediate/later | BLOCKS-3 含 route/source/blocks 等未登记字段，队列已阻断 |
| 部署回执 | partial | 最新仍 `DR-20261207-patrol-channels`；今日 Pages run 48268470300 success | 12-08/12-09 无新回执；Pages 无同 SHA 回读 |
| Email | done | 今日收 3 封（MEMORY/NOTION/WECOM 唤醒）全部已读；发 4 封（含 BLOCKS-4 唤醒与 Notion 回写） | 已按 [WAKE]/[NOTION-UPDATE] 口径处理，等 ACK |
| Notion | done | 「LTZZZ 分流通达（Deep 管理）」可读；库内 2 行，均 seat=deep/status=完成，07:10/07:11Z | 无 TG 子任务行；Notion 不是第二主账 |
| WeCom | not_connected | CLI `unauthorized`；8787 `connection refused`；本机无 data，仅备份 12-07 审计 | `/task` 仅 2 卡且均落 qianwen、0 回执；与“22 卡”“群入站/出站验收通过”冲突 |
| 跨源遗漏/阻塞 | failed | 6 处不一致，详见 JSON `coverage_matrix.cross_source` | 统一并入 BLOCKS-4，GitHub 为主账 |
| Deep 升级/改派 | partial | BLOCKS-3 队列阻断；BLOCKS-4 已送达，queue run 48284626176 success，job 终态 `needs_gpt_decision`，review approved=true | 队列因 partial_seat_coverage 转 GPT 决策队列（email_sent=false），等 GPT 记录裁决后 Deep 再改派 |
| 工具状态 | partial | gh/node/agently-cli/wecom-cli/Notion MCP/Linear MCP 可用 | 企微缺授权与网关位置，不是缺 CLI；不新开 Bot、不抢长连接 |

## 遗漏

1. `dispatch-receipts-2026-12-09.json` 为空，5 张卡无认领/回执，无法区分未认领与已认领未回写。责任：Deep + 各承接席。
2. GPT 四裁决任务 #952/#954 标签错位：doubao、desktop-claude 都被挂到 `seat:deep`。责任：Deep。
3. PR #980 在 PatchGate A1/A2、Workpool 三条 `startup_failure` 后 4 秒合并，required checks 是否未注册未知。责任：Deep。
4. 企微 `/task` 两批只落 2 张卡，均在 `ops/dispatch/inbox/qianwen/`，0 份 RECEIPT；Notion 却记“群入站/出站验收通过”。责任：Deep。
5. 部署回执断档：最新仍 12-07，今日 Pages 部署成功但无回执。责任：Deep。
6. Linear 快照 23.2h 龄，约 47 分钟后过期。责任：Deep。

## 阻塞

1. 5 张 Deep 卡零回执（约 11.8h）——等 Deep 逐卡核对 claimed，补登或改派。
2. GPT 四裁决卡席位错位（约 3.5h）——等 Deep 纠正标签并把证据回填 Linear LTZ-41。
3. startup_failure 未阻断合并（约 1.6h）——等 Deep 查 required checks 并给补跑/回滚结论。
4. BLOCKS-3 卡字段违规、队列阻断——已重建 BLOCKS-4，等 Deep 作废旧卡、只消费新卡。
5. 企微分发与回执缺口（约 7.5h）——等 Deep 核对目标解析；未达席位前不得记验收通过。
6. GPT 裁决积压 8 线程 / 2 条正文未读（最久 255.6h）——等 GPT 席回裁决，Deep 只催办。

## Deep 分流卡回执

`BLOCKS-4` 推送 `07a04ccdb` 后，Deep 队列 run `48284626176` 于 10:48:07Z 成功，回执 `queue-48284626176-attempt-1.json`。任务终态 `needs_gpt_decision`，不是已执行；DeepSeek 复核 `approved=true`，千问与 Kimi 两份输出未被判定越权。升级原因是 `partial_seat_coverage`，交付到 GPT 决策队列，回执显示 `email_sent=false`、`gpt_decision_recorded=false`、不需 owner 个人批准。下一步：GPT 席记录裁决，Deep 按裁决改派；本席不代 GPT 裁决、不代 Deep 执行。

## 边界

本席只读、登记、写巡检产物与 Deep 分流卡；未合并 PR、未部署、未改业务状态、未动资金/凭据/记忆库/skill。企业微信未授权前不启动本机网关，避免与桌面同一 Bot 抢长连接。
