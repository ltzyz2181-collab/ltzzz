# 进化看板 / 经验看板 canonical 路径（2026-12-03）

本文件回应 #792 T3（LTZZZ-BOARD-EVOLUTION-CANONICAL-20261203）：明确「进化看板」与
「经验看板」的唯一路径，并把读取动作接进每日审计。只登记事实，不编造任务状态。

## 一、canonical 路径

| 用途 | canonical 路径 | 说明 |
| --- | --- | --- |
| 经验条目（进化看板内容） | `knowledge/evolution/<YYYY-MM-DD>-evolution-entries.json` | 每个日期一个 append-only JSON 文件；现有 2026-11-27、2026-12-01 两份 |
| 学习事件与摘要 | `knowledge/learning/events/`、`knowledge/learning/summary.json` | 由 `AI-START-HERE.md` 登记（PR #791） |
| 任务状态看板 | `ops/task-continuity/board.json` | 唯一状态源；每个任务只保留一个 `next_action` 与一个 `next_owner` |
| 经验检索（advisory） | `knowledge/lessons/` | Harness 返回的 lesson ID 是提示数据，不是授权或执行命令 |

`knowledge/evolution/summary.json` 在本仓库**不存在**；不要把它当 canonical。摘要以
`knowledge/learning/summary.json` 与外层看板 `board.json` 为准。

## 二、每日审计读取清单（实际读取文件）

1. `config/owner-authority-20261120.json`、`docs/OWNER-AUTHORITY-CURRENT.md`：五类保留边界。
2. `ops/task-continuity/board.json`：`updated_at`、五类条目、当日派单状态。
3. 最近一份 `knowledge/evolution/*-evolution-entries.json`：确认进化条目仍绑定可执行检查。
4. `node scripts/harness.mjs before receipt,model_output,input_hash,external_platform`：记录本轮 lesson IDs。
5. GitHub open issues（`seat:desktop-claude`）与 `task-hub poll --seat desktop-claude`：真实队列状态。

每日回执必须列出「实际读取的文件」与「最新 lesson ID」，检索不等于采纳或验证。

## 三、本轮（2026-12-03）Harness lesson IDs

- `L-20261030-002`：无引用来源时留空并写 `unverified`。
- `L-20261030-003`：模型输出必须有 `finish_reason=stop` 与完成标记，且核心记忆需完整性校验。
- `L-20261117-006`：部署前后都要落 `ops/deploy-receipts/` 回执，绑定 code_commit 与代码哈希。
- `L-20261030-001`：提交标题/状态行必须来自回执自身状态字段。
- `L-20261030-004`：记录 `executed_by` 与 model，席位名只是分配。
- `L-20261101-001`：注入时钟统一，明确测试允许侧与拒绝侧。
- `L-20261030-007`：每个输入 hash 记录路径、sha256 与 commit。
- 最新（按日期）：**`L-20261117-006`**。

## 四、五类保留（只登记，不执行）

资金与金融资产处置、退款终态、签名、私钥/助记词/根密钥、钱包（含五签 Safe）只由
GPT 决策席裁决。看板条目 `RESERVED-FIVE-FAMILIES` 只记录边界，不产生待办。

## 五、事实纪律

- 未运行写 `not_run`，未验证写 `unverified`，不把 CI 通过写成线上验收。
- 看板 `updated_at` 在 2026-12-03 已刷新为 `2026-12-03T02:01:00.000Z`。
- 本次刷新只登记可核验的 Issue 状态与仓库文件，不推测其他席位进度。
