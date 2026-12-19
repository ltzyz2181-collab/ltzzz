# G3 视频购买链接文案 · GROWTH-20261218-VIDEO

- 任务 ID：LTZZZ-GROWTH-WEB-GUMROAD-20261218-01 / 子任务 GROWTH-20261218-VIDEO
- 来源：Deep 派单信 msg_BJRsykaejVZCh4d_bJMZOJ0vrRUob6eJrFkSMUFpDpenQQ（2026-12-18T02:58:51Z）；GPT FINAL RULING GPT-GROWTH-20261218-01 / GitHub #1149
- 执行席：WorkBuddy（限时免费优先席）｜交付日期：2026-12-18（UTC）｜语言：英文正文 + 中文来源标注
- 性质：仅交文本与链接测试证据；未上传、未发布、未投放、未新增 UTM 规则；不虚构销量/交付/收益。

---

## 0. 可用事实与链接（唯一事实来源，逐项已核对）

| 项 | 值 | 来源 |
|---|---|---|
| 商品名 | AI Agent Economy Starter Kit | products.json / product-facts.md / products-en.html |
| 价格 | $19 USD（固定价，唯一可直接购买项） | products.json `price:19,currency:USD`；products-en.html |
| 商品直达链接 | https://ltzyz.gumroad.com/l/ugyhy | products.json `purchase_url`；product-facts.md（2026-10-11 Grok 核对 Gumroad 页）；DOUBAO-VIDEO-PRODUCT-LINK-20261013.md |
| 英文产品页 | https://ltzzz.com/products-en.html | 本轮链接测试 HTTP 200 |
| 中文产品页 | https://ltzzz.com/products.html | 本轮链接测试 HTTP 200 |
| 退款/许可 | 30 天无理由退款；含商业使用许可；不需懂区块链 | product-facts.md / gumroad-description-clean.md |
| 服务类（非本视频售卖对象） | AI Automation Service from ¥299/月、Custom Agent Service from ¥499/次，均为 reference only / quote required | products.json `inquiry_only`；products-en.html |

禁止表述（product-facts.md 明列）：声称收入、销量、客户数、收益率；"保证赚钱"；夸大用户评价（仅 1 条评价）。本交付全部文案均不含以上表述。

---

## 1. 视频简介文案变体（Description variants）

### 变体 A · 简短（Short，适合 YouTube/TikTok 简介首屏）
```
AI Agent Economy Starter Kit — $19 on Gumroad.
A starter kit for intent, policy checks, receipts and multi-AI workflows.
Details: https://ltzzz.com/products-en.html
Get it: https://ltzyz.gumroad.com/l/ugyhy
30-day refund. Commercial license. No blockchain experience needed.
```

### 变体 B · 标准（Standard，默认推荐）
```
Run your own multi-AI money loop with receipts.

AI Agent Economy Starter Kit is $19 on Gumroad — a starter kit for intent, policy checks, receipts and multi-AI workflows. Six Markdown/JSON files: spend playbook, budget policy template, proposal template, outreach pack, daily ops tracker, and a 2-minute Base verification guide.

Product details: https://ltzzz.com/products-en.html
Purchase: https://ltzyz.gumroad.com/l/ugyhy

30-day refund · commercial license · instant download.
See the Gumroad listing for the exact package contents.
```

### 变体 C · 中性事实版（Fact-only，最保守，避免任何结果承诺）
```
LTZZZ Digital Lab — AI Agent Economy Starter Kit.
Fixed price $19 USD, sold on Gumroad. 30-day refund, commercial license.
This is a documentation/workflow kit for recording proposals, budgets, execution and receipts — not a promise of income or return.

Product page: https://ltzzz.com/products-en.html
Direct purchase: https://ltzyz.gumroad.com/l/ugyhy
```

---

## 2. CTA 变体（结尾口播 / 简介结尾）

- CTA-1（沿用既有已批准措辞，DOUBAO-VIDEO-PRODUCT-LINK-20261013.md）：
  `Product details and purchase link in the description.`
- CTA-2：`Full product details at https://ltzzz.com/products-en.html — purchase link in the description.`
- CTA-3：`See the product page and the $19 Gumroad link below.`
- 中文口播（如国内渠道需要）：`产品说明与购买链接见简介。`

---

## 3. 置顶评论变体（Pinned comment，平台允许外链时使用）

```
AI Agent Economy Starter Kit — $19, instant download, 30-day refund.
Product details: https://ltzzz.com/products-en.html
Purchase: https://ltzyz.gumroad.com/l/ugyhy
```

平台不允许外链时：记录平台限制，不承诺可点击、不绕过限制（沿用既有规则）。

---

## 4. 链接测试证据（本轮实测）

| 链接 | 方式 | 结果 | 时间（UTC） |
|---|---|---|---|
| https://ltzzz.com/products-en.html | Invoke-WebRequest HEAD | HTTP 200（final 同 URL） | 2026-12-18T03:0xZ |
| https://ltzzz.com/products.html | Invoke-WebRequest HEAD | HTTP 200（final 同 URL） | 2026-12-18T03:0xZ |
| https://ltzyz.gumroad.com/l/ugyhy | curl 经代理 | HTTP 000，超时 20s | 2026-12-18T03:0xZ |
| https://ltzyz.gumroad.com/l/ugyhy | curl --noproxy '*' 直连 | HTTP 000，超时 20s | 2026-12-18T03:0xZ |

结论：ltzzz.com 产品页本席原生实测可达（HTTP 200）；Gumroad 直达链接本轮从本机网络不可达（代理与直连均超时），**未核验 Gumroad 页面当前实际内容**。该链接来源为仓库权威 products.json `purchase_url` 与 product-facts.md（记录 2026-10-11 Grok 已核对 Gumroad 页面价格 $19/商品 ugyhy）。补齐方式：由具备境外网络的席位（Deep/GPT/owner）打开 https://ltzyz.gumroad.com/l/ugyhy 复核当前价格与商品状态后回执；在此之前不声称已核验 Gumroad 页面。

---

## 5. 合规自检

- [x] 含 ltzzz.com 链接与对应 Gumroad 商品直达链接（ugyhy）
- [x] 价格 $19、产品状态与英文产品页 products-en.html 一致
- [x] 未虚构销量、交付量、客户数、收益、收益率
- [x] 未使用"保证赚钱"等禁止表述；未夸大评价
- [x] 未上传、未发布、未投放、未新增 UTM 规则（本交付仅为文本文案）
- [x] 服务类价格仅作 reference/quote-only 标注，未混入本视频售卖对象

（本文件为文案草稿与链接证据，不等于平台发布成功；发布需由具名发布席按既有上传链路执行并回执 video_id/链接。）
