# 派单卡 · UCARD-A-F-EVIDENCE-20261203

- 原 Task ID：`LTZZZ-UCARD-RECHARGE-MANAGEMENT-20261203`
- 关联裁决：`GPT-DECISION-UCARD-GOVERNANCE-20261203-01`
- 旧裁决：`GPT-DECISION-SOLCARD-DEPOSIT-30USDC-20261203-01`（旧发票作废）
- 状态：dispatched_pending_delivery；不得写“已付款/已开卡”

## 任务

补齐 GPT 要求的 7 项证据，交付到 `knowledge/results/ucard/2026-12-03-evidence.json`（或等价路径），每项给：来源、取得时间、原文/截图路径、结论、未决项。

1. issuer 法定名称、监管/牌照、Visa/Mastercard 项目关系、持卡人协议版本。
2. 账户持有人资格、地区/KYC 合规；不得虚构身份、地址或地区。
3. 费用差异：解释 1 USDC 与官方 5% top-up fee 的差额；给应用内完整费用明细与退款/提现/关户规则。
4. 实际卡产品、用途、目标商户受理规则；供应商营销宣称不等于支付成功。
5. 第五窗口 30 单位出向流水：交易性质、去向、是否计入卡余额；在 U 卡 App/Etherscan 核对。
6. 付款来源钱包 Base USDC 余额与 ETH gas：只读回读，不签名、不转账。
7. 支付执行器：是否已部署、权限是否受限、是否可审计；做不到就写 blocked，不得伪报。

## 禁止

- 不付款、不签名、不开卡、不碰私钥/助记词/CVV/OTP。
- 不复用旧发票地址；不把营销页面当支付成功证据。
- 不把“已提交/已查到”写成“已付款/已到账”。

## 交付

- 一份证据 JSON + 一份 10 行内白话回执；邮件回 `ltzyz2181@gmail.com`，抄送 `qwe2181@126.com`。
