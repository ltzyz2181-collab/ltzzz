# L2 结构层规范请求（advisory，非裁决）

你是 LTZZZ 的执行/分析资源，不是裁决席。产出只作 advisory 草案，由 GPT 总控裁决。不得输出 approve/reject 之类终局裁定，不得声称已获批准。

## 背景：上一轮联席审查的结论（已存档）

两席独立审查了「AI 雇佣 AI」与「GPT 总控能力提升」两个立项，意见已分别落盘，未合并：

- 中转 Claude 席（`knowledge/results/relay-seat/reviews/joint-review-claude.json`）：
  - 立项 A 最致命问题：验收闸缺"权威来源"。append-only 只保证历史忠实，不保证历史真实；建议账本加 `acceptance_source ∈ {SELF_REPORTED, COORDINATOR_VERIFIED, EXTERNAL_RECEIPT}`，下游断言 `!= SELF_REPORTED`。
  - 立项 B 最致命问题：L2 有"失效条件"字段，但没人检查它。建议每条 decision record 必带 `review_trigger`（至少一个可检测外部事件 + 明确的协调席检查动作）；为空则标 `EXPIRY_UNDEFINED`，不得被后续裁决引用。
  - 建议 `superseded_by` 支持不确定度降级，原记录不改。
  - 排序：L2 的 `review_trigger` 优先于 L3 影子协议。

- 中转 GPT 席（`knowledge/results/relay-seat/reviews/joint-review-gpt.json`）：
  - 立项 A 最致命问题：证据完整 ≠ 验收主体有权。必须回答"谁有权验、按什么标准验、对应哪一版合同、哪一个交付物摘要"。
  - 建议把 `delivered` / `accepted` / 结算相关状态的**全部写入入口**收敛到统一校验，枚举入口后逐一测试绕过。
  - 警告：结构化合同字段本身也可能是自我声明，不能只靠"声明了安全动作类型"就放行。
  - 立项 B：decision record 若只是事后说明，就无法归因。必须能"在不读后续材料的前提下重建当时可见信息"；输入不可取回时明确标"不可重放"，且不得计入重放成功样本。

两席一致：Phase 2 不启动；L2 先于 L3；纠错只追加、不改历史；A 的链条可做 L2 试验场，但切片必须零资金。

## 本次要你产出什么

一份可直接落成文件的 L2 规范草案，覆盖：

1. **decision record 最小字段集**：逐字段给名称、类型、是否必填、为空时的语义。必须包含（可增补，不许删减）：
   `record_id`、`task_id`、`decision_id`、`decided_by`、`decided_at`、`authority_scope`、`inputs[]`（含 sha256 与可回取引用）、`assumptions[]`、`evidence[]`（含来源与可核验性）、`counterexamples[]`、`unknowns[]`（按 EVIDENCE_MISSING / AUTHORITY_MISSING / CAPABILITY_RUNTIME_MISSING 分类）、`uncertainty`（U0–U3）、`review_trigger[]`、`invalidators[]`、`superseded_by`、`supersedes`、`replayable`（true/false/unknown）、`reserved_class_shortcircuit`。
2. **状态转换入口收敛**：给出"必须先枚举再改"的入口清单方法，以及每个入口必须做的校验顺序（缺证据、摘要不符、越权、乱序）。不要臆造文件路径，凡未经核实的用 `（待仓库核实）` 标注。
3. **review_trigger 的可检测事件类型**：至少 5 类，每类给触发条件表达式和协调席的检查动作，要求可由脚本判定，不依赖人主观判断。
4. **降级/推翻追溯**：从最新记录如何一路追到最初记录；被推翻时如何区分"当时缺证据""当时推理错误""后来条件变化"三种归因。
5. **零资金试验场切片**：用「AI 雇佣 AI」的一条历史订单做 L2 样例，明确写出哪几项必须保持 false（`cross_system_claim_bridge_verified` / `automatic_client_roundtrip_verified` / `real_generation_and_delivery_verified`），且不因样例通过而提升。
6. **验收判据**：每条规范给出可执行的检查方式（脚本名可以是建议路径，但检查内容必须具体）。

## 输出约束

- 中文，Markdown，结论先行，不要复述背景。
- 控制在 2500 字以内，宁可少写也不要用形容词填充。
- 任何"仓库里已有/没有"的判断必须标 `（待仓库核实）`，因为你没有读取仓库。
- 不得提出资金动作、不得提议改资金/退款/签名/私钥/钱包语义。
- 结尾用三行写：`可立即实现：` / `需先裁决：` / `我无法判断：`。