# 火山 Agent Plan 与豆包 API 接入现状核查（2026-11-13）

任务输入：要 Agent Plan，火山控制台开通后把专属 Key 交 owner，由 owner `wrangler secret put` 注入；另要求注册「豆包大模型 API 服务平台」并部署该 API 接入。

结论先说：**不需要注册，也不需要接电话验证；账号与 API Key 都已存在并在用；接入侧的 Worker 已部署且密钥已注入。真正待决定的只有一件事——要不要花钱订 Agent Plan 套餐。**

## 一、控制台实读（只读，账号已登录，无登录墙）

火山方舟控制台 API Key 管理页（`console.volcengine.com/ark/region:cn-beijing/apiKey`）返回：

| 项 | 实读值 |
|---|---|
| Key 名称 | `ltzzz` |
| 资源 ID | `apikey-20260915153658-5nwtc` |
| 所属项目 | default |
| 状态 | 生效中 |
| 权限 | 全部 |
| 最后使用时间 | 2026-11-13 18:00 |
| 创建时间 | 2026-09-15 00:36 |
| 创建人 | 2131926778（即当前登录账号） |

即：Key 在两小时前还被调用过，是活的，不是失效凭据。登录态可直接读到控制台页面，说明账号在本机浏览器已登录，**不存在"要重新注册/短信验证码"的前置**。

## 二、Agent Plan 是什么、要什么

产品页（`ai.volcengine.com#agent-plan`）只读文本显示 Agent Plan 是**订阅套餐**，不是 Key 的前置条件：

- 定位：Coding 与全模态模型 + Harness 能力，用量透明化。
- 档位与刊例价：Small ¥40/月（每月 20,000 Agent 燃料值）、Medium ¥200/月（5× Small 用量，含 Kimi K3）、Large、Max（12.5×，含 Seedance 2.0 与 Kimi K3）。
- 促销：连续包月 2.5 折、连续包季 4.9 折、连续包年 8.7 折；Small/Medium 限时优惠。
- 页面上的折后价格是滚动数字动画，OCR 读到的是占位数字，**未取到精确折后价**；需要在订阅弹窗里确认。

关键判断：**套餐卖的是额度和模型集合，不是凭证。** 已经有生效 Key 的账号，不订套餐照样能调 API（按量计费）。所以"开通 Agent Plan 才能拿到 Key"这个前提在本账号上不成立。

另一条实读：方舟控制台里 `agentPlan` 与 `subscribe` 两个路径都回落到 `overview` 首页，说明订阅入口不在方舟控制台旧路径下，而在 `ai.volcengine.com` 站内点「立即订阅」进入。这一步会触发下单与支付。

## 三、Cloudflare 侧：接入其实已经部署完

| 项 | 实读/实查结果 |
|---|---|
| 本地 wrangler 登录态 | 已登录，OAuth Token，账号 `ltzyz2181@gmail.com`，Account ID `44acab6e47bc1efd0e86b2f5b6bc1972` |
| 根 `wrangler.toml` | `name = ltzzz-doubao-proxy`，`main = doubao-proxy-worker.js` |
| 该 Worker 已注入的密钥名 | `ARK_API_KEY`、`DOUBAO_API_KEY`、`DOUBAO_BASE_URL`、`DOUBAO_MODEL`、`LTZZZ_AGENT_TOKEN` |
| 最近部署记录 | 2026-11-10 09:47（Secret Change，多次），版本 `bbadc6fd-...` 等 |
| 第二个 Worker | `cloud-agent-worker`，`name = ltzzz-cloud-agent`，代码里写死 `https://ark.cn-beijing.volces.com/api/v3/chat/completions`，读 `ARK_API_KEY` + `DOUBAO_MODEL`，默认模型 `doubao-seed-2-1-pro-260628` |
| 路由守卫 | `lib/doubao-route.js` 强制 hostname 必须是 `ark.cn-beijing.volces.com`，否则抛 `official_doubao_route_required` |

结论：所谓"部署这个 API 接入"在 2026-11-10 就已经完成，Key 也在里面。现在再跑一次 `wrangler secret put` 只是把同一件事重做一遍。

## 四、因此这一步该怎么算

三种走法，代价不同：

1. **不订套餐，维持现状**：零成本。现有 `ltzzz` Key 继续按量计费，接入侧不动。适合"先跑通、量小"。
2. **订 Agent Plan Small**：限时折扣后月费低（页面刊例 ¥40，2.5 折），换每月 20,000 燃料值与固定模型集合。需要登录态账号下单并支付，属于资金动作，只能由 owner 在浏览器里点。
3. **订 Medium 及以上**：5×/12.5× 用量、含 Kimi K3 与 Seedance 2.0。适合真的把 Agent 当日常生产工具用。

无论选 2 还是 3，**新套餐是否签发一支独立的 Key、能否直接顶替现有 `ARK_API_KEY`，目前没有回读到官方说明**，不能想当然。若订阅后拿到的是同一账号下的新 Key，注入方式就是一条命令；若仍是同一支 Key（只是额度变了），则连注入都不用做。

## 五、Key 的处理纪律

- Key 在控制台是掩码显示，明文只能由本人在页面上点眼睛图标复制。**不把明文 Key 写进聊天、文档、git 或日志**，这是仓库 AGENTS.md 与既有席位纪律的硬要求。
- 若确实要换 Key，正确做法是 owner 自己执行（本机 wrangler 已登录，命令可直接跑）：

```
cd C:\Users\李天柱\Desktop\ltzzz-repo
npx wrangler secret put ARK_API_KEY --name ltzzz-doubao-proxy
```

粘进去按回车即生效，无需重新 deploy（secret 变更自动触发新版本，2026-11-10 的记录就是这种 Secret Change）。

## 六、边界与未核验

已做：控制台 API Key 页只读、产品页 Agent Plan 只读、wrangler 登录态与密钥名实查、部署记录实查、仓库接入代码核对。
未做：未下单、未支付、未复制或读出任何 Key 明文、未改动任何 secret、未重新 deploy。
未核验：Agent Plan 折后精确价格（页面为滚动动画）；订阅后 Key 是独立签发还是复用；当前账号实名与支付方式状态；`DOUBAO_MODEL` 密钥的实际取值（不可读）。
