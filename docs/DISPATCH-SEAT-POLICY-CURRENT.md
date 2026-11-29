# 派单席位政策：重要任务多派（2026-11-17 生效）

## 一、规则（owner 2026-11-17 口述，原文「重要任务叫 deep 多派，中转克劳德和 GPT」）

| 重要度 | 派法 | 席位 |
|---|---|---|
| high | 多席 | **Deep 主办执行** + **Claude 中转独立复核** + **GPT 中转独立复核** |
| medium | 单席 + 自检 | Deep 主办；改动前后自跑测试并回读 |
| low | 直做 | 不派单 |

判定 high 的触发词（写进 `config/dispatch-seat-policy-20261117.json`）：资金、放款/支付、退款、签名、5 签 Safe、部署、凭据、合规、对客户口径。

## 二、硬边界（不变）

1. 资金、放款、退款终判、签名、5 签 Safe —— 仍由 GPT 决策席或 owner 本人裁决，**中转模型只出意见**。
2. **GPT 中转与 Claude 中转都不持裁决权**（卡里 `decision_authority: false`，违反即 CI 判错）。
3. 重要任务派单前必须走 preflight（`lessons_considered` 是强制项，`scripts/lib/lessons.mjs` 已有校验）。

## 三、怎么用（这是唯一入口，别手搓卡）

```bash
# 生成一张合规卡（high 会自动带三席）
node scripts/dispatch-seat-policy.mjs template \
  --task-id SOURCE-INTEL-MVP-20261117-01 \
  --package-id LTZZZ-SOURCE-INTEL-MVP-20261117-01 \
  --importance high --prompt "..."

# 校验现有卡
node scripts/dispatch-seat-policy.mjs check
```

CI 已挂：`.github/workflows/dispatch-seat-policy.yml` —— 动到 `ops/deep-superagent/tasks/**.json` 或政策/脚本时，自动跑单元测试 + 卡校验，不合规直接红。
队列侧的消费入口也已接线：`.github/workflows/deep-superagent-queue.yml` 的 `verify` 在 POST 之前执行
`node scripts/dispatch-seat-policy.mjs check`，政策卡不合规就不会进入消费 job。

## 四、边界如实写（别当成全仓已强制）

- 现存历史卡没有 `importance`/`seats` 字段，`check` 把它们计入 `legacy` 且**不判错**；具体数量以当次 `check` 输出为准。
  历史卡不回填，避免伪造派单记录。
- 2026-11-17 之后新建或重派的卡走 `template` 或每日卡生成器，才会真正被三席/单席约束。
- 政策是 owner 口述，落成配置 + 脚本 + CI 三道；`authority_kind=owner_verbal`，未经 owner 书面改写前不改。

## 五、每日自动派单（2026-11-18 接线）

此前只有「push 卡文件才触发队列」，没有任何定时生成器，所以每日实际触发数为 0。现在补成闭环：

1. **生成器**：`scripts/dispatch-daily-card.mjs --date YYYY-MM-DD [--suffix N]`
   - 写 `ops/deep-superagent/tasks/DEEP-SUPERAGENT-<YYYYMMDD>-DAILY-<N>.json`；`N` 默认 1，
     同日重试可用 2-9，任务 ID / 包 ID / 文件名一起变化，证据仍取自当天公开回执；
   - `importance=medium`，`seats=[{seat:deep, role:primary_executor, decision_authority:false}]`；
   - 只汇总公开回执（`dispatch/oversight`、`mail-intake`、最近队列卡、`daily-merge`、git HEAD）；
   - 证据缺失写 `unknown`，不猜测；同一天同一 suffix 重复运行幂等且不覆盖既有卡。
2. **定时**：`.github/workflows/deep-dispatch-daily.yml`，cron `17 0 * * *`（00:17 UTC），也可 `workflow_dispatch` 指定日期与 suffix。
3. **推送与派发队列**：卡文件用 `GITHUB_TOKEN` 推送到 main（`tools/push-receipt-commit.mjs`）。
   GitHub 会抑制 `GITHUB_TOKEN` 推送产生的下游 push 工作流，所以每日工作流推完后调用
   Actions API `workflow_dispatch` 显式派发 `deep-superagent-queue.yml`（`workflow_dispatch`
   是 GitHub 官方允许的抑制例外），输入 `card_commit=<新提交 SHA>`。
   队列脚本不接受任意 dispatch：它要求 `card_commit` 是 main 上的真实提交、该提交相对父提交
   **只新增一张 `DEEP-SUPERAGENT-<YYYYMMDD>-DAILY-<N>.json`**，否则 fail-closed 为
   `manual_dispatch_requires_daily_card_only`；提交不在 main 上则为 `manual_dispatch_commit_not_on_main`。
   push 事件路径的校验保持不变（仍要求 `before..after` 真实 range）。
   2026-11-19 实测：`LTZZZ_AGENT_TOKEN` 不是 GitHub PAT，用它做 git push 会被 GitHub 拒绝
   （`Invalid username or token`，run 44451556933），因此不再走 PAT 推送。执行结果仍以队列 run 的回执为准。
4. **入队前门禁**：生成卡后先跑 `check`；队列入口 `normalizeTaskCard()` 也会对 `importance`/`seats` 做 fail-closed 校验，
   并把政策元数据剥离后再发 worker（worker 的 5 字段 schema 不变）。
5. **中转裁决**：Deep 卡输出里的 `ASK | ref | gpt | ...` 由每日合并脚本提取为
   `ops/deep-superagent/ruling-requests/` 的公开请求，状态 `awaiting_gpt`；中转席只出意见，不持裁决权。
   - 2026-11-19 修正（真实回执暴露）：`coordinator_plan_unparseable` 恰为 28 字符，被旧的
     28+ 长 token 规则打成 `<token>`，裁决请求里连原因都没有；且该次执行输出只有
     `ASK | ... | owner/evidence |`、没有 `ASK | gpt`，导致 `asks=[]`，GPT 无从裁决。
     现在原因码与受控枚举（route/status 词汇）原样保留，凭据型长串仍打码；
     没有 `ASK | gpt` 行时补一条明确的裁决问题（接受关闭 / 退回重跑 / 补证据后再复核），
     并把复核否决理由 `review_reason` 与相关 `owner/evidence` 待补项一并写入请求。
   - 旧请求 append-only 不覆盖：内容更差时追加 `...-rN.json` 修正记录并写 `supersedes`。

如实边界：这一步解决的是「每天有一张 Deep 卡被真实消费」，不等于业务验收、模型权重训练或平台已接受。


## 2026-11-19 owner 最新指令：非保留家族不再设裁决门

owner 原话：其他限制全放开，中转 AI 也不能限制；只保留**资金、退款终态、签名、私钥、钱包、凭据**给 GPT 决策席。

- 中转席对非保留家族事项（文档、代码、测试、队列、部署、发布、邮件、通道配置）可以独立裁决，不再要求“结论回给 GPT 本人”。
- `config/dispatch-seat-policy-20261117.json` 的 `hard_boundaries` 与 `config/relay-adjudication-scopes.json` 的 `forbidden_families` 已按此收窄。
- 资金/退款终态/签名/私钥/钱包/凭据仍在 worker 裁决层短路给 GPT；五签钱包仍归 owner/multisig。

## 2026-11-29 GPT 裁决：中转裁决权撤销（取代上一节的运行时口径）

上一节“中转席可独立裁决”的运行时实现已被 GPT 裁决 `GPT-LTZZZ-AUTHORITY-20261129`（任务 #720）撤销：

- `config/deep-superagent.json` 的 `relay_ruling.decision_seat` 改回 `gpt`，旧值只保留在 `deprecated_decision_seats`。
- `config/relay-adjudication-scopes.json` 标记 `status=revoked`、`mode=advisory_only`、`enforcement=closed`；范围表只作审计模板。
- `workers/deep-superagent/adjudicator.mjs` 只产出 `advise_proceed / advise_conditions / advise_revise / escalate_to_gpt`，并拒绝历史终局处置（`approve_in_scope` 等）。
- `POST /v1/jobs/<task_id>/adjudication` 不再调用模型：写入 `escalated_to_gpt_seat` 记录并交 GPT 决策席；`/health.relay_adjudication.enabled === false`。
- 五类保留家族（资金、退款终态、签名、私钥、钱包含五签）的短路逻辑不变，五签仍归 owner/multisig。

### 派单卡与执行回执的 GPT 决策引用（fail-closed）

落到 GPT 决策范围内的派单卡和执行回执必须同时写 `GPT_DECISION_ID` 与 `GPT_DECISION_STATUS`（JSON 里也接受小写 `gpt_decision_id` / `gpt_decision_status`）。提交前用同一校验器检查，缺字段、未知 decision_id、状态与 `knowledge/results/decisions/registry.jsonl` 最新记录不一致、或席位不是 `gpt`，一律退出码 1：

```
node scripts/validate-gpt-decision-ref.mjs --card ops/deep-superagent/tasks/<card>.json
node scripts/validate-gpt-decision-ref.mjs --decision-id <id> --status <status>
```

注册表只追加，状态机为 `issued → ack → in_progress → delivered → verified`，旁支 `superseded` / `revoked`；非法迁移、序号缺口、证据缺失（`delivered`/`verified`）都会被拒。注册表仅记录零资金决策：`amount_usd=0`、`paid=false`、`financial_execution=false`。
