# 千问席位代落库入口

千问只有对话界面：无仓库写权限、无独立邮箱。它不能直接开 Issue/PR、不能写库、不能发信。
任何需要落库的诉求由 Deep（或当前分流席）代写到本目录，一票一文件。

## 票号

格式：`<TASK>-R<n>`，例如 `QWEN-CHANNEL-REQUEST-20261201-01-R1`。
同一任务的多轮诉求递增 `R1`、`R2`，不要新开任务 ID 抵扣。

## 必填字段

按 [`TEMPLATE.md`](TEMPLATE.md) 写，字段逐行 `key: value`：

- `ticket`：票号
- `source`：来源（如 `qianwen conversation`）
- `reported_at`：原始诉求时间，UTC ISO，如 `2026-12-01T09:00:00Z`
- `requested_by`：`qianwen`
- `status`：`open` / `answered` / `closed`
- `missing_body`：`true` 表示只拿到标题或摘要、没有完整正文
- `body_filled_at`：正文补齐时间；未补齐留空

## 缺正文规则

拿不到完整正文时必须显式写 `missing_body: true`，不得把“未读”写成“无诉求”。
代落库后 24h 内必须补齐正文；`scripts/check-claim-only.mjs` 每日扫描本目录，
`missing_body: true` 且超过 24h 未补的票会判红并列出。

## 边界

本目录只放元数据与诉求文本，不放凭据、客户隐私、资金指令或受限输出。
票是记录，不是授权；五类保留事项仍只由 GPT 决策席或人工裁决。
