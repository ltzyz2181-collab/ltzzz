# 豆包巡检补报 2026-12-23（10:21 增补）

1. 10:21 是同日二次触发，只做增量复核；08:31–08:48 主报告已交付，主通道邮件已发，本轮不重复发主通道邮件、不重复建 BLOCKS 卡。
2. 新证据：DSH 在 09:58 CST 写了 Notion 行 `DSH-DAILY-PATROL-20261223`，Slack 只读桥 `run 51217151842` 成功读回 3 条；但 `Daily Agent Tasks` 09:58 运行失败，仓库没有 `knowledge/results/dsh/triage/2026-12-23.json`，Slack 桥明确“只进 artifact、未落仓库、未派单”。
3. 所以当前是“看到了 DSH 分流记录，未收到正式豆包任务卡”；另有 CONTROL 超期约 12.3h、GPT 2 条超 24h、WeCom 未授权、部署标准回执仍断在 12/17。

## 固定 13 行覆盖矩阵

| 行 | 状态 | 证据 | 备注 |
|---|---|---|---|
| GitHub commits | ok | 08:48 后 26 个提交；origin/main `3190e414e`；collab 9 / task-hub 6 / bot 5 / sentinel 2 / intake 2 / report 1 / Doubao 1 | 原始仓库脏工作树未 reset/clean，使用 detached clean worktree |
| Task Board | ok | `latest.json` generated_at `2026-12-23T02:16:38.266Z`；open 112；new 68 / blocked 19 / lease_expired 4 / delivered 19 / claimed 2；deep 75、desktop-claude 27、doubao 1 | GitHub open issue 152 / PR 12 |
| Linear | partial | `native_linear_api_read` 快照 read_finished_at `2026-12-22T07:14:16.614Z`，约 19.1h；LTZ-8/7/5 In Progress，LTZ-6 Done | 临近 24h stale，不是实时板；未写回 |
| GPT decisions | partial | tracker generated `2026-12-22T03:05:11.085Z`，约 23.3h；threads 9 / answered 6 / pending 3 / over24h 2；今日无新裁决 | tracker 临近 stale；仍等 GPT，不用 owner 批准代替 |
| CI runs | failed | 24h 576：success 293 / failure 14 / cancelled 18 / startup 11；新增 Dispatch Sentinel `51214121861` 失败步骤“落盘”、Daily Agent Tasks `51223506925` 失败步骤“Reconcile committed deliveries without model calls”；3 个 startup 在 PR #1220 | 只读 run 摘要，未下载完整失败日志；startup 先记触发面问题 |
| Deep dispatch cards | partial | 当日 3 张 DAILY-1/OPS-1/DOUBAO-BLOCKS-1；主 queue `51209025325` 失败；BLOCKS queue `51211074543` success 但 job `needs_gpt_decision`、accepted=false；无标准 `daily-2026-12-23.json` | `daily-merge/2026-12-23.json` 存在，generated_at=null；queue 成功不等于交付 |
| deployment receipts | partial | 标准 `DR-*` 最新仍 12/17；WEP3 与 Deep deploy 各有 source_commit/run 证据 | 12/18–22 标准回执断档未补 |
| Email | ok | 12/23 inbox 1、sent 4；本席巡检 2 封（00:47:38Z / 00:47:39Z）；另 2 封为 Slack/EXT 工作流回执；全箱未读 42 | 重试后 `agently-cli +me` 成功；无新 Deep ACK |
| Notion | ok | 13 行：完成 4 / 阻塞 6 / 进行中 2 / 未标状态 1；DSH 行 last edited `2026-12-23T01:58:43.575Z`，正文空 | DSH 行无状态/席位/证据/阻塞；本轮只读 |
| WeCom | not_connected | `wecom-cli 1.1.0` unauthorized；8787 refused；2 张 `/task` 卡无回执；授权过期约 9 天 | 等 owner 扫码；未启动 gateway |
| cross-source omissions/blockers | partial | CONTROL 仍 `claim_missing`、复核文件缺失、超期约 12.3h；DSH 12/23 仓库产物缺失；部署标准回执断档 | 只登记证据，不改业务状态 |
| Deep escalation-redispatch | partial | Deep 唤醒 00:47:38Z；无 ACK；2h 重发截止 02:47:38Z（10:47:38 CST），10:31 未到 | BLOCKS job accepted=false；未重复建卡 |
| tooling status | partial | git 2.34.1、python 3.12.11、node v22.24、jq 1.6、agently 1.0.18、Notion MCP 可用；gh 存储登录失效但环境 token 可读 API；WeCom unauthorized；Linear 仅快照 | gh 不是完整登录态；不落盘 token |

## 遗漏（5 条）

1. **G-S1 DSH 12/23 产物缺失**：Notion 有 `DSH-DAILY-PATROL-20261223`，但仓库没有 `knowledge/results/dsh/triage/2026-12-23.json`；同一时刻 `Daily Agent Tasks` run `51223506925` 在 “Reconcile committed deliveries without model calls” 步骤失败。责任席：Deep。
2. **G-S2 Daily Agent Tasks 连续失败**：24h 内 `50959758682`、`51068096463`、`51223506925` 三次失败；最新失败日志未完整取到，需 Deep 补日志与根因。责任席：Deep。
3. **G-S3 CONTROL 仍无人认领**：`CONTROL-2026-12-22-doubao` 仍 `claim_missing`，目标复核 `CONTROL-REVIEW-2026-12-21-doubao-review.json` 缺失，10:21 时超期约 12.3h。责任席：Deep/豆包。
4. **G-S4 部署标准回执断档**：`ops/deploy-receipts/` 最新仍是 12/17 三份；WEP3/Deep deploy 的 deployment-latest 不能替代标准 `DR-*`。责任席：Deep。
5. **G-S5 DSH Notion 行字段不全**：有 `回执`，但 `状态/席位/证据/阻塞` 全空，页面正文空，不能当正式派单或完成。责任席：Deep。

## 阻塞（5 条）

1. **B-S1 DSH 记录与仓库产物不一致**：等 Deep 补 `dsh/triage/2026-12-23.json` 或明确 Notion-only 口径；从 01:58:40Z 起算，已约 32 分钟；可先保留 Notion 记录，不宣称正式派单。
2. **B-S2 GPT 裁决积压**：3 条待回、2 条超 24h（115.2h / 168.3h）；今日无新裁决；等 GPT，不能用 owner 个人批准代替。
3. **B-S3 CONTROL 未认领**：等 Deep/豆包指派；已超期约 12.3h；可先做只读复核，但不能代签或改状态。
4. **B-S4 WeCom 未授权**：等 owner 扫码；授权过期约 9 天；不能读群/`/task`，也不启动 gateway 抢长连接。
5. **B-S5 BLOCKS queue 未终审**：`51211074543` job `needs_gpt_decision`、accepted=false；不能写 delivered/完成，等 GPT。

## 风险

- DSH Notion 行没有状态/席位，容易被误读成“豆包已接单”。
- Slack 桥成功只代表 artifact 读回，不能写成“数据已落仓库”或“已正式派单”。
- queue conclusion success 与 accepted=false 必须分开写，不能合并成完成。
- gh 存储登录失效，CI 只靠环境 token；不要把本次可读写成“gh 已完整登录”。
- 24h CI 窗口已移动；主报告 545/12/9/8 与补报 576/14/18/11 不能混成同一窗口。

## 对用户追问的直接答复

- **邮件、Notion、Linear 能看到吗**：邮件当前可读（重试后成功）；Notion 可读（13 行，DSH 行可见）；Linear 只能读 19.1h 的 `native_linear_api_read` 快照，临近 stale，不是实时板。
- **能写进巡检吗**：本轮只读，Notion/Linear 没有写回；巡检结果写进本补报和主报告，不直接改别人的页面。
- **豆包/奶茶网端与 DSH 数据通吗**：Slack 只读桥 `run51217151842` 通，kept=3；但桥的官方回执写“作品只进 artifact，未落仓库、未派单”，所以只能算“读到了”，不能算“数据全通”。
- **云端 DSH 做分流了吗**：做了，Notion 有 01:58Z 的 `DSH-DAILY-PATROL-20261223` 行；但 `Daily Agent Tasks` 同时失败，仓库 `dsh/triage/2026-12-23.json` 缺失，属于“有记录、缺产物”。
- **收到他的分流任务没有**：没有收到正式以豆包为席位的任务卡。DSH 行“下一步建议”提到“小程序#1190部署Deep主责豆包配合”，但没有 `席位=doubao`、没有正式 task_id/状态，不能据此认领。

## 补报边界

- 只读核对与登记；未合并 PR、未部署、未改业务状态、未动资金/签名/凭据。
- 主报告 `doubao-2026-12-23.json/.md` 保留原样；本文件是 `supplement`，不覆盖旧结论。
- 主通道邮件 00:47:39Z 已发；本轮不重复发送。Deep 唤醒 00:47:38Z 已发；2h 重发窗口 02:47:38Z 尚未到。
