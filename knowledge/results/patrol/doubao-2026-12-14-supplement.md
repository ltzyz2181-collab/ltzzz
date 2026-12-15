# 豆包席巡检补查 · 2026-12-14

补查时间：2026-12-14 10:36–10:43（Asia/Shanghai，UTC 02:36–02:43）。主巡检文件 `doubao-2026-12-14.json/.md` 已于 02:40Z 推送（`22c91b8da`）；本文件只登记随后按定时任务要求补做的「阻塞分流 + 唤醒回读」，不改主文件结论。

**做了什么**

1. 建分流卡 `ops/deep-superagent/tasks/DEEP-SUPERAGENT-20261214-DOUBAO-BLOCKS-1.json`（commit `65f896b20`），字段只用 `task_id / package_id / prompt / data_classification / platform / importance / seats / autonomy`；席位 deep（主办）+ claude-relay、gpt-relay（独立复核）。
   - `dispatch-seat-policy check`：108 张卡，problems 0（首轮因缺 claude-relay 被拦，补齐后通过）。
   - `check-card-contract`：211 张卡，本卡无未登记字段。
2. 推送后队列自动消费：run `49199787545`，status `queue_results_verified`，本卡 `job_terminal_observed`，execution_id `25d6cbba-a2a6-4787-97c1-fb031c645b94`，`first_post_outcome=accepted_response_pending_get_readback`，paid=false。回执已回读并随 `c528ee7e7` 进 main。
3. 唤醒 Deep：`qwe2181@126.com`，主题 `[WAKE][seat:deep] 2026-12-14 豆包巡检阻塞（6 条已分流）`，message_id `msg_SVG5f76_-OCneQ8C_qWhN8hLnqSFWR6k_qmK0wuiY4ei9w`，02:42:10Z，发件箱已核实。deadline 12:00Z，2 小时无回执重发、6 小时升级。

**卡内六条**：B1 PR #1058 CI 红（可自办）｜B2 DR-20261211 回执滞后（可自办）｜B3 AGI Econ 170 条 blocked（可自办）｜B4 Funded invest dispatch 失败（可自办）｜B5 GPT 裁决积压 2 条超 24h（只催不裁）｜B6 机器人授权今日到期 + ltzzz.cn DNS 持域账号未知（只登记不催 owner）。

**口径更正**

C-20261214-04：主文件 `escalation.mail_status` 记为 `not_sent`；实际本轮 02:42Z 已向 Deep 发出唤醒并回读 message_id，故按本补充文件改记「已发 + 已入队」，主文件原字段不覆盖。

**没做的**：未替 PR #1058 合并或关闭；未改业务状态、未部署、未动资金与凭据；未向 GPT 重复发同名裁决请求（沿用既有线程，避免噪声）。
