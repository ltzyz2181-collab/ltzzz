# 豆包席巡检补查 2026-12-15（Asia/Shanghai）

主巡检 `doubao-2026-12-15.json/.md`（commit `948658ea4`）落盘时，阻塞分流卡尚未被队列成功消费、唤醒邮件未发出、覆盖矩阵第 12 行记 `pending`。本文件只登记补做与推翻结论，不覆盖主文件。

## 结论三行

1. 分流卡 `DEEP-SUPERAGENT-20261215-DOUBAO-BLOCKS-3`（`e767acb10`）已被队列消费：run `49447781401`，回执 `queue_results_verified`，items=1、`job_terminal_observed`、review approved、outputs=3，矩阵第 12 行改记 **delivered**。
2. 唤醒 Deep 与 GPT 巡检邮件均已发出并回读发件箱：`msg_SPQ0tekc4rJfZkrbinhZDQUr7zqhMvfRsGvrgBu6xjvObA`（02:36:04Z → qwe2181@126.com）、`msg_SsfWYhSEkGepN66VBslYXTEnEbu6MdC0IIgk8tW6ldq_Jg`（02:36:12Z → ltzyz2181@gmail.com）。
3. 前两次入队均 `queue_blocked`、`items=[]`，未执行任何 job：`49446898524`（`invalid_autonomy`，autonomy 写成字符串）、`49447523038`（`public_distributable_input_required`，密级/平台取值越界）。旧卡 -1/-2 已删除，证据留在 git 历史与两份 receipt。

## 卡面口径（本轮三次踩坑，供后续复用）

- `autonomy` 必须是对象且 `mode:"auto"`（`scripts/deep-autonomy.mjs` `normalizeAutonomy`）；字符串会被判 `invalid_autonomy`。
- `data_classification` 合法值 `public_distributable`；`platform` 用 `internal`。写成 `public_repo_facts` / `github` 会被判 `public_distributable_input_required`。
- 队列只消费本次 push 里 `status=A` 的新增卡；改旧卡返回 `no_new_queue_cards`（`scripts/run-deep-superagent-queue.mjs` `selectQueueCards`）。因此失败后必须新建卡，不能原地改。

## 仍未闭环

- `#1031`（本席任务，交付窗口 2026-12-15T10:00Z）本轮未开工。
- Task Board `tasks[]` 仍无 `created_at/updated_at`，"超 24h 无进展"规则连续第 3 日无法判定（partial）。
- 需 owner 动手两条（只登记不催办）：企微 CLI `unauthorized` 约 7 天；`ltzzz.cn` CNAME `qqmailafd5f863` 仍 NXDOMAIN，`xai@/claude@` 未建。
