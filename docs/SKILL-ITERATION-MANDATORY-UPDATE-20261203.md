# 技能迭代强制更新检查（2026-12-03）

## Owner 要求

技能必须实际更新，不能一直停留在旧版本；GPT 如果不能开通会员或自行修改，由 Deep 执行。下月必须实现更新。

## 现行边界

- 2026-12 的 P1/P2/P3 已有 GPT `CONDITIONAL_APPROVE`，但代码层仍要求当前 `core_sha256` 绑定至少两家原生 provider 的 activation 证据。
- 未完成该证据前，不得把“已批准”写成“已更新”或“已部署”。
- 资金、退款终态、签名/私钥、钱包含五签 Safe、凭据不在技能迭代范围内。

## 硬截止

- 从 `2027-01` 起，每个自然月必须在 `15` 日 UTC 前留下 `knowledge/results/skill-iteration/<YYYY-MM>.json`，且满足：
  - `status = deployed`
  - `decision_id` 非空
  - `deployment.commit` 为 40 位提交
  - `deployment.at_utc` 可解析
  - `deployment.core_sha256` 为 64 位哈希
  - `deployment.activation_path` 为 `knowledge/results/skill-review/<16位>/activation.json`
- 缺记录、状态不是 deployed、或绑定证据不完整，检查失败。
- 当前月份在 15 日之前为 `pending`；到 15 日仍未部署则失败。
- 历史月份没有 deployed 记录时，后续月份不能自动越过。

## 执行入口

- 检查脚本：`node scripts/check-skill-iteration-mandate.mjs`
- 单元测试：`node --test scripts/tests/skill-iteration-mandate.test.mjs`
- 定时工作流：`.github/workflows/skill-iteration-mandate.yml`（每日 08:00 UTC）

## 失败后的处理

1. 不得把失败改写成成功，不得伪造 activation 或 native review。
2. 立即写一张绑定原 Task ID 的阻塞回执，并通知 GPT 决策席。
3. 如果原因是缺少原生 review 凭据或 provider，由 Deep 协调可用执行席补齐；费用和 provider 选择仍按 GPT 裁决执行。
4. 更新完成后写入真实 `deployment` 证据，重新运行检查。

## 当前状态

- 2026-12：`approved_pending_activation_evidence`，尚未计入 deployed。
- 2027-01 强制更新检查已启用；当前日期未到截止日，检查为 `ok/not_due`。
