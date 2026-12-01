# 邮件收发与部署唤醒协议（owner 2026-11-24 定）

> owner 原话要点：**必须邮件收发**；有部署任务，要**用邮件或其他方式唤醒其他 AI 协调部署**，不能老卡壳。
> 本文件是执行纪律，不是建议。与 `DAILY-RECEIPT-CONTRACT.md` 同级；冲突时以本文件对"发没发"的判定为准。

## 1. 收发是硬指标，不是可选项

- 业务日必须有**至少一封主通道外发**，发件地址用该席位登记的项目邮箱：Deep=`qwe2181@126.com`，豆包=`qingqizhu6502@agent.qq.com`。旁路（Issue 评论、站内消息）只能记为 `fallback_only`，**不得**写 `delivered`。
- 邮件**不限量**：裁决请求、派单、唤醒、回执回复各自按需发送；唯一去重是「同一份日报内容不要被两个工作流各发一次」，判据是主题哈希，主题里的完成/待裁决/阻塞数字变了就应当再发。
- 主通道当天未发出即视为当日交付失败：日回执 `email.status` 只能是 `failed` 或 `fallback_only`，并在邮件/回执里写明断点与影响。
- 收件同样是硬指标：`seat:` 前缀邮件到达后 **24 小时内**必须读正文并在同一线程回复 ACK 或结论；未读的席位邮件要进日回执 `mail_unhandled`，不能静默。

## 2. 部署任务必须有唤醒信封（wake envelope）

只要存在部署/发布/环境变更任务，发出方必须按以下字段唤起目标席位，缺字段视为未发出：

```
task_id:       原任务号（沿用，不新建）
commit_sha:    要部署的 source commit（不得只写分支名）
target_env:    prod / staging / worker 名
required_action: 需要对方做的唯一动作（deploy / smoke / sign / verify）
evidence_url:  可核验链接（run、PR、issue、bundle）
deadline_utc:  期望完成时间（必须给具体时刻）
fallback_channel: 主通道失败时的替代路径（issue 评论 / 站内 relay / owner 直连）
status_tag:    [NEEDS_DEPLOY] / [NEEDS_SMOKE] / [NEEDS_SIGN]
```

## 3. 唤醒通道优先级

1. 目标席位**项目邮箱**（Agent Mail 别名或 seat 地址）；
2. GitHub Issue 评论并 `@` 对应 seat 标签（保留 task_id）；
3. 站内 relay（仅在前两者不可达时，且要在回执标明降级）。

## 4. 不得静默等待（SLA）

- 部署类唤醒发出后 **2 小时**无回执：重发一次并在邮件里点名，同时写 `wake_retry_1`。
- **6 小时**仍无回执：升级 owner，并在 GitHub Issue 留 `[blocked-wake]` 证据。
- 对方席位不可用（relay 关闭、无邮箱、OAuth 失效）必须显式写 `unavailable`，并给替代路径；**不得**把"没发出去"写成"对方未响应"。

## 5. 判定口径（防自欺）

- "已判定" ≠ "已完成"；"已派单" ≠ "已执行"；"旁路成功" ≠ "主通道已发"。
- 任何"已部署"必须有同 source SHA 的线上回读（health / version / smoke）；没有则写 `DEPLOYED_BUT_NOT_SMOKE_VERIFIED`。
- 回执三计数 `writes_performed / merges_performed / deploys_performed` 必须与实际动作一一对应，禁止估值。

## 6. 每日常规检查（并入 06:45 巡检）

1. `agently-cli auth status` 是否 valid；invalid_grant → 立即走重授权并停用旁路冒充。
2. 发件箱是否有当日主通道邮件（无 → 当日判 failed，补发后改回）。
3. 是否存在未读 `seat:` 邮件超 24h（有 → 进 `mail_unhandled`）。
4. 是否存在部署任务未发唤醒信封（有 → 立即补齐并记录）。

## 7. 中转席位（claude-relay / gpt-relay）不可用时的强制降级

高重要性任务（fund/payment/refund/signature/safe_multisig/deploy/credentials/compliance/customer_notice）默认三席：Deep 主办 + 中转 Claude 复核 + 中转 GPT 裁决。若中转席因**席位关闭**或**出口不可达**无法调用，不得静默跳过，必须：

1. 先按 owner 或 GPT 决策席的明示依据重开席位，并把 `seat_state` 变更写入回执（余额未核验时 `balance_usd=null`，不得编造数字）；
2. 立即走 fallback：GitHub issue 派单（保留 task_id 与两单原文）+ 邮件唤醒有出口的席位，两件都要留 message_id / issue 号；
3. 回执写 `status=dispatched_pending_geo_capable_seat`、`calls_billed=0`、`cost_usd=0`，并写明"未调用"与"未响应"的区别；
4. 24h 内无回执按第 4 节 SLA 重发与升级，不得把 fallback 记成 relay 已完成。

判定：中转席回执缺失时，任何"已复核/已裁决"的表述都视为伪造。

## 8. CI 与席位在邮件采集上的分工（2026-11-24 定稿）

1. 邮箱凭据（Agent Mail OAuth / refresh token）**只存云主机席位**，不进 GitHub Actions secrets，也不进 workflow 日志面。理由：同一 refresh token 被两地轮换会互相作废（`invalid_grant` 竞态），且 CI 属第三方运行环境。
2. ubuntu-latest 没有 `agently-cli`，CI 的邮箱通道只能记 `not_configured_deferred`（`deferred_to=vm_seat`），不得写成 ok、也不得把整轮判成 partial。
3. 总状态新增 `ok_deferred_channels`：仅当**所有已配置通道**成功时成立，并附 `coverage` 块列出 configured / deferred 通道；`note` 固定写明"延后不等于读过"。
4. 若 CI 里显式提供了 `AGENTLY_CLI_SESSION` 却仍失败，按真实故障判 partial/failed，不得借延后语义掩盖。
5. `ok_deferred_channels` 的 CI 快照只有部分通道覆盖，**不落库**，只留 step summary 与 artifact，禁止覆盖云主机席位的全通道 `mail-intake/latest.json`。
6. 裁决跟踪（tracker）只在 Agent Mail 本身被延后时随之延后；Agent Mail 跑通而 tracker 读不到，是真故障。

## 9. 日报发送契约（2026-12-01 起，GPT decision GPT-SKILL-ITERATION-20261201-01）

1. 每日项目摘要必须**尝试发送**；发送失败也要产生明确失败回执，不得静默。
2. 判据只有一条：`knowledge/results/deep-superagent/daily-merge/send-<date>.json` 的 `status=sent`。SMTP 250 只表示服务器接收，不等于 inbox delivered/read。
3. 同日去重按**主题哈希**：主题相同才跳过；完成数、待裁决数、阻塞数、邮件待办数、超 24h 数任一变化即视为新版本，应再发一封。新邮件/新回信只要改变待办计数，主题就会变，不会被“同日只发一封”压住。
4. 日报只发 Owner 登记邮箱与共享信箱，不群发；正文不含邮件原文、金额、凭据、客户数据。
5. 两个工作流互为兜底：`deep-superagent-daily`（00:30Z）与 `daily-ops-report`（01:07Z + workflow_run）。任一成功即视为当日已发。
