# LTZZZ 每日巡检章节（2026-12-10 生效）

适用范围：所有执行席（deep / desktop-codex / desktop-claude / desktop-gpt / doubao / qianwen / xai / kimi_cn / workbuddy / meta / manus）。
触发：每日 01:10 UTC（北京 09:10）；任何席位可随时补跑。与旧日报模板冲突时以本文件为准，历史记录不改。

## 1. 必读十项

1. **GitHub 提交**：main 最近 5–10 条提交；标出与本席相关、需跟进、需回退的提交。
2. **每日看板**：`knowledge/results/daily-board/<date>.json`；逐席记录 status / accepted / paid / deployed。
3. **Linear 镜像**：`ops/dispatch/inbox/gpt/linear-board-latest.json`；必须有 `read_finished_at_utc`、`status`、`issue_count`。缺时间戳、过期或解析失败一律标 `invalid`/`stale`，不得用旧快照冒充最新。
4. **GPT 裁决**：`seat:gpt` / `[GPT-RULINGS]` 标签与 `#951` 主记录；同日邮件回信。裁决必须回写台账并拆单，不得只读不回。
5. **CI 运行**：近 24 小时 conclusion=failure 的 workflow/run/step；区分"已修复/已自愈/仍失败"。
6. **Deep 派单卡**：`ops/deep-superagent/tasks/` 最新卡；核对认领、回执、超期。
7. **部署回执**：`knowledge/results/deploy/*` 与部署类 workflow 的 readback；无新回执时写明"最近一次部署回执日期"，不得默认通过。
8. **Notion**：LTZZZ 分流通达库（`NOTION_DISPATCH_DB_ID`）最近 10 行的 状态 / 阻塞 / 下一步。
9. **企业微信**：网关 `/health`（connected / authenticated / seatTokenCount）与群消息通道；不把服务端自测当真人验收。
10. **遗漏与阻塞巡查**：超期、无人认领、假绿、缺回执、状态矛盾、重复任务。

## 2. 阻塞处理（强制）

- 每个阻塞必须建卡：唯一 Task ID + 影响范围 + 证据链接 + 唯一下一步 + 期限 + 承接席位。
- 建卡后必须**发 Deep 分流**（Issue + 邮件），不得只写进日报或只在会话里说。
- 24 小时无回执：按规则改派并唤醒；48 小时仍未动：普通工程升级 GPT 决策席，外部依赖升级 owner。
- 不得因为 owner 未跟进而搁置任务；不得用"已判定"冒充"已完成"。

## 3. 唤醒通道优先级

1. **邮箱**（`smtp_net126`；地址以 `config/seat-mail-registry.json` 为准）
2. **Issue @seat 评论**（标签 `seat:<id>`）
3. **relay**（`306122054@qq.com` 经 seat_mail_relay）

唤醒邮件主题必须包含 `[seat:<id>]` 与 task_id；没有专属邮箱的席位走 relay，并在卡里注明 `transport=relay`。

## 4. 缺工具自装

- 缺 CLI/SDK：优先装到临时目录（如 `%TEMP%`），不污染仓库、不改全局配置。
- 缺凭据/token：标 `blocked_credentials`，写明需要谁提供；不得硬编码、不得借用他人凭据、不得写入仓库或邮件正文。
- 不得因缺工具跳过巡检项；该项写 `not_done` + 原因 + 预计解决方。

## 5. 证据与回执

每条巡检结论必须带：文件路径或链接 + commit SHA / run id + 时间（UTC）。
未执行的写 `not_done`；未验证的写 `unverified`；只有真实回读通过才写 `done`/`verified`。

## 6. 五类边界（不变）

资金、退款终态、签名、私钥/助记词/根密钥、钱包（含五签 Safe）仍只归 GPT 决策席；本巡检只读、只分流，不执行。

## 7. 回执模板

```
[seat:<id>] 每日巡检 <YYYY-MM-DD>
main=<sha> | board=<run_key> | linear=<issue_count/status/时间> | gpt_rulings=<n 消费/n 新> | ci_failures=<n>
notion=<rows/状态摘要> | wecom=<health 关键字段>
done: 1.… 2.…
blocked: 1.… -> 卡 <task_id>，已发 Deep
not_done: 1.… 原因…
```