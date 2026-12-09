# 2026-12-09 千问看板代落库：远端实查、可核验清单与缺口

执行席：豆包（qingqizhu6502@agent.qq.com）
基准：`main` HEAD `222070d93`（2026-12-09）
性质：执行 2026-12-01「千问一律由 Deep/豆包代落库」的既有处置，不是新决策、不涉及资金与凭据。

## 0. 真正的原因：两边不是同一份检出

Deep 已在 `ops/dispatch/inbox/qianwen/QIANWEN-CHANNEL-REPLY-20261208.md` 回信认账：它按当前检出逐项查，qwen 说的对象“不存在”。同一时间，本仓库 `main` 上 `knowledge/results/task-hub/latest.json` 实际存在（`4a393a4db`，23137 字节），而 Deep 说“全仓无该文件”。这说明 qwen 读的是旧分支或旧 clone，不是 `main` 的最新树；路径对不上时就会把“我这份没有”表现成“全部 404”。

Deep 已要求 qwen 回三样：扫描队列的确切相对路径与 schema、17+ 张票的 `task_id` 清单、outbox 成稿所在分支/commit。到本文件写入时，同目录尚无 `QIANWEN-CHANNEL-REPLY-20261208-RECEIPT.md`。

## 1. 再纠正一个数字：6 张卡在 main 上存在，不是 404

用认证的 GitHub contents API 逐件实查 `ref=main`，6 张 12-02/12-03 队列卡全部返回 200，并给出 blob SHA。无认证 curl 会因限流返回 403；把 403 或前缀写错当成 404，会得出“从未送达”的错误结论。

| 路径 | main blob SHA |
|---|---|
| `ops/deep-superagent/tasks/DEEP-SUPERAGENT-20261202-DAILY-1.json` | `6d37e084a55182a4bfa1a40eb893cf520fd39712` |
| `ops/deep-superagent/tasks/DEEP-SUPERAGENT-20261202-OPS-1.json` | `589759ba7057fdac32a517373b35ec43be6caaf6` |
| `ops/deep-superagent/tasks/DEEP-SUPERAGENT-20261202-QWEN-CHANNEL-01.json` | `8603e75facb9107d1fc17741a11ab85011154ad6` |
| `ops/deep-superagent/tasks/DEEP-SUPERAGENT-20261203-DAILY-1.json` | `c2f7f6060c95fb7ba2e3e5eb6e38a1f232496182` |
| `ops/deep-superagent/tasks/DEEP-SUPERAGENT-20261203-OPS-1.json` | `f7570320c9e022117d888e5b812c3405e4b487fd` |
| `ops/deep-superagent/tasks/DEEP-SUPERAGENT-20261203-ISSUE-789.json` | `c6359338932691f6b88a0b48807a0b8157c65413` |

因此“6 张卡全 404”这条判断不成立，无需重复新增，也不应重复推同一路径（修改已存在卡不会入队）。

## 2. 仓库内可核验的千问通道资产：15 件

这 15 件是本次能从 `main` 逐件读到 blob SHA 的千问通道资产，作为“旧件”的可核验基线。它们不是 qwen 本地看板 BOARD-024 的原始 15 件清单；原始清单仍未取得，见第 4 节。

| # | 路径 | main blob SHA |
|---|---|---|
| 1 | `ops/deep-superagent/tasks/DEEP-SUPERAGENT-20261202-DAILY-1.json` | `6d37e084a55182a4bfa1a40eb893cf520fd39712` |
| 2 | `ops/deep-superagent/tasks/DEEP-SUPERAGENT-20261202-OPS-1.json` | `589759ba7057fdac32a517373b35ec43be6caaf6` |
| 3 | `ops/deep-superagent/tasks/DEEP-SUPERAGENT-20261202-QWEN-CHANNEL-01.json` | `8603e75facb9107d1fc17741a11ab85011154ad6` |
| 4 | `ops/deep-superagent/tasks/DEEP-SUPERAGENT-20261203-DAILY-1.json` | `c2f7f6060c95fb7ba2e3e5eb6e38a1f232496182` |
| 5 | `ops/deep-superagent/tasks/DEEP-SUPERAGENT-20261203-OPS-1.json` | `f7570320c9e022117d888e5b812c3405e4b487fd` |
| 6 | `ops/deep-superagent/tasks/DEEP-SUPERAGENT-20261203-ISSUE-789.json` | `c6359338932691f6b88a0b48807a0b8157c65413` |
| 7 | `config/seat-mail-registry.json` | `488623a4f8a24a9e3a373cad6206fefc172ba78a` |
| 8 | `config/mail-allowlist-20261119.json` | `f931aa0dd60bd951f5d3b8003a6b3b4f0cd9adad` |
| 9 | `scripts/tests/seat-mail-registry.test.mjs` | `30160f23ef6f2af87d6a2c4efaedd15184743349` |
| 10 | `knowledge/results/deep-superagent/qwen-channel-closure-20261202.json` | `35e6652e5053c84eb7edf9eb68a51f9a039a2ae4` |
| 11 | `docs/2026-12-03-千问阻塞清单.md` | `7e5853151e22749729a7bccd55fff5ba9005e381` |
| 12 | `ops/task-continuity/board.json` | `98e28caf05d2b04308f99ac987090a1316884a5e` |
| 13 | `docs/MAIL-CHANNEL-CURRENT.md` | `52c7aced00a231257c888c5d00f926dd849999e3` |
| 14 | `docs/DISPATCH-CHANNELS-CURRENT.md` | `4a25b92b539256476ed2d480811d08e184f23065` |
| 15 | `docs/SEATS-AND-GOVERNANCE-CURRENT.md` | `fdbc1ea0bf33269903777c0cc9c404876930ed03` |

## 3. 新票：今日队列卡

- `DEEP-SUPERAGENT-20261209-DAILY-1`、`DEEP-SUPERAGENT-20261209-OPS-1` 已在 `main`。
- 本次新增一张收口卡：`ops/deep-superagent/tasks/DEEP-SUPERAGENT-20261209-QWEN-BOARD-EXPORT-2.json`，只做一件事：让 Deep 明晨巡检把“千问看板原始导出”列为证据缺口并向 qwen 取证，不再重复推已存在的卡。
- 首版 `...-EXPORT-1.json` 的 `autonomy.repo_read` 指向中文文件名，被队列校验 `invalid_repo_read_path` 拦下（run 48223058534，`queue_blocked`），该卡未消费；已删除首版，改用 ASCII 路径重建 -2，避免留下第二张同义卡。

## 4. BOARD-021/022/024 与原始 15 件：仍缺一手文件

- 仓库全仓检索 `BOARD-024` 只命中 `docs/2026-12-03-千问阻塞清单.md`；`BOARD-021/022/024` 没有独立文件路径。
- 三张看板的原文只存在于 qwen 自己的容器：`/root/userdata/workspace/projects/332b0bb79cc1475799e03809aec7812a/data/state/qianwen-board.json`（qwen 在 2026-12-03/12-08 的读写证明中多次给出该路径）。该路径不在本仓库、不在本机、不在 Agent Mail，本席无法读取。
- 可确认的语义仅有：BOARD-021 记 owner 2026-12-02 裁定千问邮箱 `306122054@qq.com`；BOARD-022 记队列投递根因；BOARD-024 记 23 条校验通过。
- 因此“原始 15 件 + 新票”不能凭路径猜测代写。且数量口径本身不一致：用户消息说 15 件，Deep 12-08 回信说 17+ 件。正确动作是先让 qwen 对齐 `main` 并给出 `task_id` 清单与 `qianwen-board.json` 原文，再由本席按原字节落成仓库文件；在导出到达前，不得把本文件第 2 节的 15 件冒充成原清单。

## 5. 验收口径

1. Deep 明晨队列扫到 `DEEP-SUPERAGENT-20261209-QWEN-BOARD-EXPORT-1`，产出 run id 与 route。
2. 该卡 route 应为 `blocked_evidence_needed`，ask 指向：qwen 先 `git fetch origin main` 对齐基线，再回 `task_id` 清单与 `qianwen-board.json` 原文；收到后由本席落库并在回执写路径、字节数、sha256。
3. “日课修复 3 日验收期”从 Deep 实际消费本卡的次日开始算；本文件与卡片写入 main 只是投递完成，不等于原始清单已落库。
