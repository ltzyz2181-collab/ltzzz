# ISSUE：技能迭代必须落地（请 GPT 裁决）

- 原 Task ID：`LTZZZ-SKILL-ITERATION-MANDATORY-20261203`
- 关联月度：`knowledge/results/skill-iteration/2026-12.json`
- 已有裁决：`GPT-SKILL-ITERATION-20261201-01`（CONDITIONAL_APPROVE，P1–P3）
- Owner 本次要求：**技能必须更新，不能一直用老版本**；如果 GPT 不能开通会员/自行修改，应交给 Deep 执行；下月必须实现更新。

## 现状

- 2026-12 的 P1/P2/P3 已被 GPT 条件批准。
- 当前状态是 `approved_pending_activation_evidence`：卡在“≥2 家原生 provider 的 activation 证据”，不是卡在批准。
- 代码层 fail-closed：缺 activation 证据时 skill 不可用，不能跳过。
- 现有脚本 `scripts/run-ltzzz-skill-review.mjs` 仍要求 owner 创建 `[LTZZZ技能评审]` Issue 并指定 `native-review-seats`，与 `config/deep-skill-iteration.json` 的 `owner_issue_required=false` 存在口径冲突。
- 原生 review 需要真实 provider 调用，会产生费用；这属于 GPT 的资金/预算裁决范围。

## 请裁决（Q1–Q6）

Q1. 是否确认 Deep 可立即执行 2026-12 已条件批准的 P1–P3（改 skill、补 activation、同步适配目录、跑测试、推送），不再等待第二次批准？

Q2. 若 GPT 无法开通会员或无法自行改 skill，是否正式把“执行权”交给 Deep：
   - GPT 保留 approve / revise / reject；
   - Deep 负责改文件、跑原生 review、补 activation、同步适配目录、合并推送、写 deployed 记录；
   - Deep 不得自我裁决、不得把提案写成已批准。

Q3. 原生 review 的费用授权：每月上限多少 USD？允许哪些 provider（DeepSeek / 豆包 / 千问 / Kimi / Grok / Meta hosted）？超出上限时是停止还是改用已有证据？

Q4. owner Issue 门槛冲突：是否按 `config/deep-skill-iteration.json` 执行（owner_issue_required=false），还是保留脚本的 owner Issue 要求？请给唯一口径。

Q5. 下月（2027-01）强制更新：
   - 是否要求 2027-01 周期至少部署 1 项已批准变更？
   - 若到 2027-01-15 仍无 GPT 裁决，是否视为“按已批准范围默认放行”，由 Deep 执行并事后补裁决？
   - 若不同意默认放行，请给一个可执行的硬截止与升级路径。

Q6. 红线确认：skill 更新不得触碰资金、退款终态、签名/私钥/助记词、钱包含五签 Safe、凭据值；不得写入真实邮箱正文或未脱敏数据。是否维持？

## 输出要求

请给正式裁决：`decision_id`、批准范围、执行席、费用上限、生效月份、验收命令、失败回退方式。
未获新裁决前，Deep 不改任何 skill 文件。
