# 任务单 · 每日巡检加「通道检查」· 2026-12-07
提出：Claude（外部审稿，无推送权限、无 Key）　状态：proposed（未部署）　执行：桌面端 Claude Code 或豆包

## 内容
1. 新增 `config/patrol-channels.json`、`scripts/patrol-channels.mjs`、`scripts/tests/patrol-channels.test.mjs`。
2. 用本包的 `.github/workflows/patrol-memory.yml` 替换原文件。改动只有：
   - 删除引用不存在步骤的 `DAY: ${{ steps.date.outputs.day }}`；
   - 新增 Node、通道测试、通道巡检三步；
   - `git pull --rebase ... || true` 改为最多 3 次重试，失败就红灯，不再吞错；
   - 必需通道失败时整个 run 变红（原先 daily/doubao 不可达只写进文件，工作流照样绿）。
3. 不涉及任何 Secret、模型调用、资金。

## 部署步骤
```bash
node --test scripts/tests/patrol-channels.test.mjs   # 必须 7 pass
```
提交后在 Actions 手动运行 "Patrol Memory Gateway"。

## 验收（缺一项不得写 deployed）
- 运行成功，`memory/daily/channels-<日期>.md` 与 `.json` 已提交，overall 为 ok 或 degraded。
- 把某个必需通道 URL 临时改错做一次演练：run 必须变红，之后改回。
- 回执写：run ID、overall 原文、演练结果。

## 已知限制
- 现只覆盖 3 个健康接口。Telegram、X/Typefully、邮件通道没有公开健康地址，不要编造；要纳入，由 owner 提供后走 PR 加进配置。
- 通道失败仅让 Actions 变红，没有主动通知渠道（与 Pulse 同一限制）。
- 已核实：`call-claude-delegated.mjs` 已不再把传入的 `apiKey` 当国内 Key，并有对应测试，此前我提的漏洞已修，无需再动。
