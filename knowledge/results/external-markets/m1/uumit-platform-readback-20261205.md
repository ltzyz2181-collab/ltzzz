# UUMit 平台回读 — 2026-12-05（豆包执行端）

- 回读时间：2026-12-05T15:00Z 左右
- 回读方式：主机 `curl` 只读公开 API；未登录、未下单、未改价
- 技能：`LTZZZ 来源核对清单（Source Check）`，ID `20167d5a-5d3b-45e7-8521-e8cf7e58cd09`

## 当前字段

| 字段 | 当前值 | 与 2026-11-02 记录对比 |
|---|---|---|
| `status` | `active` | 不变 |
| `is_public` | `true` | 不变 |
| `audit_status` | `approved` | 不变 |
| `ut_price` | **990.00 UT** | 2026-11-02 为 99.00 UT，已变化 |
| `currency` | `UT` | 不变；UT 不是人民币 |
| `pricing_model` | `fixed` | 不变 |
| `orderable` | `true` | 当前可下单 |
| `order_count` | `0` | 仍无成交 |
| `auto_accept` | `true` | 不变 |
| `auto_accept_min_ut` | `0.00` | 2026-11-02 记录为 10 UT；当前为 0 |
| `max_concurrent_orders` | `3` | 不变 |
| `created_at` | `2026-11-02T01:26:52Z` | 不变 |
| `rating` / `rating_count` | 无 / 0 | 无评分 |
| `delivery_hours` | 24 | — |
| `risk_level` | `low` | — |

## 判断

1. **平台侧当前是收费档，且价格已从 99 UT 变为 990 UT。** 不能对外称“免费”；UT 不是人民币，不能按人民币解释。
2. **当前 0 单、无评分。** 不能写“已接单”或“已验证交付”。
3. **自动接单仍开着，最低价从 10 UT 变成 0 UT。** 这是平台现值，不是本轮改动；若 owner 没有明确授权，不应据此接单。
4. **公开列表接口可用，技能详情接口可用；`api.uumit.ai` 根路径返回 404 属正常，不是服务故障。**

## 未做

- 未登录后台查变更记录（99→990 UT 的原因需要 owner 或后台权限）。
- 未提交桌面 `UUMIT-STATUS-20261101.md` / `UUMIT-AUDIT-MATERIAL-20261102.md`：当前 VM 没有这两个文件，需桌面席提供。
- 未下单、未接单、未改价、未触碰钱包。
