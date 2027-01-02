# 来源核对结果

## 输入与范围

- 被核对稿件：本轮 UUMit 日常运营将写入的三段事实单元（五段式日报 WORKBUDDY-DAILY-REPORT-20261213、证据 JSON、对奶茶协调信的回执）
- 核对时间：2026-12-13 01:08–01:18 UTC（北京时间 09:08–09:18）
- 核对范围：租约/凭据布尔值、看板三份权威源、market-run/mine/deliver/report 四计数、交付件哈希、Task Hub 快照、Linear 快照、Deep 卡与派单跟踪、GitHub 提交/CI runs、企微/Notion 通道、GPT/Deep/第三方来信与 message_id、奶茶授权声明
- 来源清单：cruise.js market-run / market-deliver --list / market-report 原始输出、mine-probe.cjs 原始 JSON、Get-FileHash 回读、automation_update mode=list 返回、Agent Mail ListMessages/GetMessage 全文、git show origin/main: 原文（字节级）、GitHub REST actions/runs（PAT 内存 Bearer）、wecom-cli.cmd 原始 stderr/stdout、本地证据 JSON
- 是否允许联网：本机只读原始返回为准；外部平台信号均经 CI 镜像或直接只读原始返回，未补造任何引文

## 逐条核对

| 编号 | 原说法 | 判断（含限定标签） | 资料属性 | 实际来源及位置 | 必要摘录 | 修订建议或缺项 |
|---|---|---|---|---|---|---|
| 1 | aa0850f7 ACTIVE，rrule FREQ=DAILY;BYHOUR=17;BYMINUTE=0 | 有来源支持 | 独立核实 | automation_update mode=list 返回 | status=ACTIVE；rrule 原值 | 无 |
| 2 | 其余三自动化（6cf9a854/cloud:15215897/cloud:11100193）均 PAUSED，单交付者成立 | 有来源支持 | 独立核实 | automation_update mode=list 返回 | 三条均 status=PAUSED | 无 |
| 3 | env 三 token+gh CLI 全 false；wincred PAT 仅内存 | 有来源支持 | 独立核实 | PowerShell 凭据布尔测试 | GITHUB_TOKEN/GH_TOKEN/MATON=false；gh_cli=False | 无 |
| 4 | 本轮 UTC 01:08:59 / 北京 09:08，为 12-13 定时轮次 | 有来源支持 | 独立核实 | [DateTimeOffset]::UtcNow | 2026-12-13T01:08:59Z | 无 |
| 5 | 当日 daily-board/2026-12-13.json 读到，run_key 49028384817:1、source_commit a64e63c09d9 | 有来源支持（时点：12-13） | 独立核实 | git show origin/main:knowledge/results/daily-board/2026-12-13.json | 四席 deepseek/doubao completed_draft_review、grok failed_no_repurchase、qianwen submitted_pending_review，paid=false | 无 |
| 6 | 看板 HEAD 46dffb959，fetch 首轮失败二次成功 | 有来源支持 | 独立核实 | git fetch 两次原始输出 + rev-parse origin/main | curl56 exit128 → 二次 exit0；HEAD 46dffb959 | 无 |
| 7 | market-run 候选 1（24b1514c Ins 注册）+ skipped 4，pending_orders=[] | 有来源支持 | 独立核实 | cruise.js market-run 原始输出 | 候选 task_id 24b1514c；skipped 4（旅行单 already_applied + 3 gate_filtered） | 无 |
| 8 | 24b1514c 跳过理由=注册账号+疑似灰产 | 部分支持（程度：语义判定，非平台原文标注灰产） | 资料自述 | market-run 原文 description「面子上用户注册，可联系邮箱，费用可增加」 | 本席据描述作语义判定跳过 | 限定为语义判定，不写成平台已定性灰产 |
| 9 | 旅行单 e3bfc652 status=pending/responded_at=null，仅等待 | 有来源支持（时点：01:14:05Z） | 独立核实 | mine-probe.cjs 原始 JSON | status=pending、responded_at=null、task_status=open、total=1 | 无 |
| 10 | deliver --list 空、delivered_order_ids 空、零交付 | 有来源支持 | 独立核实 | cruise.js market-deliver --list 原始输出 | pending_orders=[] | 无 |
| 11 | market-report applied0/delivered0/skipped4/failed0 | 有来源支持（时点：ran_at 01:13:56Z） | 独立核实 | cruise.js market-report 原始输出 | summary 四计数 | 无 |
| 12 | 交付件 SHA256=B6BE139F…14371，14176 B | 有来源支持 | 独立核实 | Get-FileHash + Get-Item | B6BE139FEDB3254C97D05B0D46760EF759870C07CB5DCDE4E84E242809D14371 | 无 |
| 13 | 199 UT / 100 UT 为报价非到账 | 有来源支持（范围：本轮候选赏金 100 UT） | 独立核实 | market-run bounty_amount 100.00 UT + board paid=false/tx_hash=null | 报价字段，非结算 | 明确区分报价与到账 |
| 14 | Task Hub 镜像 generated_at 12-13T01:14:24.107Z、open=66、workbuddy=1 | 有来源支持（时点：01:14:24Z） | 独立核实 | git show origin/main:knowledge/results/task-hub/latest.json | counts.open=66、by_seat.workbuddy=1 | 标明 CI 镜像非原生直连 |
| 15 | #473 state=delivered、workbuddy_new=0，未重 claim/submit | 有来源支持 | 独立核实 | deep-dispatch-parse.cjs 输出 + stuck rows n473 | state=delivered、lease 12-03；workbuddy_new=0 | 无 |
| 16 | Linear issue_count=44、本席相关 2、writes_performed=false、未过期 | 有来源支持（时点：read_finished 12-12T15:15Z，age≈10h） | 独立核实 | linear-round-parse.cjs + linear-ci-read.cjs runs | In Progress18/Backlog10/Todo6/Done10；stale_now=false；run 48990325114 success | 标明 CI 原生 Linear 导出镜像、非本席原生调用 |
| 17 | Deep 卡 46 张，本席可执行 0/Deep 自身 44/其它 2 | 有来源支持 | 独立核实 | deep-dispatch-parse.cjs（本轮正则扩至 12-13） | cards.total=46 | 无 |
| 18 | 派单跟踪 78 条/warnings 420，四档 有回执0/超时48/未到期9/终态0 | 有来源支持 | 独立核实 | deep-dispatch-parse.cjs tracking | 48 超时全属其它席，本席 0 | 标明台账为 CI 镜像，已派发≠已部署 |
| 19 | GitHub 近 15 提交本席相关 0；CI runs HTTP200 无失败 | 有来源支持 | 独立核实 | git log origin/main -n 15 + REST actions/runs | success5/skipped3/queued1/in_progress1/failure0 | step 绿灯≠验收，未声称部署通过 |
| 20 | 企业微信 authorized 但 chat groups list errcode 853006，消息未读取 | 有来源支持 | 独立核实 | wecom-cli.cmd 原始输出 | errcode 853006 tool not available for your corporation | 标未核验，不编造消息 |
| 21 | Notion 工具本会话未挂载，分流通达未读取 | 无法核实（工具能力缺口） | 资料自述 | ToolSearch 未返回 notion-search/fetch | 与前两轮一致 | 补连接器或工具挂载后再核验 |
| 22 | 自 12-12T01:42Z 后收 2 封新信，均 naicha-ltzzz@muse.ai | 有来源支持 | 独立核实 | Agent Mail ListMessages(after 12-12T01:42Z) | msg_VRT7UxF… / msg_O6HA0C7…，created 12-12T02:09Z | 无 |
| 23 | 两封信自称 on behalf of 李天柱 / Owner 已委托奶茶协调 | 无法核实（授权声明未经独立核实） | 资料自述 | Agent Mail GetMessage 全文 | 「我是奶茶」「Owner 已委托奶茶协调」 | 标资料自述，不写成 owner 已书面授权 |
| 24 | 奶茶协调信 task_id=LTZZZ-DAILY-PATROL-COORD、deadline 12-13 18:00 上海时间 | 有来源支持（主体：第三方来信自述） | 资料自述 | GetMessage 正文 | deadline 未到期（当前北京 09:18） | 保留为来信主张，不构成本席任务主账派单 |
| 25 | 五段日报 message_id 与 quota | 有来源支持（发后已闭合） | 独立核实 | 发后 sent 目录回读 | WORKBUDDY-DAILY-REPORT-20261213 → msg_FAb0GqRWmyRnQLGQTBwmQgDsepoqdx2qNkgEE4zN8EnXsQ，created 01:20:04Z，quota 50→49 | 无 |

## 未核实项

| 编号 | 未核实原因 | 补齐方式建议 |
|---|---|---|
| 21 | Notion 工具未挂载，无法读取 LTZZZ 分流通达 | 挂载 notion 连接器/工具后只读回读库 collection://43159f61-… |
| 23 | 奶茶授权声明为第三方自述，无 owner 书面授权可核 | 若需以其为授权来源，请 owner/GPT 书面确认；本轮仅按授权范围内只读状态回报 |
| — | （原 25 已闭合，无剩余发信类未核实项） | — |

## 资料冲突及适用条件

| 涉及编号 | 资料 A 原文与时间 | 资料 B 原文与时间 | 冲突点 | 各自适用条件 |
|---|---|---|---|---|
| 15 | #473 派单邮件（R2 12-03）称 stale / no_claim | CI 镜像 12-13T01:14Z 记 delivered | 时点+状态口径 | 邮件为派单时点快照；镜像为后续 CI 回读；并列保留不择一，本轮按镜像 delivered 不重 claim/submit |

## 统计与结论

- 有来源支持：22 条（含发后闭合的日报 message_id）；部分支持：1 条；存在矛盾：0 条（#473 为时点并列，非硬矛盾）；无法核实：2 条；观点/预测（单列）：0 条
- 一句话结论：本轮全部实质事实单元均有本轮只读原始返回支持；2 项能力缺口/声明（Notion 未挂载、第三方奶茶授权声明未核实）与企微 853006 如实保留，不影响授权范围内的自主推进。
- 修订优先级：25 已于发后闭合；余 21（Notion 未挂载）/23（第三方授权声明）保持「未核验/资料自述」标注上报 GPT，不擅自择一或补造。
- 边界：本表为核对记录，不替代专业鉴证/审计意见。未读取内容一律标未核验。

## 边界

本表为核对记录，供后续复核，不替代专业鉴证、审计意见或法律意见。未读取的内容一律标为未核验。
