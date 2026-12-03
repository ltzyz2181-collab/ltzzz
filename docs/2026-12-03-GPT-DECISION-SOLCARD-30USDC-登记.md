# GPT 正式裁决登记：SolCard 30 USDC 充值（2026-12-03）

- Decision ID：`GPT-DECISION-SOLCARD-DEPOSIT-30USDC-20261203-01`
- Task ID：`SOLCARD-DEPOSIT-30USDC-20261202`
- 收到时间：2026-12-03T01:45:22Z（邮件时间 2026-12-02 19:45:22 -0600）
- 来源：`ltzyz2181@gmail.com`
- Message-ID：`<CAHGtFJhg4brGaeZibgk8nUT9Aptic=Hj8Xd-HSZtw4GfrtXcww@mail.gmail.com>`
- 主题：`[GPT总控正式裁决] SOLCARD-DEPOSIT-30USDC-20261202｜本次不付款，补尽调后重议`

## 结论

- Q1 = **D**：本次 30 USDC（Base）发票不付款；先补尽调，再决定是否重开新发票。
- 发票过期即作废，**禁止沿用旧地址**；不得因倒计时而降低核验标准。
- Q2：本次不授权任何地址出款；不使用五签 Safe，不得临时切换其他资金来源。
- Q3：本次无出款、无开卡、无会员开通；不得写成已付款/已到账/已开卡。
- Q4：发票到期后由豆包在 SolCard 网页重新生成并回传；**重新生成不等于获得付款批准**。

## 裁决指出的证据缺口

1. 费用差异：页面 30 USDC 扣 10 卡费 + 1 充值费，预计 19 入卡；官方帮助中心列 5% 充值费，按 30 应为 1.5 + 10 = 18.5，存在 0.5 USD 差异。
2. 发卡主体：运营方 SC PAYMENTS LIMITED（香港），但其自身不是发卡机构；issuer 法定名称与牌照信息未在证据中明确。
3. 付款钱包 USDC 余额与 Base gas 未复核。
4. OpenAI 官方 ChatGPT Plus 为 20 美元/月；所谓 8U 并非官方 Plus 月费，须以账户内实际订阅页为准。

## 后续补证任务（A–F）

- A. 发卡机构完整法定名称、注册/牌照监管信息、Visa/Mastercard 项目关系、持卡人协议。
- B. 解释 1 USDC 与官方 5% 费率差异，提供应用内完整费用明细与退款/提现门槛。
- C. 核实 OpenAI/ChatGPT 实际可支付性与拒付处理。
- D. 确认账户地区/KYC 资格与条款一致。
- E. 在受控钱包界面只读回读 Base USDC 余额与 ETH gas；不签名、不转账。
- F. 核实所谓 8U GPT 会员的准确产品名称。

## 授权边界

- GPT 负责制定项目预算、审核卡片费用/用途、审查消费回执并决定后续充值。
- 当前对 SolCard 的 30 USDC 转账未获批准。
- 任何后续资金动作须先有新裁决和可核验付款执行链路。
- 本登记不改变五类保留事项：资金、退款终态、签名/私钥/助记词、钱包含五签 Safe、凭据值。

## 零资金不变量

`amount_usd=0`、`paid=false`、`financial_execution=false`。Deep 登记裁决、阻止本次付款、协调豆包补 A–F；日常工程任务不因本卡事项停摆。
