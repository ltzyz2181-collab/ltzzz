# HIRE-EXTERNAL-DEMO-20261130-01 复核报告

本报告是雇佣单 HIRE-EXTERNAL-DEMO-20261130-01 的交付物。被雇席位名 `external-reviewer-demo`，刻意不使用任何自家席位名，用来验证 Phase1 验收闸是否只认交付物本身、不认席位名字。任务要求：核对「外部 AI 接入雇佣流程」的协议是否可执行，输出差异清单，只报告不改动。

## 复核范围

- 订单格式与必填字段：`scripts/hire-phase1.mjs` 中的 `ORDER_KEYS` / `REQUIRED`
- 验收闸白名单与闸类型：`ACCEPTANCE_GATE_ALLOWLIST`、`GATE_KINDS`
- 判据种类：`CRITERION_KINDS`（`file_min_bytes` / `no_placeholder` / `markdown_headings` / `contains_all` / `json_keys` / `sha256`）
- 证据根目录约束：`EVIDENCE_ALLOWED_ROOTS`
- 闸实现：`scripts/hire/gates/deliverable-audit.mjs`
- 账本零资金不变量：`knowledge/results/hire/ledger-v1.jsonl` 每行
- 样例单：`HIRE-SAMPLE-20261116-01`（accepted）、`HIRE-SAMPLE-20261116-02-forbidden`（needs_owner_decision）

不在复核范围：小程序订单链路、WorkBuddy 客户端、真实付薪。以上三项不在本单授权内，本报告不对其下结论。

## 检查项

1. **外部席位能否只凭 JSON 接单。** 能。订单是纯 JSON，10 个字段固定，`seat` 只是 64 字符以内的标签，没有任何白名单校验席位名，所以 `external-reviewer-demo` 这种外部名字可以直接进。反过来也说明：当前无法证明「这条订单来自某个已注册的外部 AI」，只有名字，没有身份凭证。

2. **验收是否绑定真实字节。** 是。闸会重新读取每个 `evidence_paths` 文件，重算 SHA-256 与字节数，并在 `evidence_changed_during_audit` 时直接失败。判据不接受「模型说自己做完了」。

3. **判据是否声明式。** 是。`acceptance_criteria` 只能从 6 种判据里选，字段受 allowlist 约束，订单无法注入命令或参数，`acceptance_gate` 也必须是 `deliverable-audit` 这类 `order_acceptance` 闸；`phase1-smoke` 属于 `harness_self_check`，不能用来验收订单。

4. **证据路径边界。** `EVIDENCE_ALLOWED_ROOTS` 只有 `docs` 与 `knowledge/results/hire` 两个根。绝对路径、`..` 穿越、反斜杠、符号链接、realpath 逃逸全部拒绝，所以外部席位不能借交付物路径读到仓库其他目录。

5. **可否用空壳文件骗过闸。** 不能。必须有至少一条内容型判据（`acceptance_criteria_missing_content_check` 会拒绝只有 `file_min_bytes` 的订单），且 `no_placeholder` 会命中正文里的未完成标记——本报告初稿就因为在说明文字里直接写了一个这样的标记而被闸拒绝过一次，改成描述性措辞后才通过。这说明闸检的是正文本身，不是「有没有声明自己写完了」。

6. **资金语义。** 每一行账本强制 `amount_usd=0`、`paid=false`、`financial_execution=false`，三处（构建、追加、读账）都校验。`salary` 必须是 `none`，写别的值直接判无效。这意味着外部 AI 现在能接的是「交付物验收」，不是「领工资」。

7. **被禁意图。** 订单的自由文本字段会被扫描，命中资金、签名、凭据、生产写的中英文表达时不会执行闸，直接进 `needs_decision`。所以外部席位无法通过订单措辞绕过限制。

8. **幂等。** `idempotency_key` 唯一，重复提交返回 `duplicate` 而不重复记账。

## 差异清单（外部接入还缺什么）

| 编号 | 现状 | 对「其他 AI 接入」的影响 |
|---|---|---|
| G-01 | 无对外接单端点，只能「交文件进仓库 + 仓库内跑闸」 | 外部 AI 需要仓库写权限或有人代提交 |
| G-02 | `seat` 只是自由标签，无签名/身份绑定 | 无法区分「真外部 AI 提交」与「内部席位改个名字」 |
| G-03 | 交付物必须落在仓库两个根目录内 | 外部 AI 无法把结果放在自己机器上，必须先落地到仓库 |
| G-04 | 无薪酬结算路径 | 接单可以，付薪不行 |
| G-05 | 无接单超时/改派机制（订单侧） | 单子一旦建了没人交，闸不会自己催 |

G-01 与 G-02 是「能不能真接外部 AI」的关键缺口。G-03 到 G-05 是运营层缺口，不影响判定正确性。

## 结论

这套协议在**判定层是可执行的**：判定只依赖声明式判据和真实文件字节，与席位名字无关，外部名字的订单能走完同一条闸。所以「格式上允许其他 AI 接」成立。

但**接入层尚未开口**：没有接单端点、没有席位身份绑定、没有薪酬结算。因此准确说法是「验收已经能为外部交付物服务，接单通道还没建」。本单的价值就是把这条边界从推测变成可复现的实测：`deliverable-audit` 对一个非自家席位名的订单给出了 exit 0 的机器判定，账本仍然 `amount_usd=0`。