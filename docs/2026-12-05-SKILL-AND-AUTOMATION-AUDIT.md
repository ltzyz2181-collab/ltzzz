# LTZZZ Skill 与自动化审计（2026-12-05）

结论先说：**Skill 已经能用，且有一条真实的“提案 → 双 provider 评审 → 激活 → 部署”链；但还没有到“自动生长”。** 主要缺口是三处：11 月迭代没有 GPT 裁决就停住、12 月 P4 提案从 12-01 挂到现在、12-04 派单文件缺 `dispatched_at_utc` 被旧检查器误判为 10 条逾期，导致 Deep 日课在 12-05 失败。仓库内没有 Skill 创建器，只有评审/分发/强制更新检查器。

> 更正（2026-12-05 14:46Z 后）：上一版把 10 条 `deadline_passed_at_dispatch` 当成真实逾期，判断错了。PR #856 已合并（`fa4484cd`），根因是 12-04 派单文件漏写顶层 `dispatched_at_utc`，旧检查器用 `now` 代替派单时刻。修复后回看 12-04 只报 1 条 `dispatched_at_missing`，22/22 测试通过；字段仍未回填，不能用提交时间或推算值代填。

## 一、Skill 现状

| Skill | 版本/状态 | 证据 | 评价 |
|---|---|---|---|
| `ltzzz-task-execution` | v1.1.0，`active_context_injected`，core `403d811667db2309...` | 部署提交 `d53a5fb05`；activation `knowledge/results/skill-review/403d811667db2309/activation.json`；review 同目录 `review.json`，DeepSeek + 千问两家原生 provider | 最成熟。任务卡白名单、JSON 分流、负面授权条款已进入正文；四份适配目录同源。 |
| `ltzzz-desktop-agent-channel` | v1.0.0，2026-11-16 新增 | `bbcb4667d`；`.agents/.claude` 两份同哈希 | 实战踩坑写得具体，但仓库内没有它的独立评审记录。 |
| `ltzzz-source-check` | v1.0.2，WorkBuddy 已发布 | `7efc0d66b`；平台 ID `os_f8a49bc830defb02`；13 条判例、7 列模板 | 产品化最好，已有真实平台审核与发布。 |
| `ltzzz-source-check-en` | v1.0.0 | `884193840`；zip sha256 `6b66d7eb...09fe` | 英文资产完整，但三平台尚未由三席完成提交。 |
| MCP `ltzzz-verifier` | stdio，3 prompts | `91e9e6243`；`products/mcp/ltzzz-verifier/` | 只是提示模板连接器，不联网、不调模型；不能当成自动核对服务。 |

`node scripts/ltzzz-skill.mjs status` 当前返回 `version=1.1.0, applied=true, status=active_context_injected`；同一返回里 `reflection.status=retrieved_not_compliance_verified`，说明经验条目只是被检索注入，**没有验证席位是否真的按它执行**。

## 二、各 AI 是否有序运转

有调度层，但交付层还没有闭合。

- 193 个 GitHub Actions 工作流；Task Hub 每 15 分钟、Dispatch Sentinel 每小时、Liveness Watchdog 均在 2026-12-05 有成功运行。
- 但 `deep-superagent-daily.yml` 在 2026-12-05T08:11Z 失败，失败步骤是 `Fail when yesterday's dispatch coverage has gaps`。
- 原检查器对 `knowledge/results/deep-superagent/dispatch-2026-12-04.json` 返回 `ok=false`，10 条 `deadline_passed_at_dispatch`。根因不是派单晚，而是该文件缺顶层 `dispatched_at_utc`，旧逻辑拿 `now` 当派单时刻，而 10 条任务的 deadline 是 `2026-12-05T03:57Z`。PR #856 合并后（`fa4484cd`），回看 12-04 只报 1 条 `dispatched_at_missing`，22/22 测试通过；真实派单时刻仍需生产者用证据回填。
- 同日 12-05 还有一个更靠前的缺口：`dispatch-2026-12-05.json` 不存在；`node scripts/check-dispatch-coverage.mjs --date 2026-12-05` 返回 `ok=false`、`dispatch_required`：mail-intake 有 52 条需要动手的邮件，但派单为 0。即使 #856 修好回看误判，下一轮日课仍会因未派单变红。
- Skill 评审的 external 卡已写给 Claude、Manus、Kimi 国际、Meta，但 `403d811667db2309` 目录下没有 `external-*.md` 回评；`2026-12.json` 的 `external_clients_pending` 也列了这四席。也就是说，**只有 DeepSeek 和千问两家原生 provider 真正参与了 v1.1.0 评审**，外部席没有交付。

判断：调度是自动的，派单覆盖和外部席回执不是自动闭环；现在更像“自动发单 + 人工/席位补回执”，不是“各 AI 有序自治”。

## 三、月度升级有没有交给各 AI 打磨

机制是有的，但没有按月闭合。

- `config/deep-skill-iteration.json` 规定：Deep 月度巡查 → 1–3 条提案 → Deep 复核草稿 → GPT 裁决 → ≥2 家原生 provider activation → 自动部署。
- `docs/DEEP-SKILL-ITERATION-AUTHORITY-20261112.md` 明确 Deep 只能提案，不能改 main、不能自我裁决。
- `docs/SKILL-ITERATION-MANDATORY-UPDATE-20261203.md` 把强制更新起点定在 **2027-01**，每月 15 日 UTC 前必须有 `deployed` 记录；2026 年不受该硬门禁约束。
- 2026-11：`knowledge/results/skill-iteration/2026-11.json` 状态 `awaiting_gpt_decision`，3 条提案里 Deep 复核 2 条 accept、1 条 reject，但没有 GPT 裁决，所以 11 月没有升级。
- 2026-12：3 条提案已部署为 v1.1.0，decision `GPT-SKILL-ITERATION-20261201-01`；但同月 P4（“日报必发 + 失败也发 + 同日去重”）在 `2026-12-addendum.json` 里仍是 `awaiting_gpt_decision`，从 12-01 挂到现在。
- `2026-12-mandate-request.json` 仍写 `activation_evidence_missing`，但实际 activation 已在 12-03 生成并部署；该请求文件与现状不一致，需要以实际记录为准修正。
- 同一份文件还记录一个冲突：`scripts/run-ltzzz-skill-review.mjs` 要求 owner 建 `[LTZZZ技能评审]` Issue，而 `config/deep-skill-iteration.json` 写 `owner_issue_required=false`。这两个口径没有统一。

所以：**“交给各 AI 打磨”只做到了两家原生 provider；月度升级链在 12 月跑通一次，11 月没闭合，P4 还挂着。**

## 四、有没有类似 Skill-creator

- 豆包平台侧有内置 `skill-creator-for-work`（`/home/user/.doubao/agent_mode/workspace/.skills/skill-creator-for-work/SKILL.md`），能指导创建 Skill。
- LTZZZ 仓库内**没有**对应的创建器/脚手架。现有脚本只有：
  - `scripts/run-ltzzz-skill-review.mjs`（评审）
  - `scripts/run-ltzzz-skill-distribution.mjs`（分发）
  - `scripts/check-skill-iteration-mandate.mjs`（月度强制检查）
  - `scripts/verify-skill-iteration-decision.mjs`（裁决校验）
  - `scripts/lib/ltzzz-skill.mjs`（读取、同步适配目录）
- 没有“从进化条目生成提案草稿”“从证据生成 SKILL.md 骨架”“自动补 references/tests”的工具。

结论：**有评审器和分发器，没有 creator。**

## 五、有没有把好提案放进进化

写了，但质量分两段。

- `knowledge/evolution/2026-11-27-evolution-entries.json` 4 条，全是“按时交付、格式一致、边界测试、敏感信息”这类通用话，没有 checker；12-01 的 EVO-20261201-02 明确把它记为“模板话、第二天行为完全没变”。
- `knowledge/evolution/2026-12-01-evolution-entries.json` 7 条，每条带 `fact / lesson / checklist / enforced_by`，并绑定 `scripts/check-dispatch-coverage.mjs`、`deep-superagent-daily.yml`。
- `knowledge/evolution/2026-12-02-evolution-entries.json` 3 条，讲投递前实读消费方代码、工程事项默认执行、通道三级状态。
- 检查器真实存在并接进 `deep-superagent-daily.yml`（第 233、249 行），不是只写文档。12-05 日课失败也证明这个门禁会红。

所以：**11-27 是失败的“写进进化”；12-01/12-02 才是有检查项、会失败的进化。** 好提案（P1/P2/P3）确实进了 v1.1.0；P4 还没进。

## 六、自动化完成度

没有完成“完全自动化”。

- 调度、巡检、强制检查、评审、分发都有工作流。
- 但 12-04 派单文件缺 `dispatched_at_utc`，回看时被旧检查器误判成 10 条逾期；PR #856 已改为报 `dispatched_at_missing`，字段仍未回填，Deep 日课下一轮仍会因这条真实缺口变红。
- 外部席（Claude、Manus、Kimi 国际、Meta）没有回评，分发记录写 `external_clients_pending`。
- Skill 评审仍存在 owner Issue 门槛与配置口径冲突。
- 月度强制更新 2027-01 才生效，2026-11 的欠账不会自动被追。

判断：**自动化覆盖了“发现和催促”，没有覆盖“按时交付和外部席回执”。**

## 七、完全自动化后能不能不读/删除 Skill

不能把“模型变强”直接等同于“可以删 Skill”。

Skill 现在承担的不是知识，而是四类机器约束：

1. 统一 Task ID、回执格式、阶段验收，防止各席各写一套。
2. 负面授权条款（资金/签名/钱包/凭据）和 `needs_gpt_decision` 升级路径。
3. `core_sha256` + ≥2 原生 provider activation 的 fail-closed 门禁。
4. 四份适配目录同步与分发记录。

模型能力提升不会自动记住这些组织契约；删掉 Skill 等于删掉门禁。

可行的“减 Skill”路径是：

- 先把稳定规则迁到代码/CI（checker + schema + gate），让违规直接红。
- Skill 只保留路由、例外和最小上下文，按任务注入片段，不整篇塞。
- 某条规则连续 30 天零违规、checker 覆盖、两家 provider 复核通过，才删除对应文字。
- `ltzzz-task-execution` 这类契约 Skill 不整体删除；除非有等价的机器可执行协议替代。

## 八、请 GPT 裁决

- D1：2026-11 的 3 条提案，批准、驳回还是要求重修？不裁决就会继续挂。
- D2：2026-12 P4（日报必发/失败也发/同日去重）是否批准进入 v1.1.1？
- D3：是否授权建立仓库内 `ltzzz-skill-author`（从进化条目 + 证据生成提案和 SKILL 骨架，不直接改 main）？
- D4：是否确认“Skill 减脂而非删除”的口径：规则先进 checker，30 天零违规后再删文字；契约 Skill 不整体删除？
- D5：owner Issue 门槛以哪个为准：`run-ltzzz-skill-review.mjs` 要求建 Issue，还是 `config/deep-skill-iteration.json` 的 `owner_issue_required=false`？

## 九、请 Deep 分流

- T1：把 2026-11 三条提案与 2026-12 P4 合并成一张裁决请求，绑定原 Task ID，送 GPT；不要再新建重复提案。
- T2：对 12-04 的 `dispatched_at_missing` 做证据回填：从 seat-mail/发件日志/message_id 找真实派单时刻；找不到就保留缺失并写明“无法回溯”，不得用提交时间或推算值；给出生产者侧必填检查。
- T3：出一份 `ltzzz-skill-author` 提案：输入进化条目/失败回执，输出提案草稿、SKILL 骨架、checker 建议；只做分支草稿，不改 main。
- T4：核查外部席分发欠账（Claude、Manus、Kimi 国际、Meta），逐席写 `assigned / returned / unavailable`，不要把 assigned 写成已评审。
- T5：把 `2026-12-mandate-request.json` 与实际的 activation/deployed 记录对账，修正过期 blocker 描述；统一 owner Issue 门槛口径后再送 GPT。

红线：本轮不触碰资金、签名、钱包、Safe、放款、生产写、凭据；不新购 API；不把提案写成已部署。
