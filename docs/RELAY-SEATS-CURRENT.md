# 中转席位（relay-gpt / relay-claude）当前分工

更新时间：2026-12-01
依据：owner 2026-12-01 席位分工；权限与保留事项仍按 `config/owner-authority-20261119-open-execution.json` 与 2026-11-20 五类保留。
本文件 2026-11-19 版「relay-claude 只做小范围改动、不适合跨模块重构」的表述已被下节取代。

## 权限

| 席位 | 读取 | 写入 | 裁决 | 资金类 |
|---|---|---|---|---|
| relay-gpt | 全仓 | 决策记录、Issue 评论 | 普通事项具约束力 | 不接触 |
| relay-claude | 全仓 | 代码/文档 PR（限卡上 `paths:`） | 只复核，不裁决 | 不接触 |

中转调用档位在 `config/relay-seat-policy.json` 的 `profiles` 里：
`adjudication`（≤900 输出 token，单次 ≤$0.05）与 `code`（≤2000 输出 token，单次 ≤$0.05）。
余额底线由 owner 2026-11-28 指令停用（`knowledge/results/relay-seat/seat-state.json` 的 `floor_enabled=false`）；
per-call / daily / project 上限仍保留，余额不足由 owner 充值，不以余额作为阻塞理由。

## 按强项分工（2026-12-01 生效）

### relay-claude —— 主力工程复核席

优先派：
1. 多文件代码实现与重构；
2. 疑难 Bug 定位与修复；
3. 测试编写、回归用例补充；
4. 代码审查（缺测试、命名不一致、边界漏判、可回退性）。

不要派：模糊范围的总控任务；没有验收边界的长期任务。

### relay-gpt —— 架构与审计席

优先派：
1. 架构设计与接口规划；
2. 复杂推理、多方案权衡；
3. 测试矩阵设计；
4. 故障分析与根因定位；
5. 独立审计（证据链、口径一致性、边界清单）。

不要派：持续轮询；接管整个任务队列。

## 怎么用

- 裁决：卡片打 `autoloop:adjudicate`（默认 relay-gpt）或 `autoloop:adjudicate:claude`。
- 写代码：卡片打 `autoloop:exec:relay-patch`，并在正文写
  `paths: docs/a.md, scripts/tests/b.test.mjs`，`---` 之后写任务。
  relay-claude 只能改这些路径；钱包、`.env`、密钥、凭据路径即使在 `paths:` 里也会被拒绝。
  写完后由 `node scripts/relay-patch.mjs --verify-only` 自检，再走正常 PR/合并。
- 邮件：卡片打 `mail:send`，见 `docs/AUTOLOOP-CURRENT.md`。
- 每次中转调用按次记账，写入 `knowledge/results/relay-seat/balance-ledger.json`。

## 边界

- 保留事项（资金、付款、放款、转账、退款终态、签名、私钥、助记词、钱包、五签 Safe、凭据与密钥）
  永远不送进中转席。
- 中转裁决产生的是「做不做、按什么范围做」，不等于执行结果；执行结果以仓库回执为准。
- 中转模型是第三方聚合站，提示词会经过其服务器；不得把凭据、客户敏感资料放进 prompt。

## 当前实际状态（2026-12-01 核对）

- 通道：历史上有真实调用记录（`knowledge/results/relay-seat/calls/`，最近一次 2026-11-27，claude-sonnet-4-6）；
  验收 `acceptance-verdict.json` = accepted（7 pass / 0 fail）。
- 交付：`knowledge/results/relay-patch/` 至今没有记录，说明 relay-claude 还没有真正改过代码并合并。
- 今日两个 workflow（`Relay issue run`、`GPT authorized relay budget close`）全为 `skipped`，
  即当前没有卡片打 `autoloop:adjudicate` / `autoloop:exec:relay-patch` 标签，中转实际处于待命状态。
