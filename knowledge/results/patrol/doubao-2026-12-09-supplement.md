# 豆包席巡检补查 · 2026-12-09（Asia/Shanghai）

**白话结论**：原有六项照旧，本轮补上 GPT 裁决、Notion、企业微信三条通道的读法。缺口有三个：GPT 有 8 个线程超 24 小时没回（最久 255.6 小时），Notion 在这台云主机上没有挂载，企微 CLI 仍未授权。
今日 CI 的 6 次 `startup_failure` 不是代码坏了，是 `pull_request_target` 在两个**没有 PR** 的 deep 分支上被触发（jobs=0、关联 PR 数为 0）。

## 补查结果

| 项 | 状态 | 证据 |
| --- | --- | --- |
| GPT 裁决 | failed | 今日 0 封；pending 8，超 24h 8，最久 255.6h；两条只读到 126 箱头部未读正文 |
| Notion | unknown | 云主机未挂载 notion-* 工具，未读工作区 |
| 企业微信 | failed | `wecom-cli auth show --status` = unauthorized（自 12-08） |
| 提交 / 看板 / Linear | ok | 24h 232 提交；看板 open 51；Linear 快照 23.1h 龄未超 24h |

## 遗漏（4）

1. 部署回执断档：`ops/deploy-receipts` 最新仍是 `DR-20261207-patrol-channels`，两天无新回执，而今日有 Pages 部署 run 成功。责任：Deep。
2. issue 积压扩大：open 78、超 24h 60（上午是 57），最老 #10/#13/#14/#15/#16 停在 10-08/09。责任：各席，Deep 统筹。
3. PR #950（wecom seat tokens）CONFLICTING 两天未解。责任：Deep。
4. Linear 镜像 23.1h 龄，逼近 24h 阈值，需确认今日导出未漏跑。责任：Deep。

## 阻塞（5）

1. GPT 裁决积压 8 线程 + 2 条正文未读（AUTOLOOP-ADAPT-20261206 / USMART-LIVE-20261130-01）。等 GPT。
2. `startup_failure` ×6：`deep/wecom-seat-routing-20261209`、`deep/wecom-mention-only-20261209` 上 PatchGate A2/A1 与 Workpool，`pull_requests` 数为 0。等 Deep 补 PR 或收敛触发条件。
3. 部署回执断档 2 天。等 Deep 补录或声明无部署。
4. Notion 未挂载。等 owner 授权/给 token。
5. 云主机企微 CLI 未授权。等 owner 扫码。

> 口径：Linear 是仓库镜像快照（`source=native_linear_api_read`），不是实时板；看板 open 51 与 issue open 78 是两套口径；`startup_failure` 不等于代码回归。
