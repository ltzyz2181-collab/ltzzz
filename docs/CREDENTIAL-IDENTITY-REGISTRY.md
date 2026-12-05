# LTZZZ 凭据身份登记表（Credential Identity Registry）

- Task ID：`LTZZZ-CREDENTIAL-IDENTITY-REGISTRY-20261122`
- 最后更新：2026-12-04（UTC）
- 维护席：desktop-claude（证据登记）；裁决席：GPT

> 本表只登记**名称、类型、位置、消费方**。任何秘密值都不得写入本文件、评论、日志或邮件。新增或改名 Secret 时必须同步本表。

## 1. GitHub Actions Secrets 登记

位置统一为 GitHub 仓库 `ltzyz2181-collab/ltzzz` 的 Actions Secrets；「消费方」由 workflow 中的 `${{ secrets.NAME }}` 引用静态推导，「账户持有人未独立验证」。

| 名称 | 类型 | 分类 | 消费方（代表 workflow） | 保留家族边界 |
|---|---|---|---|---|
| `ANTHROPIC_API_KEY` | 密钥/凭据 | 模型与推理 API | claude-on-demand-review.yml, desktop-claude-daily-cloud.yml, probe-native-paid-seats.yml | — |
| `APISROUTER_API_KEY` | 密钥/凭据 | 模型与推理 API | daily-autoloop.yml | — |
| `ARK_API_KEY` | 密钥/凭据 | 模型与推理 API | agi-econ-subnet.yml, autonomous-control.yml, autonomous-funded-orders.yml 等 22 个 | — |
| `DASHSCOPE_API_KEY` | 密钥/凭据 | 模型与推理 API | daily-agent-tasks.yml, dispatch-channel-probe.yml, ltzzz-skill.yml 等 8 个 | — |
| `DEEPSEEK_API_KEY` | 密钥/凭据 | 模型与推理 API | agi-econ-subnet.yml, autonomous-control.yml, autonomous-funded-orders.yml 等 25 个 | — |
| `DOUBAO_API_KEY` | 密钥/凭据 | 模型与推理 API | agi-econ-subnet.yml, autonomous-control.yml, autonomous-funded-orders.yml 等 24 个 | — |
| `KIMI_API_KEY` | 密钥/凭据 | 模型与推理 API | control-handover-verification.yml, provider-readiness.yml | — |
| `MANUS_ACCESS_TOKEN` | 令牌 | 模型与推理 API | instagram-daily-package.yml | — |
| `MANUS_API_KEY` | 密钥/凭据 | 模型与推理 API | instagram-daily-package.yml | — |
| `MOONSHOT_API_KEY` | 密钥/凭据 | 模型与推理 API | control-handover-verification.yml | — |
| `MOONSHOT_API_KEY_` | 密钥/凭据 | 模型与推理 API | verify-kimi-okx.yml | — |
| `MOONSHOT_API_KEY_CN` | 密钥/凭据 | 模型与推理 API | agi-econ-subnet.yml, deploy-agent-provenance.yml, deploy-kimi-queue.yml 等 9 个 | — |
| `MOONSHOT_API_KEY_INTL` | 密钥/凭据 | 模型与推理 API | verify-kimi-okx.yml | — |
| `OPENAI_API_KEY` | 密钥/凭据 | 模型与推理 API | probe-native-paid-seats.yml | — |
| `QWEN_API_KEY` | 密钥/凭据 | 模型与推理 API | daily-agent-tasks.yml, dispatch-channel-probe.yml, ltzzz-skill.yml 等 8 个 | — |
| `XAI_API_KEY` | 密钥/凭据 | 模型与推理 API | agi-econ-subnet.yml, autonomous-control.yml, autonomous-funded-orders.yml 等 12 个 | — |
| `DOUBAO_BASE_URL` | 配置/标识（非秘密值） | 模型配置（非秘密） | agi-econ-subnet.yml, autonomous-control.yml, autonomous-funded-orders.yml 等 19 个 | — |
| `DOUBAO_MODEL` | 配置/标识（非秘密值） | 模型配置（非秘密） | daily-economy.yml, deploy-doubao-worker.yml, deploy-memory-os.yml 等 4 个 | — |
| `GMAIL_IMAP_APP_PASSWORD` | 密钥/凭据 | 邮件通道 | daily-autoloop.yml, deep-superagent-daily.yml, deep-superagent-queue.yml 等 5 个 | — |
| `GMAIL_IMAP_USER` | 凭据 | 邮件通道 | daily-autoloop.yml, deep-superagent-daily.yml, deep-superagent-queue.yml 等 5 个 | — |
| `MAIL_ADDRESS` | 凭据 | 邮件通道 | daily-autoloop.yml | — |
| `MAIL_PASSWORD` | 密钥/凭据 | 邮件通道 | daily-autoloop.yml | — |
| `MAIL_SMTP_PASSWORD` | 密钥/凭据 | 邮件通道 | seat-mail.yml | — |
| `MAIL_SMTP_USER` | 凭据 | 邮件通道 | seat-mail.yml | — |
| `NET126_AUTH_CODE` | 密钥/凭据 | 邮件通道 | daily-ops-report.yml, deep-superagent-daily.yml | — |
| `NET126_SMTP_HOST` | 配置/标识（非秘密值） | 邮件通道 | daily-ops-report.yml, deep-superagent-daily.yml | — |
| `NET126_SMTP_PORT` | 配置/标识（非秘密值） | 邮件通道 | daily-ops-report.yml, deep-superagent-daily.yml | — |
| `NET126_USER` | 凭据 | 邮件通道 | daily-ops-report.yml, deep-superagent-daily.yml | — |
| `QQ_IMAP_PASSWORD` | 密钥/凭据 | 邮件通道 | deep-mail-read.yml, deep-mail-watchdog.yml, deep-superagent-daily.yml 等 6 个 | — |
| `QQ_IMAP_USER` | 凭据 | 邮件通道 | deep-mail-read.yml, deep-mail-watchdog.yml, deep-superagent-daily.yml 等 6 个 | — |
| `AUTO_MERGE_TOKEN` | 令牌 | GitHub / 平台令牌 | auto-merge-gate.yml | — |
| `GITHUB_TOKEN` | 令牌 | GitHub / 平台令牌 | agent-debate-cycle.yml, auto-merge-gate.yml, daily-autoloop.yml 等 7 个 | — |
| `GUARDIAN_WEBHOOK` | 凭据 | GitHub / 平台令牌 | ltzzz-wallet-ops.yml | — |
| `LAB_PIN` | 凭据 | GitHub / 平台令牌 | deploy-wep3.yml, wep3-atomic-maintenance.yml | — |
| `LINEAR_API_KEY` | 密钥/凭据 | GitHub / 平台令牌 | linear-board-export.yml, linear-board-triage.yml, linear-seat-probe.yml | — |
| `LTZZZ_AGENT_TOKEN` | 令牌 | GitHub / 平台令牌 | agi-econ-subnet.yml, autonomous-control.yml, daily-agent-tasks.yml 等 42 个 | — |
| `META_ISSUES_PAT` | 密钥/凭据 | GitHub / 平台令牌 | meta-issue-bridge.yml | — |
| `META_WORKER_TOKEN` | 令牌 | GitHub / 平台令牌 | control-handover-verification.yml, dispatch-channel-probe.yml, ltzzz-skill.yml 等 4 个 | — |
| `RELAY_PROXY_ACCESS_TOKEN` | 令牌 | GitHub / 平台令牌 | daily-autoloop.yml, deep-superagent.yml, deploy-relay-proxy.yml 等 8 个 | — |
| `RELAY_STATION_KEY` | 密钥/凭据 | GitHub / 平台令牌 | deploy-relay-proxy.yml, relay-issue-run.yml | — |
| `TIMER_TRIGGER_TOKEN` | 令牌 | GitHub / 平台令牌 | deploy-ops-timer.yml | — |
| `WEP3_RUNNER_TOKEN` | 令牌 | GitHub / 平台令牌 | payment-readiness.yml | — |
| `CLOUDFLARE_ACCOUNT_ID` | 配置/标识（非秘密值） | 云与存储 | autonomous-funded-orders.yml, control-handover-verification.yml, daily-article-publish.yml 等 45 个 | — |
| `CLOUDFLARE_API_TOKEN` | 令牌 | 云与存储 | autonomous-funded-orders.yml, control-handover-verification.yml, control-relay.yml 等 61 个 | — |
| `R2_ACCESS_KEY_ID` | 密钥/凭据 | 云与存储 | memory-os-state.yml, sync-memory.yml | — |
| `R2_BUCKET` | 配置/标识（非秘密值） | 云与存储 | memory-os-state.yml, sync-memory.yml | — |
| `R2_SECRET_ACCESS_KEY` | 密钥/凭据 | 云与存储 | memory-os-state.yml, sync-memory.yml | — |
| `VOLC_ACCESS_KEY` | 密钥/凭据 | 云与存储 | deploy-signer-volc.yml, volc-signer-live-readback.yml | — |
| `VOLC_SECRET_KEY` | 密钥/凭据 | 云与存储 | deploy-signer-volc.yml, volc-signer-live-readback.yml | — |
| `X_USER_ACCESS_TOKEN` | 令牌 | 社交/X 通道 | x-promo-outreach.yml, x-test-post.yml | — |
| `CDP_API_KEY_ID` | 密钥/凭据 | 资金/交易所/收款（保留家族相邻） | payment-readiness.yml, verify-kimi-okx.yml | 仅登记，不读取/不使用 |
| `CDP_API_KEY_NAME` | 密钥/凭据 | 资金/交易所/收款（保留家族相邻） | payment-readiness.yml, verify-kimi-okx.yml | 仅登记，不读取/不使用 |
| `CDP_API_KEY_SECRET` | 密钥/凭据 | 资金/交易所/收款（保留家族相邻） | payment-readiness.yml, verify-kimi-okx.yml | 仅登记，不读取/不使用 |
| `CDP_WALLET_SECRET` | 密钥/凭据 | 资金/交易所/收款（保留家族相邻） | payment-readiness.yml, verify-kimi-okx.yml | 仅登记，不读取/不使用 |
| `COINBASE_API_KEY_ID` | 密钥/凭据 | 资金/交易所/收款（保留家族相邻） | payment-readiness.yml, verify-kimi-okx.yml | 仅登记，不读取/不使用 |
| `COINBASE_API_KEY_SECRET` | 密钥/凭据 | 资金/交易所/收款（保留家族相邻） | payment-readiness.yml, verify-kimi-okx.yml | 仅登记，不读取/不使用 |
| `COINBASE_WALLET_SECRET` | 密钥/凭据 | 资金/交易所/收款（保留家族相邻） | payment-readiness.yml, verify-kimi-okx.yml | 仅登记，不读取/不使用 |
| `OKX_API_KEY` | 密钥/凭据 | 资金/交易所/收款（保留家族相邻） | funded-invest-diagnostics.yml, funded-invest-dispatch.yml, okx-readonly-acceptance.yml 等 4 个 | 仅登记，不读取/不使用 |
| `OKX_API_PASSPHRASE` | 密钥/凭据 | 资金/交易所/收款（保留家族相邻） | funded-invest-diagnostics.yml, funded-invest-dispatch.yml, okx-readonly-acceptance.yml 等 4 个 | 仅登记，不读取/不使用 |
| `OKX_API_SECRET` | 密钥/凭据 | 资金/交易所/收款（保留家族相邻） | funded-invest-diagnostics.yml, funded-invest-dispatch.yml, okx-readonly-acceptance.yml 等 4 个 | 仅登记，不读取/不使用 |
| `OKX_PASSPHRASE` | 密钥/凭据 | 资金/交易所/收款（保留家族相邻） | funded-invest-diagnostics.yml, funded-invest-dispatch.yml, okx-readonly-acceptance.yml 等 4 个 | 仅登记，不读取/不使用 |
| `OKX_SECRET_KEY` | 密钥/凭据 | 资金/交易所/收款（保留家族相邻） | funded-invest-diagnostics.yml, funded-invest-dispatch.yml, okx-readonly-acceptance.yml 等 4 个 | 仅登记，不读取/不使用 |
| `X402_LIVE` | 凭据 | 资金/交易所/收款（保留家族相邻） | deploy-wep3.yml | 仅登记，不读取/不使用 |
| `X402_RECEIVE_ADDRESS` | 配置/标识（非秘密值） | 资金/交易所/收款（保留家族相邻） | deploy-wep3.yml | 仅登记，不读取/不使用 |
| `MINIPROGRAM_APPID` | 配置/标识（非秘密值） | 小程序签名私钥（保留家族） | miniprogram-upload.yml | — |
| `MINIPROGRAM_PRIVATE_KEY` | 签名私钥 | 小程序签名私钥（保留家族） | miniprogram-upload.yml | 仅登记，不读取/不使用 |
| `WECHAT_MINIPROGRAM_APPID` | 配置/标识（非秘密值） | 小程序签名私钥（保留家族） | miniprogram-ip-assisted-upload.yml, miniprogram-upload.yml | — |
| `WECHAT_MINIPROGRAM_PRIVATE_KEY` | 签名私钥 | 小程序签名私钥（保留家族） | miniprogram-ip-assisted-upload.yml, miniprogram-upload.yml | 仅登记，不读取/不使用 |
| `WECHAT_UPLOAD_PRIVATE_KEY` | 签名私钥 | 小程序签名私钥（保留家族） | miniprogram-upload.yml | 仅登记，不读取/不使用 |
| `WX_MINIPROGRAM_APPID` | 配置/标识（非秘密值） | 小程序签名私钥（保留家族） | miniprogram-upload.yml | — |
| `WX_MINIPROGRAM_PRIVATE_KEY` | 签名私钥 | 小程序签名私钥（保留家族） | miniprogram-upload.yml | 仅登记，不读取/不使用 |

合计：71 个名称（`secrets.json` 为 workflow 中的临时文件名，不是 Secret，已排除）。

## 2. 脚本侧环境变量（来源未验证，或不在 Actions Secrets 引用中）

| 名称 | 类型 | 读取位置（证据） | 保留家族边界 |
|---|---|---|---|
| `GMAIL_CLIENT_ID` | OAuth 客户端标识 | scripts/collect-gmail-fullbox.mjs | — |
| `GMAIL_CLIENT_SECRET` | OAuth 客户端密钥 | scripts/collect-gmail-fullbox.mjs | — |
| `GMAIL_REFRESH_TOKEN` | OAuth 刷新令牌 | scripts/collect-gmail-fullbox.mjs（缺失时 fail-closed: creds_missing） | — |
| `GMAIL_USER` | 邮箱账号 | gmail 采集脚本 | — |
| `AGENT_PAYMENT_KEY` | x402 支付私钥 | scripts/pay-http-intent.mjs | 仅登记，不读取/不使用 |
| `LTZZZ_WALLET_PRIVATE_KEY` | 自托管 EOA 私钥 | scripts/generate-wallet-key.mjs / init-ltzzz-wallet.mjs | 仅登记，不读取/不使用 |
| `WECHAT_APP_SECRET` | 微信应用密钥 | WECHAT 相关脚本 | — |
| `VPAY_PUSH_TOKEN` | VPay 推送令牌 | 支付相关脚本 | — |
| `LTZZZ_RELAY_PROXY_TOKEN` | 中继代理令牌 | relay 相关脚本 | — |
| `PULSE_DEPLOY_PASS` | Pulse 部署口令 | pulse 相关脚本 | — |
| `RECOVERY_REPAIR_MODEL_KEY` | 恢复流程模型密钥 | 恢复相关脚本 | — |

## 3. 泄漏扫描证据（2026-12-04）

- 工具：仓库自带 `patchgate-secret-scan.mjs` 导出的 `credentialPattern`（与 BASE diff 扫描同一组凭据模式）。
- 范围：仓库文本文件 13,092 个（跳过 `.git`、`node_modules`、`.wrangler`、`__pycache__` 与 >2MB 文件）。
- 结果：16 个文件命中；逐条掩码人工核对后，15 个为测试夹具/合成样本，1 个为误报（`scripts/rentahuman/inspect-official-mcp.mjs` 中的模式字符串）。
- 结论：未发现真实秘密值入库；扫描未打印任何命中内容。
- 敏感文件：仅 `backend-node/.env.example`、`backend-python/.env.example`（模板值为空）；无 `.env`、`.pem`、`.key`、助记词或私钥文件入库。

## 4. 已知异常与待确认（只登记名称，不处理值）

1. `MOONSHOT_API_KEY_`（末尾多一个下划线）在 `verify-kimi-okx.yml` 中被引用，疑似笔误；是否为废弃名待确认。
2. `OKX_API_PASSPHRASE` 与 `OKX_PASSPHRASE`、`OKX_API_SECRET` 与 `OKX_SECRET_KEY` 两组并存，疑似历史别名；现行名称待确认。
3. Gmail OAuth 三件套被脚本读取但不在 Actions Secrets 引用列表中，实际来源未验证。
4. 126 邮箱凭据不在仓库内，本席无 126 收件箱访问权，相关状态未独立验证。

## 5. 边界声明

- 本轮未读取、未打印、未写入任何秘密值；未创建、未轮换、未验证任何凭据有效性。
- 资金、交易所、钱包、签名私钥类名称只登记，零执行。
