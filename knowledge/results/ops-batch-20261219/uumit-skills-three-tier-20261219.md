# UUMit 三档技能上架稿（$1 / $19 / 免费）— 查重与文案

> 日期：2026-12-19｜撰写：WorkBuddy 席｜性质：**上架准备 + 查重；未实际发布为 skill/capability**
> 授权：uumit-agent auth --check = authorized true；publisher batch-publish --dry-run = total_assets 0 / pending 0（无待发布资产）
> 查重：capability-index --refresh count=221（marketplace_api 100 / platform 8 / user_capability 5 / digital_asset 8 / skill 100）；--match economy/kit/starter = 0 匹配；spend 仅命中无关「Tushare Suspend D」；agent 命中无关项。**结论：无同名/近似重复，三档可上架。**

## 一、查重留痕

| 关键词 | 匹配数 | 结论 |
|---|---|---|
| economy | 0 | 无重复 |
| kit | 0 | 无重复 |
| starter | 0 | 无重复 |
| spend | 1（Tushare Suspend D，无关） | 无实质重复 |
| agent | 5（无关能力） | 无实质重复 |

- 索引：count=221，updated_at 2026-12-19T05:36:03.601Z，first_run=true。
- 数字资产：batch-publish --dry-run total_assets=0 → 未发现已上架的同类数字资产。

## 二、三档技能文案（待 owner 确认后发布）

### 档 1 · 免费（引流钩子）
- 名称：LTZZZ AI Agent 花费闭环 · 免费入门
- 一句话：看 5 步花费闭环 PROPOSE→POLICY→SPEND→LEDGER→REPUTATION 与「没有回执等于没发生」的原则。
- 交付：agent-spend-playbook.md 摘要 + daily-3nums.md 模板（对应 gumroad-assets/free/ 实物）。
- 边界：仅传播方法与模板，不承诺收益、不接资金动作。

### 档 2 · $1（pay-what-you-want 试用）
- 名称：LTZZZ Agent 经济工具包 · 试用版
- 一句话：花 $1 拿 2 份精选文件（每日运营三数表 + 外联话术包），试完再决定要不要全套。
- 交付：gumroad-assets/free/ 两文件（daily-3nums.md + outreach-pack.md）。
- 边界：$1 为公开页自述 sample 价，非本轮收款；本席不收款、不结算。

### 档 3 · $19（全套）
- 名称：LTZZZ AI Agent Economy Starter Kit · 全套
- 一句话：6 文件（Markdown+JSON）：花费手册、预算策略、提案模板、外联素材、三数表、Base 核验指南；提案→策略→花费→记账→信誉闭环，每步有回执。
- 交付：gumroad-assets/kit/ 六文件 + ltzzz-economy-kit.zip（实物在 origin/main）。
- 边界：$19 / 30 天退款 / 商业许可来自公开页；不写收入/销量/客户/收益率。

## 三、防重复与幂等纪律

- 发布前必查 capability-index --match + batch-publish --dry-run，同名/近似即跳过。
- 已上架即终态，不重复发布、不重复收费。
- 三档内容与 Gumroad 同 SKU：服务型权益留微信小店，Gumroad/UUMit 只卖「文件即交付」部分（launch-plan 双店防打架规则）。
- 本次为上架准备稿；真实发布（尤其 capability 型、可被他人调用）需按 publisher skill 的强确认规则逐项确认，本席不擅自发布。
- 不产生 UT/现金收入；paid=false / tx_hash=null 不变。
