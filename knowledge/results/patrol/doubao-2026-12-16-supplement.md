# 2026-12-16 豆包巡检补充件：队列回读更正

首版 Deep 分流卡 v1 `dff876793` 推送后，回读 queue 文件发现两处证据需更正；v2 `6a927dc3e` 已推 main，同 task_id 幂等未重跑，queue `49688118246` 结果为 `no_new_queue_cards`。

## 更正

1. **B1**：不是“自动改派一直失败”。19:16 run `49625064698` 的 step7 失败一次，后续 00:01/00:16/00:31/00:46 Task Hub runs 均 success；00:46Z 快照 open=82，68 个 open 卡仍 >24h（new44/blocked8/delivered13/lease_expired3）。重点查 reassign 的排除逻辑（`deep:task`/delivered/lease/已认领）。
2. **B3**：不是“两张 12/15 Claude 卡未入队”。两张均已入队：CLAUDE-BLOCKS-1（`queue-49494554960`）job `needs_gpt_decision`/terminal/**1 call/0 output**；CLAUDE-BLOCKS-2（`queue-49494906386`）`needs_gpt_decision`/terminal/5 calls/1 output。12/16 DAILY-1 仍 `pending_reconcile_get_only`；OPS-1 未成项（第二条 `task_id=null`）。
3. **Deep 卡终态**：v1 `queue-49687504485` 成功，job `needs_gpt_decision`/terminal/5 calls/3 outputs；v2 `queue-49688118246` 成功但 `no_new_queue_cards`（幂等，无新 job）。

## 更正邮件

首封发出后补发 `[WAKE][seat:deep] 2026-12-16 豆包巡检阻塞-更正 B1/B3`，`message_id=msg_jEp8PYTct5wr8rpDNC8lNZ5ERAS1VCaEtL_ig_4mkq1hwQ`；发件箱回读存在。

## 判定

- 卡片已送达并有终态，但 `accepted=false`，B1-B6 未全部解决，B4 等 GPT 给 `decision_id`。
- 本补充件只修正证据与结论，不改业务状态、不合并、不部署、不动资金/凭据。
