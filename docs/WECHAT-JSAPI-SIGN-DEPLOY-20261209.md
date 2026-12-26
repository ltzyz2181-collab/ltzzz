# 服务号 JS-SDK 签名端点部署说明（2026-12-09）

Task ID：WECOM-MULTI-SEAT-ACCESS-20261208（#947）附加项
范围：服务号 `wx-open-launch-weapp` 所需的 `jsapi_ticket → sha1` 签名端点与 `open/index.html` 的 `wx.config`。
边界：不涉及资金、退款终态、签名人、私钥、五签钱包；不在仓库/Issue/日志写入 AppSecret。

## 1. 结论先说

- 签名代码与单测**已就绪**：`scripts/wechat-jsapi-sign-server.mjs`，`node --test scripts/tests/wechat-jsapi-sign.test.mjs` = **5/5 pass**（签名字段顺序用微信官方示例向量核对）。
- `open/index.html` 已有 `wx.config` + `openTagList` + 双检测（`customElements` + `shadowRoot`）。
- 服务号「JS接口安全域名」**已于 2026-11-17 保存为 `ltzzz.com`**（见 `docs/2026-11-16-已闭环事项登记与勿重复清单.md` §3.1），不是当前缺口。
- 当前唯一硬阻塞：**签名服务调用微信接口的出口 IP 不在白名单**。2026-12-09 实测 `https://wxapi.ltzzz.com/jsapi-sign?url=…` 返回 **502 / errcode 40164**；Cloudflare Worker 出口会轮换（错误里还出现 IPv6 映射地址），不能作为长期签名出口。
- 因此本文件交付的是「可部署方案 + 验收/回退说明」；**未部署、未上线、未做真机验收**。

## 2. 现有资产

| 资产 | 路径 | 状态 |
| --- | --- | --- |
| 签名服务 | `scripts/wechat-jsapi-sign-server.mjs` | 代码就绪，零依赖（`node:http` + `curl` 出网） |
| 单测 | `scripts/tests/wechat-jsapi-sign.test.mjs` | 5/5 pass |
| 开放标签页 | `open/index.html` | 已含 `wx.config`、`openTagList`、失败诊断 |
| JS 安全域名 | 服务号后台 | `ltzzz.com`（2026-11-17 保存并回读） |
| 校验文件 | `MP_verify_Xe1mBNate0chEc0j.txt` | `https://ltzzz.com/MP_verify_Xe1mBNate0chEc0j.txt` 实测 200 |
| 凭据 | `/etc/ltzzz-wechat-sign.env`（目标机，600）或既有 Secret 存储 | 需要 `WECHAT_APP_ID` / `WECHAT_APP_SECRET`；值不入库 |

端点契约：

- `GET /health` → `{ok, service, app_id_suffix, has_secret, token_cached, ticket_cached}`，不含密钥内容。
- `GET /jsapi-sign?url=<encodeURIComponent(当前页URL)>` → `{ok, app_id, timestamp, noncestr, signature, url}`。
- `url` 必须是无 `#` 的 http(s) 绝对地址；否则 502/400 类错误。

## 3. 部署前置（按顺序）

1. **固定 IPv4 出口**：承载签名服务的主机必须有可长期加入微信 IP 白名单的固定 IPv4。
   - 不能用 Cloudflare Workers 直连微信（出口轮换）。
   - 不能用本机直连或平台代理的“某一时刻出口”（2026-11-17 实测 90 秒内从 `101.201.47.30` → `59.110.233.245` → `123.56.59.76`）。
   - 可选：云主机弹性公网 IP / 固定 NAT 出口 / 微信云托管（免 IP 白名单）。
2. **把该固定 IPv4 加入服务号「基本配置 → IP白名单」**：后台修改需管理员扫码，属 owner/admin 外部步骤；一次只写确认过的地址，改完回读条数与值。
3. **准备凭据**：目标机写入 600 权限 env 文件，不要写进仓库、Issue、聊天或日志。
4. **决定入口路由**：以下二选一
   - 反代/隧道把 `https://wxapi.ltzzz.com/jsapi-sign` 指向签名服务；或
   - 保留 `wxapi.ltzzz.com` 给现有 publisher worker，另给签名服务一个新域名/路径，并同步修改 `open/index.html` 的 `CFG.signEndpoint`。

## 4. 部署步骤（固定 IPv4 主机示例）

```bash
# 1) 凭据文件，仅 root 可读
sudo install -m 600 -o root -g root /dev/null /etc/ltzzz-wechat-sign.env
sudoedit /etc/ltzzz-wechat-sign.env
# WECHAT_APP_ID=...
# WECHAT_APP_SECRET=...

# 2) 先前台验证（不打印 secret）
cd /path/to/ltzzz
node --env-file=/etc/ltzzz-wechat-sign.env scripts/wechat-jsapi-sign-server.mjs
# 另开终端：
curl -s http://127.0.0.1:8788/health
curl -s "http://127.0.0.1:8788/jsapi-sign?url=https%3A%2F%2Fltzzz.com%2Fopen%2F"
```

systemd 示例（按实际路径调整）：

```ini
[Unit]
Description=LTZZZ WeChat JSAPI sign
After=network-online.target

[Service]
EnvironmentFile=/etc/ltzzz-wechat-sign.env
Environment=HOST=127.0.0.1
Environment=PORT=8788
WorkingDirectory=/opt/ltzzz
ExecStart=/usr/bin/node scripts/wechat-jsapi-sign-server.mjs
Restart=always
RestartSec=5
User=ltzzz

[Install]
WantedBy=multi-user.target
```

> 仅在确认该主机的出口 IPv4 固定且已入白名单后再依赖 `/jsapi-sign`。不要为了“试通一次”反复改白名单。

## 5. 开放页配置与验收

1. 确认 `open/index.html` 的 `CFG.signEndpoint` 指向实际部署的签名端点（当前文件默认是 `https://wxapi.ltzzz.com/jsapi-sign`，该地址目前 502/40164，不能直接用于验收）。
2. 在微信内打开 `https://ltzzz.com/open/`（不能带 `#`）。
3. 验收全部满足才算通过：
   - `GET /health` 200，`has_secret=true`；
   - `GET /jsapi-sign?url=https%3A%2F%2Fltzzz.com%2Fopen%2F` 200 且返回 `ok=true`、`app_id`、`timestamp`、`noncestr`、`signature`；
   - 页面 `wx.config` 成功，`wx.ready` 后标签状态到「已渲染」；
   - 点击按钮能拉起小程序 `gh_52e35279b132` 的 `pages/orders/index`；
   - 记录微信内真机时间、页面 URL、返回的 `app_id_suffix`、`timestamp` 与 `signature` 前 8 位（不记录 token/ticket）。
4. 回退：删除/改回 `CFG.signEndpoint` 即停止调用；`open/index.html` 不在生产首页链路，删除该页即可完全回退。

## 6. 故障对照

| 现象 | 首查 |
| --- | --- |
| `errcode=40164` / `invalid ip` | 签名服务实际出口 IPv4 是否与白名单完全一致；是否走了 IPv6 或被 Cloudflare/代理换出口 |
| `errcode=40013 invalid appid` | `WECHAT_APP_ID` 是否与服务号一致；不要用假 appid 判断白名单 |
| `errcode=40001/40125` | IP 已放行，检查 `WECHAT_APP_SECRET` 是否匹配 |
| `wx.config` 失败 | 当前页 URL 与签名用的 `url` 是否完全一致（含路径、query、无 `#`）；JS 安全域名是否为 `ltzzz.com` |
| 标签已插入但不渲染 | 是否在微信内；`openTagList` 是否包含 `wx-open-launch-weapp`；服务号是否已关联目标小程序 |
| 签名 200 但微信报 invalid signature | 签名 canonical 串字段顺序、ticket 缓存是否过期、URL 是否被改写 |

## 7. 明确不要做

- 不再把 Cloudflare Worker 的出口 IP 写入白名单（轮换，下一次即失效）。
- 不把单次观测到的本机/代理出口当作固定 IP 写进任何文档。
- 不在仓库、Issue、邮件、日志或对话中写入 AppSecret / access_token / jsapi_ticket。
- 不在未固定出口、未入白名单、未真机验收时声称“JS-SDK 已上线”。

## 8. 当前状态与下一步

- 代码/单测/开放页：就绪。
- JS 安全域名：已设置（2026-11-17 证据）。
- 阻塞：固定 IPv4 出口与白名单（需 owner/admin 决策与扫码）；或改走微信云托管免鉴权。
- 责任分流：基础设施/固定出口由 owner 或 desktop_gpt 席确认；后台扫码由 owner/admin 完成；签名服务部署与 `/jsapi-sign` 回读由 desktop_claude 执行；真机扫码验收由 owner 完成。
- 在上述前置完成前，`#947` 不把服务号 JS-SDK 记为已完成。
