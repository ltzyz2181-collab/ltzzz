# 非常规情况下的总控能力：阶段 0 L1 草稿与实现反例（2026-11-29）

- 原 Task ID：`LTZZZ-GPT-UNCONVENTIONAL-CONTROL-20261129`
- decision_id：`deep-2026-11-29-gpt-unconventional`
- GitHub：#713
- 状态：**阶段 0 草稿 / 非联席结论**。relay Claude 与 relay GPT 均未调用（`relay_paid_lane` CLOSED）。
- 基线提交：正文引用核对于 `3524f87f6be72be9e3f7ec86090b22865dfe056f`；PR 分支基于 `47bde64b1c5cf2da664de67f9e310a871a839107`（两者之间仅有自动生成的结果文件变化，未触及所引代码路径）
- 边界：无付费模型调用、无资金动作、无签名/私钥/钱包操作、未读取或输出任何凭据。
- 用途：作为 #713 的独立实现输入；供 relay 恢复后与 GPT 原生架构基线合并，**不得**把本文当作联席结论。

本文只回答一个问题：**当证据不完整时，总控怎样不把“不知道”“没权限”“做不到”混成同一个 BLOCKED，并且还能继续推进可做的部分。**

---

## 0. 结论摘要

1. 现在真正伤总控质量的不是“模型不够强”，是**状态词汇太少**：GitHub 评论协议只有 `[claimed]/[delivered]/[blocked]/[lease-expired]`，`blocked` 一个词同时承载证据缺失、权限缺失、运行时缺失，日报再把它们压成 `blocked_missing_credentials` 这类单值（`knowledge/results/deep-superagent/daily-2026-11-29.json` 的 `mail_intake.qq_shared`）。
2. 不确定度必须**按 claim 记，不按 task 记**。同一个任务可以在代码状态上是 U0、在邮箱状态上是 U2；按任务打一个 U 级，必然要么过度阻塞、要么过度乐观。
3. 三类不足是**正交维度**，不是四个等级：`EVIDENCE_MISSING` / `AUTHORITY_MISSING` / `CAPABILITY_RUNTIME_MISSING` 各自带**作用域**（repo、runner、平台、席位）。五类保留事项（资金、退款终态、签名、私钥/根密钥、钱包）与 U0-U3 完全无关，任何 U 级都不能自动批准。
4. 最小改动可以完全落在现有 Task Hub 上：只给 `[blocked]` 评论和 `status` 快照**追加字段**，不新建队列、不改 claim/lease 语义、不改标签协议。
5. 在没有新模型、没有新预算的前提下，收益最高的三件事依次是：**三维 blocker 分类（P0）→ 证据新鲜度与截断硬门（P1）→ 最小 Decision Record 与更正追加（P2）**。三项都能用现有 `node --test` 回归，不需要任何模型调用。

---

## 1. 三类“不足”的正交分类

### 1.1 定义与判定证据

| 类型 | 一句话定义 | 判定证据（必须可回读） | 典型现状 |
|---|---|---|---|
| `EVIDENCE_MISSING` | 缺的是**事实**：日志、回执、版本、分页、平台读回 | run id + 失败步骤；快照 `at` 与窗口；`truncated/pages_fetched`；回执文件不存在或哈希不符 | #714 之前第 50 页静默截断；邮件快照落后于新邮件 |
| `AUTHORITY_MISSING` | 缺的是**许可**：动作超出明确授权，或命中五类保留 | 命中 `scripts/lib/decision-families.mjs` 的具体 family；授权文件/裁决评论链接 | 付费 relay 调用、退款终态、签名、钱包 |
| `CAPABILITY_RUNTIME_MISSING` | 缺的是**当下这个运行时的能力**：工具、凭据、网络、模型、配额 | 具体错误（超时/401/未安装/凭据缺失）+ **作用域**（哪台 runner、哪个席位、哪个平台） | CI 里 `qq_shared: not_configured`，而桌面端 QQ 可读；模型调用 `outcome_unknown` |

三条硬规则：

- **不得压扁**：不允许把三者写成同一个 `BLOCKED`。允许组合，例如 `U2 + CAPABILITY_RUNTIME_MISSING`，但每个维度必须单独出现。
- **不得跨作用域外推**：一个 runner 缺凭据，不等于“QQ 能力不可用”；一个平台拒绝，不等于替代平台也拒绝。
- **不得用文本分类冒充执行授权**：`classifyReservedFamily()` 只回答“该不该交给 GPT 决策席”，不回答“GPT 是否已批准执行”。

### 1.2 每类不足下“能继续什么 / 必须停什么 / 怎么解除”

| 类型 | 可以继续的无关工作 | 只能停止的具体子动作 | 解除条件 |
|---|---|---|---|
| `EVIDENCE_MISSING` | 不依赖缺失证据的实现、文档、测试、静态检查；已批准且可逆的本地改动 | 依赖该证据的**结论**与**对外动作**（合并、部署、发信、付款） | 拿到可回读证据：run 日志/回执/hash/平台读回；或明确降级为 U1 并写停止条件 |
| `AUTHORITY_MISSING` | 起草方案、列选项、做反例、准备可回滚实现；非保留事项的普通工程 | **仅**该保留动作本身（转账、退款改判、签名、私钥、钱包、付费调用） | GPT 决策席给出新的/修订裁决，或 owner 直接授权；转发文本不算授权 |
| `CAPABILITY_RUNTIME_MISSING` | 改用非付费路径、替代席位、只读分析、离线测试；同任务其他子动作 | 依赖该运行时的那一步（如必须在 CI 内读 Gmail、必须调用某模型） | 该**作用域内**能力恢复并有成功读回；或换到已验证可用的作用域并记录差异 |

### 1.3 与现有 Task Hub 的映射（不新建队列）

现有状态机在 `scripts/lib/task-hub.mjs:155`（`derive()`）与 `:200`（`reapPlan()`）；事件类型只有五种（`scripts/lib/task-hub.mjs:47`）。建议只做**追加式**扩展：

- `[blocked]` 评论追加：`blocker_type=evidence|authority|capability`、`blocker_scope=repo|runner|platform|seat|global`、`unblock_condition=`、`continue_scope=`。
- `status` 快照每行追加同名字段；不带这些字段的旧评论按 `blocker_type=evidence`（旧语义最接近）解析，并在快照里标 `legacy_blocker=true`，不回溯改写历史评论。
- `claim/lease/reap` 逻辑完全不动。blocker 分类不参与 lease 计算。

---

## 2. U0-U3：不确定度分级与可测试判据

### 2.1 分级定义

| 级别 | 名称 | 含义 | 允许的动作上限 |
|---|---|---|---|
| U0 | `VERIFIED` | 关键事实有新鲜、可复算的原始证据 | 可按现有授权执行与对外交付 |
| U1 | `BOUNDED_ASSUMPTION` | 有明确假设，但动作可逆、低影响、有停止条件 | 可带假设推进；必须写假设与停止条件 |
| U2 | `PARTIAL` | 证据不完整，只能做不依赖缺失证据的子任务 | 只做 `continue_scope` 内的动作 |
| U3 | `CONFLICTED` | 来源互相矛盾，或证据已过期到不可用 | 不做结论性动作；先对账或升级 |

### 2.2 可测试判据（每条都能写成断言）

1. **新鲜度**：证据 `at` 早于 `now - max_age` → 不得为 U0。测试：注入固定时钟，`max_age=60min`，`at=now-61min` 断言 `U2`；`at=now-59min` 断言可 U0。
2. **截断**：任何分页结果 `truncated=true` → 依赖该列表的结论不得为 U0。测试：复用 #714 的 fixture（第 50 页仍满），断言 `uncertainty=U2` 且 `evidence.truncated=true`。
3. **冲突**：同一事实两个来源不一致（如两次快照计数不同且窗口相同）→ `U3`。测试：构造两份 `count` 不同的快照，断言 `U3` 且 `conflict_refs` 含两者。
4. **假设可逆性**：U1 必须同时有 `assumption`、`stop_condition`、`rollback` 三个非空字段，否则降为 U2。测试：缺任一字段断言 `U2`。
5. **权限独立**：任何 U 级 + 命中五类保留 → `authority=GPT_RESERVED`，动作仍为停止。测试：`U0 + 钱包` 断言 `blocked`。
6. **按 claim 记录**：一个任务的多条 claim 各自带 U 级；任务级只做汇总（取最保守值），不得覆盖 claim 级。测试：代码 claim=U0、邮箱 claim=U2，断言任务汇总 U2 且两条原始级别保留。

### 2.3 与 GPT 原生基线的差异（先记分歧，不融合）

GPT 原生基线（#713 评论 7249616875）给的是**任务级**四级置信 + 三类阻塞。本文的分歧是：**U 级必须是 claim 级**，任务级只做汇总。理由见 §6-D1。

---

## 3. 反例与失败场景（实现可行性视角）

> 每个反例都给出：现状证据 → 错误后果 → 最小检测/回归。

### C1. 陈旧快照被当作 U0

- 现状证据：`knowledge/results/deep-superagent/mail-fullbox/latest.json` 的 `at=2026-11-28T22:46:32Z`；2026-11-29T02:43Z 到达的邮件不在该快照内（按 `X-GM-MSGID` 在 All Mail 才能定位）。
- 错误后果：日报把“快照里没有”写成“没有新邮件/无待办”，总控据此关闭事项。
- 最小检测：快照读取方强制记录 `at`、`window_since`、`max_age_minutes`；超龄即 `freshness=stale`，相关结论降 U2。
- 回归：固定时钟 + 两份快照 fixture，断言 stale 时 `uncertainty!=U0`。

### C2. 分页静默截断

- 现状证据：#714 之前 `withComments()` 到第 50 页仍在满页时直接返回；修复见 `scripts/task-hub.mjs:84-85`、`:111-117`、`:300-306`，合并提交 `66afa59779d456a4609e69e79eb9215d062e2e22`。
- 错误后果：漏读评论 → 误判“未交付/未 blocked” → 重复派单或错误关单。
- 最小检测：`truncated` 必须进入 `status` 与 `sync` 返回；`sync` 截断时拒绝写标签（已实现）。
- 回归：`scripts/tests/task-hub.test.mjs` 已有 5 个截断用例；后续把 `truncated` 映射到 `uncertainty=U2` 再加 1 个断言。

### C3. “部分 CI”被当作“通过”

- 现状证据：PR #716（#712）改动不触发既有 CI 路径，checks 为 skipped；合并依据是本地 `10/10` 与真实 daily dry-run，而不是完整 CI。
- 错误后果：把“没跑”写成“通过”，或把“其他 job 绿”当作目标 job 绿。
- 最小检测：回执必须记录每个 job 的结论（success/failure/skipped），skipped 不得计入通过；关键路径无 CI 时必须显式写 `ci=not_applicable` 与替代验证。
- 回归：回执 schema 校验器检查 `jobs[*].conclusion` 覆盖全部 job，缺一即拒收。

### C4. 任务租约丢失/抢锁

- 现状证据：`scripts/lib/task-hub.mjs:155-181` 从评论推导租约；`scripts/task-hub.mjs:122-129` 在写入 claim 后重新读取“最后一条 claim”，不是自己的就返回 `claim_lost`；`reapPlan()` 在 `:200-211` 处理过期。
- 错误后果：两个席位同时执行同一任务；或租约过期后旧席位继续写入，覆盖新席位产物。
- 最小检测：所有写操作前校验 `lastClaim.seat == 本席` 且未过期；`claim_lost` 必须停止后续写。
- 回归：模拟并发 claim（单测注入两次评论顺序），断言后写者 `claim_lost` 且无副作用。

### C5. 权限缺失被误判为能力缺失

- 现状证据：`scripts/lib/decision-families.mjs` 只做文本分类；命中五类只表示“应交给 GPT”，不表示已授权。日报/回执里常把“未批准”写成“blocked”。
- 错误后果：把需要裁决的事项当成技术故障，等“能力恢复”；或反过来把技术故障提交给 GPT 裁决，拖慢无关工作。
- 最小检测：`[blocked]` 必须写 `blocker_type=authority` 并附命中 family；仅有 family 而无裁决链接时不得写成 `capability`。
- 回归：`classifyReservedFamily()` 的边界用例 + `[blocked]` 解析用例。

### C6. 能力缺失被误判为全局不可用

- 现状证据：`knowledge/results/deep-superagent/daily-2026-11-29.json` 中 `mail_intake.qq_shared.status=not_configured`、`reason=blocked_missing_credentials`；但桌面端 `~/.config/ltzzz/qq-mail.env` 可实际只读 QQ 信箱。同一能力在两个运行时结论相反。
- 错误后果：CI 缺凭据 → 日报写“QQ 不可用” → 总控放弃该通道，尽管桌面端可用。
- 最小检测：能力结论必须带 `scope`（runner/seat/platform）与 `observed_at`；汇总时按作用域并列，不做全局覆盖。
- 回归：构造“CI missing + desktop ok”双作用域 fixture，断言汇总输出两个作用域而不是一个布尔值。

### C7. 模型超时/结果未知被重试成重复副作用

- 现状证据：`scripts/call-claude.mjs:37` 返回 `anthropic_request_failed_outcome_unknown`；`scripts/lib/claude-review.mjs:76` 写入 `calling_api_outcome_unknown`；多处 `*_outcome_unknown_*_no_retry` 约定（如 `scripts/lib/manus-handoff.mjs:23`）。
- 错误后果：未知结果直接重试 → 重复付费、重复发信、重复提交。
- 最小检测：未知结果一律 `no_retry`，先对账（读回执/账本/平台状态）；只有确认未发生副作用才允许新请求。
- 回归：注入超时异常，断言状态为 `outcome_unknown` 且第二次调用被拒绝。

### C8. 文本命中保留类，但实际未获执行授权

- 现状证据：`scripts/lib/decision-families.mjs:1-3` 明确“命中五类只表示应交给 GPT 决策席，不等于已获得任何执行授权”。
- 错误后果：把“已路由给 GPT”当成“已批准”，继续执行资金/签名动作。
- 最小检测：保留类动作必须有独立的 `authority_ref`（裁决评论/授权文件 + hash）；缺失即停止。
- 回归：解析器拒绝无 `authority_ref` 的保留类 `[delivered]`。

---

## 4. 最小接入 Task Hub（不新建并行队列）

### 4.1 设计约束

- 只扩展**现有** Issue 评论协议与 `status` 快照；不新增 label、不新增队列、不改 claim/lease/reap 语义。
- 所有新字段**向后兼容**：旧评论可解析，旧读取方忽略新字段不受影响。
- 新字段不参与路由决策，只参与**呈现与拒收**（例如：保留类动作缺 `authority_ref` 时拒收回执）。
- 默认关闭写入，先用 `--emit-blocker-fields` 开关灰度；稳定后再默认开启。

### 4.2 文件级改动建议

| 文件 | 改动 | 风险 | 回退 |
|---|---|---|---|
| `scripts/lib/blocker-classification.mjs`（新增，纯函数） | `classifyBlocker({text, evidence, authority, capability})` → `{type, scope, legacy}`；无副作用、无网络 | 低（新文件） | 删除文件即可 |
| `scripts/lib/evidence-freshness.mjs`（新增，纯函数） | `freshness({at, now, maxAgeMinutes})`、`uncertaintyFor({fresh, truncated, conflicts})` | 低（新文件） | 删除文件即可 |
| `scripts/lib/task-hub.mjs` | `blockedComment()` 追加可选字段；`protocolEvents()` 解析新字段（缺省 `legacy_blocker=true`）；`derive()` 暴露 `blocker`；`buildDigest()` 增加一行摘要 | 中（核心状态解析） | 字段解析失败按旧语义；PR 可整体 revert |
| `scripts/task-hub.mjs` | `cmdStatus` 行级/快照级输出 `blocker_type/blocker_scope/uncertainty`；截断时同时 `uncertainty=U2` | 低（只加字段） | revert |
| `scripts/run-deep-superagent-daily.mjs` | `mail_intake` 各通道输出 `scope` 与 `observed_at`；不再把 `blocked_missing_credentials` 写成单值状态 | 中（日报契约） | 保留旧字段，新增字段并存 |
| `scripts/lib/decision-record.mjs`（新增） | 最小 Decision Record 校验：必填 10 字段、`supersedes` 链、`evidence_sha256` | 低（新文件） | 删除文件即可 |
| `scripts/tests/*.test.mjs` | 见 4.3 测试矩阵 | 低 | 随 PR 回退 |

### 4.3 测试矩阵

| 层 | 用例 | 断言 |
|---|---|---|
| 单元 | `classifyBlocker` 六种组合 | 每次只返回一个主类型；组合时 `secondary` 保留；`legacy` 正确 |
| 单元 | `freshness` 边界（59/60/61 分钟） | 只有 `< max_age` 可 U0 |
| 单元 | `uncertaintyFor` 截断/冲突 | 截断→U2；冲突→U3 |
| 单元 | Decision Record 校验 | 缺字段拒收；`supersedes` 指向存在的旧记录；旧记录字节不变 |
| 集成 | `task-hub status` 快照 | 新字段存在；旧评论 `legacy_blocker=true` |
| 集成 | `task-hub sync` 截断 | 仍 `blocked_evidence` 且不写标签（#714 回归） |
| 集成 | daily `mail_intake` 双作用域 | CI missing 与 desktop ok 并列输出 |
| 回归 | 现有 `task-hub.test.mjs` 80 用例、daily 155 用例 | 全绿 |
| 手工 | 真实 `status` 快照对比 | 新旧字段并存，无标签变化 |

### 4.4 回滚

- 所有新字段为追加式；读取方对缺失字段必须容错。
- 灰度开关 `--emit-blocker-fields` 默认关；出问题直接关开关，无需回滚代码。
- 若必须回滚：revert 单个 PR；旧评论不受影响（从未改写历史）。
- 不做数据迁移，不删除任何现有回执或评论。

---

## 5. 没有新模型、没有新预算时的三项最高收益改进

### P0：三维 blocker 分类 + 作用域（收益最高）

- 现状证据：`[blocked]` 单词承载三种语义；`daily-2026-11-29.json` 的 `qq_shared` 单值状态。
- 改动点：§4.2 的 `blocker-classification.mjs` + `task-hub` 字段。
- 预期收益：把“等证据 / 等裁决 / 等能力”分开，减少无关工作被一起停掉；日报可以直接按类型分派。
- 风险：旧评论解析歧义 → 用 `legacy_blocker=true` 显式标注，不猜。
- 回退：关灰度开关。
- **量化验收**：新增 `blocked` 记录中 100% 带 `blocker_type` 与 `blocker_scope`；`status` 快照中裸 `blocked` 计数为 0；新增 ≥8 个单测 + 2 个集成用例全绿。

### P1：证据新鲜度与截断硬门

- 现状证据：#714 已让截断显式；但邮件/日报快照仍可能把陈旧数据当 U0（C1）。
- 改动点：`evidence-freshness.mjs` + 快照读取方强制 `at/max_age`；`truncated` 映射 U2。
- 预期收益：消灭“快照里没有 = 现实没有”的误判；减少基于过期证据的对外动作。
- 风险：`max_age` 设得过小会造成频繁 U2 → 先按通道配置（邮件 60 分钟、任务 15 分钟），并允许显式覆盖。
- 回退：删除配置即回到旧行为。
- **量化验收**：所有快照读取路径 100% 输出 `at/freshness`；注入超龄 fixture 时 100% 降为 U2；截断 fixture 100% 不再产生 U0 结论。

### P2：最小 Decision Record 与更正追加

- 现状证据：裁决散落在 Issue 评论与日报，缺少统一的最小字段；被推翻的结论没有机器可校验的更正链。
- 改动点：`decision-record.mjs` + 校验 CLI；字段：`decision_id`、`task_id`、`at`、`source_commit`、`input_hash`、`evidence_refs`、`facts/inferences/assumptions`、`uncertainty`、`blocker`、`authority_ref`、`options`、`decision`、`stop_conditions`、`verification`、`result`、`rollback`、`supersedes`、`reviewer`。
- 预期收益：裁决可复算；推翻时知道哪个假设失效；新模型接入时有可比对的基线。
- 风险：字段过多导致填写负担 → 只强制 10 个核心字段，其余可选。
- 回退：校验器只读，不阻断现有流程；可逐条启用。
- **量化验收**：新裁决 100% 通过校验；更正记录测试中旧记录 SHA256 不变且 `supersedes` 可解析；缺任一核心字段的样例被拒收。

---

## 6. 与 GPT 原生架构基线的分歧（不预先融合）

GPT 原生基线见 #713 评论 `7249616875`。以下只列**实现可行性视角**的分歧；一致点见 §6.6。

### D1. 不确定度的粒度：claim 级 vs task 级

- GPT 基线：任务级 U0-U3。
- 本文：claim 级，任务级只做保守汇总。
- 理由：同一任务常同时包含“代码已验证”和“邮箱未读回”；任务级单值必然丢失信息。实现上，`[blocked]` 评论天然是按 claim 写的，按 claim 记录不需要新结构。
- 若 GPT 裁决坚持任务级：折中方案是任务级保留汇总值，同时在 `claims[]` 里保留原始级别；不丢信息。

### D2. 双环总控的瓶颈判断

- GPT 基线：外环 Deep Runtime Orchestrator + 内环 GPT Kernel 的双环结构。
- 本文：结构不是当前瓶颈；**状态词汇与证据新鲜度**才是。双环如果没有三维 blocker 与 claim 级 U 级，仍会把三类不足压成 BLOCKED。
- 分歧性质：不反对双环，反对在词汇层未修复前先扩结构。

### D3. 能力缺失必须带作用域

- GPT 基线：`CAPABILITY_RUNTIME_MISSING` → 转替代席/非付费路径。
- 本文：必须先记录作用域，再决定替代。CI 缺 QQ 凭据而桌面可用，若按全局能力缺失处理，会错误地放弃通道。
- 实现：`blocker_scope` 必填；汇总按作用域并列。

### D4. append-only 需要机器强制

- GPT 基线：更正记录追加，旧结论原样保留。
- 本文：仅靠约定不够；需要 `supersedes` 链 + 旧记录哈希校验，否则“追加”可能变成静默覆盖。
- 实现：`decision-record.mjs` 校验旧记录字节未变；CI 可选校验。

### D5. 影子对比的“相同上下文预算”跨提供商不可保证

- GPT 基线：同输入、同工具 schema、同上下文预算。
- 本文：不同提供商的 tokenizer/上下文窗口不同，“同预算”无法严格相等。可执行的做法是：固定**公开脱敏 fixture 的哈希与字节数**，记录实际 token 数与 `finish_reason`，把截断作为失败而不是忽略。
- 验收：两侧都 `finish_reason=stop` 且未触发截断才进入比较；否则该样本作废并记录原因。

### D6. 一致点（不构成分歧）

- 三类阻塞正交、允许组合（U2 + capability）。
- 五类保留事项不由执行席自动批准。
- 裁决记录要区分事实/推断/假设。
- 新模型先 shadow-only，不直接接生产动作。
- 执行席可以提交反例与风险，但不拥有否决权。

---

## 7. 下一步与协作边界

1. 本文件是**阶段 0 草稿**，供 GPT 总控与 relay 恢复后的联席合并使用；不声称已与 GPT 基线融合。
2. relay 恢复前，可先做 P0/P1/P2 中**不依赖付费模型**的纯函数与测试；按 #713 要求，改代码前需在 #713 评论给出精确文件范围与验收命令。
3. 任何涉及五类保留事项的动作仍只由 GPT 决策席裁决；本文不构成授权。
4. 本文件可被后续 `supersedes` 记录替代；替代时保留本文件与哈希。

---

## 8. 证据与可复算信息

- 基线：引用核对 `3524f87f6be72be9e3f7ec86090b22865dfe056f`；PR 基于 `47bde64b1c5cf2da664de67f9e310a871a839107`
- 关键路径：
  - `scripts/lib/task-hub.mjs:47`、`:155-181`、`:200-211`
  - `scripts/task-hub.mjs:84-85`、`:111-117`、`:122-129`、`:300-306`
  - `scripts/lib/decision-families.mjs:1-3`、`:1-60`
  - `scripts/call-claude.mjs:37`、`scripts/lib/claude-review.mjs:76`、`scripts/lib/manus-handoff.mjs:23`
  - `knowledge/results/deep-superagent/daily-2026-11-29.json`（`mail_intake.qq_shared`）
  - `knowledge/results/deep-superagent/mail-fullbox/latest.json`（`at=2026-11-28T22:46:32Z`）
- 相关合并/运行：
  - #714 → PR #715 → `66afa59779d456a4609e69e79eb9215d062e2e22`；CI Task Hub 80/80
  - #711 → 平台验收 run `46217080655`；并发证据 run `46217083144`
  - #712 → PR #716 → `b4c0ea3450259b1fb73a2e4befde6728a87a2356`（checks skipped，本地 10/10）
- 执行元数据：`logical_seat=desktop-claude`；`client=Claude Code (desktop)`；`actual_provider=deepseek`；`model=deepseek-chat`（执行环境元数据）；`paid=false`；`financial_execution=false`；`relay_calls=0`。
- 未执行：未调用 relay、未调用付费模型、未改代码、未部署、未触碰资金/签名/钱包。
