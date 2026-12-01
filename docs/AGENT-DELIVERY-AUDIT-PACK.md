# Agent 交付审计包（Agent Delivery Audit Pack）

任务：`LTZZZ-AGENT-DELIVERY-AUDIT-PACK-MVP-20261130-01`（GitHub #749）
裁决：`GPT-AGENT-DELIVERY-AUDIT-PACK-20261201-01`（APPROVE，按原卡直接实施）

本审计包把「派单 → 输入/输出哈希 → 执行席与 provider 证据 → 测试 → PR/合并 → CI → 部署 → health → 同 SHA smoke → 回滚」串成一份可离线复算的 JSON。它只记录证据与声明，不执行部署、不调用模型、不触碰资金。

## 1. 结论先行

- 审计包能证明的：**谁**在**哪个 commit**上，用**哪些字节**，跑出了**什么结果**，以及这些声明是否有对应证据。
- 审计包不能证明的：模型「真的理解」、客户「真的满意」、邮件「真的进了收件箱」、成本「真的已结算」——除非有独立证据字段。
- 缺证据时字段写 `null` / `unavailable` / `unknown`，**不得推断、不得补造**。

## 2. 文件与命令

| 用途 | 路径 |
| --- | --- |
| JSON Schema | `schemas/agent-delivery-audit-pack.v1.json` |
| 库 | `scripts/lib/delivery-audit.mjs` |
| CLI | `scripts/agent-delivery-audit.mjs` |
| 兼容入口 | `scripts/export-audit-bundle.js`（旧 47 行 stub 已改为转发）；不带参数时导出 complete 到 `knowledge/results/agent-delivery-audit/` |
| 完整合成样例 | `fixtures/delivery-audit/complete.json` |
| 缺证据合成样例 | `fixtures/delivery-audit/incomplete.json` |
| 测试 | `scripts/tests/delivery-audit.test.mjs` |

```bash
# 导出合成审计包（会按 content 计算 sha256/bytes 与 bundle_sha256）
node scripts/agent-delivery-audit.mjs export --fixture complete --out /tmp/audit.json

# 校验（schema + 哈希 + SHA 绑定 + 声明与证据一致性）
node scripts/agent-delivery-audit.mjs verify --bundle /tmp/audit.json \
  --expected-source-sha <40位commit> --root <仓库根目录>

# 只校验 schema
node scripts/agent-delivery-audit.mjs validate --bundle /tmp/audit.json
```

退出码：`0` 通过；`1` 有错误；`2` 用法或读取失败。`--json` 输出机器可读结果。

## 3. 阶段状态

verifier 对每个阶段单独标注，不把「某一步成功」推成「整条链通过」：

| 阶段 | 通过条件 |
| --- | --- |
| `generated` | task + source + 至少一个 output |
| `submitted` | 有 PR 号或 commit |
| `reviewed` | review.status=complete 且有 verdict |
| `ci_passed` | 所有 run 结论 success、head_sha 等于 source，且 required checks 全 success |
| `merged` | PR state=merged 且有 merge_sha |
| `deployed` | deploy.status=deployed 且部署 SHA 等于 source |
| `health_readback` | health.status=ok 且 health SHA 等于 source |
| `same_sha_smoke` | smoke.status=ok 且 smoke SHA 等于 source |

`not_claimed` 表示「没有声明做过」，不等于失败；`missing` 表示「声明了但缺证据」；`failed` 表示「有反面证据」。

## 4. 不得混用的等价关系

verifier 会把这些混用判为错误：

1. **SMTP 250 ≠ 收件箱送达**。`smtp_code=250` 只表示服务器接收；要声称 `email_inbox_delivered`，`delivery_status` 必须是 `inbox_confirmed` 并有收件侧证据。
2. **模型自报 ≠ provider attestation**。`attestation_source=self_report` 不能支撑 `provider_attested=true`；需要 provider 响应元数据（actual_provider + model + request_id）。
3. **估算成本 ≠ 官方账单**。`cost_source=estimated` 不能支撑 `cost_official_bill=true`。
4. **部署 job success ≠ 线上可用**。部署 job 成功但无 health 回执，判 `deploy_job_success_without_health`。
5. **CI 通过 ≠ 线上验收**。CI 只证明该 SHA 的自动检查通过。
6. **同 SHA smoke 缺失**：只要 `deploy.status=deployed`，没有同 SHA smoke 即为错误。

## 5. 第三方验收模板

收到审计包后按顺序核对，任一项不满足即退回：

- [ ] `task.task_id` 与原派单一致；`task.decision_id` 能追到裁决记录。
- [ ] `source.commit_sha` 是完整 40 位，且与 PR head / CI run / 部署回执一致。
- [ ] 每个 `outputs[].sha256` 能用包内 `content` 或磁盘文件复算一致。
- [ ] `tests[].command` 是真实执行过的命令，`exit_code` 与实际输出一致。
- [ ] `ci.runs[].head_sha` 等于 `source.commit_sha`，required checks 全部 success。
- [ ] `vcs.pr.state=merged` 且有 `merge_sha`；merge_sha 能在仓库历史中找到。
- [ ] `deploy.status=deployed` 时，`deploy.source_sha`、`health.source_sha`、`smoke.source_sha` 三者都等于 `source.commit_sha`。
- [ ] `deploy.rollback` 非空，且是可执行的回退方式。
- [ ] 包内没有私钥、token、密码、客户个人/支付资料（verifier 会做基础扫描）。
- [ ] 不把 `estimated` 成本写成官方账单，不把 `self_report` 写成 provider 证明。

模板输出建议：

```json
{
  "accepted": false,
  "checked_at_utc": "2026-12-01T10:00:00Z",
  "bundle_sha256": "<复算值>",
  "failed_items": ["same_sha_smoke", "rollback_path_missing"],
  "reviewer_seat": "<独立验收席>",
  "note": "只记录事实；不接受口头补充替代字段证据。"
}
```

## 6. 回滚

本审计包只新增 schema/CLI/文档/测试，运行时行为为零；回滚方式为回退对应 commit。`automatic_rollback=false`。若审计包被接入其他流程，回滚同样只回退接入提交，不改历史回执。

## 7. 边界

- 不进行真实资金、付款、退款终态、签名、私钥/助记词/根密钥、钱包或五签 Safe 操作。
- 不读取、写入、发送客户个人/支付资料；不把私人邮件正文、Secret、token、密码放入仓库或审计包。
- 不进行付费模型调用；不使用无限额 key；不重放 `outcome_unknown`。
- 不对外发布、不报价、不签约、不收款；不改变生产支付/结算逻辑。
- 历史 receipt 字节与 SHA 不变；只做 append-only 追加。
