# OKX / Aave 资金去向对账（2026-10-17 轮次）

状态：reconciled_external_exchange_records  
用途：把此前只存在于 Issue / funded-invest 回执中的交易所成交，补进钱包账本可追溯索引。  
边界：不改写历史本金、不新增交易、不把交易所账本成交伪装成链上 tx。

## 1. 执行路径

- 轮次：OWNER-FUNDED-20261017-01
- 执行：GitHub Actions Funded invest dispatch
- run：39080147185 / 39080414262
- 触发者：owner GitHub 账号；不是某个 AI 单独手动下单
- 交易所：OKX 子账户
- Base USDC 充值地址：0x217ba12313a5555b3bd6d4cf64893f74e8fba117
- 同账户资金划转：3206326046（confirmed）
- USDC→USDT 兑换单：4019092571635978240，净得 20.0224 USDT

## 2. 四笔 BTC-USDT 现货成交

| 逻辑席位 | 预算 USDT | 成交 BTC（手续费前） | 支出 USDT | OKX 订单 ID |
|---|---:|---:|---:|---|
| gpt | 4.539615 | 0.00005548 | 4.514457532 | 4019101158148018176 |
| grok | 4.882227 | 0.00005966 | 4.854587894 | 4019101189018095616 |
| doubao | 6.08137 | 0.00007432 | 6.047485288 | 4019101220223717376 |
| deepseek | 4.496788 | 0.00005495 | 4.47167714 | 4019101252872179712 |

合计：

- 现金支出：19.888207854 USDT
- 手续费后 BTC：0.00024416559
- 兑换剩余：0.134192146 USDT
- 交易所成交 tx_hash：null（账本交易，不是链上 tx）

## 3. Aave

- 原 20 USDC 轮次已分配；其中 15.503212 USDC 在原金库 Aave 仓位。
- DeepSeek 4.496788 USDC 于 2026-10-18 由金库 supply onBehalfOf 子钱包 0xbc24b9a2d0c61705602257565d8c0064effe253e。
- 子钱包 supply tx：0x9b274424ace3329c2dfda53a3f86e7b61a49b09a5e1f47865e4f197c5d9e0db2
- 子钱包自行控制提款；金库不能代提。当前新赎回未授权。

## 4. 为什么之前不在 transactions.json

agent-wallet/transactions.json 只记链上 tx；OKX 成交 tx_hash=null，因此没有被放进 transactions 数组，导致账本看起来“没有这笔”。  
本文件补的是索引与对账证据，不把交易所账本成交重复计成链上支出。

## 5. 当前裁决边界

- OKX BTC-USDT 仍不在 funded-invest-plan.json §1 白名单；要恢复买卖，先由 owner/GPT 改章程 v0.2，不能执行席自行扩权。
- OKX API 四件套当前缺 passphrase；由 OKX 账户管理员/owner 提供，AI 不索取、不保存、不打印。
- WEP3 AAVE 新赎回需 GPT decision_id + 金额/目标/签名；历史 exit_plan 演练不等于新授权。

来源：
- ops/dispatch/OWNER-SUBACCOUNT-CLOSEOUT-20261017.md
- knowledge/results/funded-invest/OWNER-FUNDED-20261017-01-controller-closeout.json
- knowledge/results/funded-invest/okx-funding-39080414262.json
- GitHub #128/#129
