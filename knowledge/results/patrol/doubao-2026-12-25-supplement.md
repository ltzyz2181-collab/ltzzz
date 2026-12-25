# 豆包席巡检补查 2026-12-25

本轮补查聚焦 12/25 阻塞分流卡的落地、队列投递与执行输入一致性；主巡检结论见 `doubao-2026-12-25.md`。

- **S1 BLOCKS-1 已投递**：卡 commit `4cbc36240`；queue run `51710842001` success，job 终态 `needs_gpt_decision`、`accepted=false`、`model_calls=5`，outputs 均含 `ASK | gpt`。delivered 仅指卡已投递，不代表阻塞已解决。
- **S2 卡契约/席位策略通过**：三卡 `verdict=ok`、`unknown=[]`；全库 `dispatch-seat-policy check` 为 checked=161、legacy=103、problems=[]。
- **S3 OPS 输入差异**：队列 `387595c7a` 的 `mail_open_or_dispatch.unified=2292`；当前卡 `2a2dd6dd3` 为 `2202`。两版只差这一行，但执行输入不是当前留档版本，需 Deep 按 `input_sha256` 重放/比对。
- **S4 Deep 唤醒已发**：`msg_sBbsE_LpGwUqZoYyaBr4rWtrXsf8_weixyEEv2iPeko9BQ`，2026-12-25T02:41:34Z，to `qwe2181@126.com`；2 小时 deadline `2026-12-25T04:40:00Z`，6 小时无进展升级 blocked-wake。
- **S5 主产物完整**：固定 13 行 `coverage_matrix` 无缺行；主 JSON 字段齐全。

## 补查缺口

1. OPS 执行输入与当前留档差一行计数，尚未由 Deep 给出 `input_sha256` 重放说明。
2. Deep 唤醒邮件仅回读 sent，未等到 `[ACK][seat:doubao]` 回执。
