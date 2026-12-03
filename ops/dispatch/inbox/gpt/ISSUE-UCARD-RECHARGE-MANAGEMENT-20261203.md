# ISSUE：U 卡充值管理常设框架（请 GPT 裁决）

- 原 Task ID：`LTZZZ-UCARD-RECHARGE-MANAGEMENT-20261203`
- 关联裁决：`GPT-DECISION-SOLCARD-DEPOSIT-30USDC-20261203-01`（Q1=D，本次不付款）
- 关联任务：`SOLCARD-DEPOSIT-30USDC-20261202`
- Owner 本轮意图：U 卡充值由 GPT 席负责决定与执行；各席位余额不足由 Owner 充值。

## 请裁决

Q1. 是否建立 U 卡充值常设授权框架？请给：通道（SolCard Base USDC / BiyaPay USDT）、币种与网络、单笔上限、每日上限、项目累计上限、账户余额安全底线。
Q2. 是否明确覆盖旧口径：
   - `docs/2026-11-17-GPT-RULING-20261117-03-登记.md` 的“自动充值禁止”；
   - `finance/xai-billing-control.md` 的“AI 不得自行充值”。
   若保留，请写明哪些通道/金额仍禁止。
Q3. 执行主体：GPT 席通过哪种已认证执行器付款？当前环境无私钥、无 checkout 自动化；可选：
   A) Owner 在 SolCard/BiyaPay 页面代签或代付；
   B) 授权某席位持有受限支付凭据（不入仓库）；
   C) 先只做只读核验，付款仍由 Owner 手动完成。
Q4. 放行方式：A–F 补齐后，是“自动放行到付款”还是“每次新发票逐单裁决”？
Q5. 对账与失败：付款不确定时如何查询原交易、多久判定失败、需要哪些证据字段（tx hash、confirmations、BiyaPay 回执、余额回读、invoice_id）？
Q6. U 卡地址第五窗口 30 单位出向流水是否要求先查清再充值？
Q7. 费用差异 0.5 USD 的处理：以应用内最终报价为准，还是要求 SolCard 书面解释后才可付款？
Q8. 五签 Safe 排除是否继续适用于 U 卡（U 卡不是 Safe，但需写明不得临时切换资金来源）。

## 当前状态

- 本次 30 USDC：未付款、未开卡、未开会员；旧发票地址禁止复用。
- 零资金不变量：`amount_usd=0`、`paid=false`、`financial_execution=false`。
- A–F 证据补齐前不重开发票、不付款。
