# 千问 / 各席部署前看板路径

**权威日课看板（存在且持续更新）**

- 目录：`knowledge/results/daily-board/`
- 当日文件：`knowledge/results/daily-board/YYYY-MM-DD.json`
- 例：`knowledge/results/daily-board/2026-12-05.json`

**稳定指针（本目录）**

- `knowledge/results/qianwen/board-latest.json` — 只指向权威路径，不是第二套状态源

**部署前最少读**

1. `knowledge/results/daily-board/YYYY-MM-DD.json`
2. `ops/CURRENT-STATE.md`
3. `knowledge/results/task-hub/stuck/latest.json`（若有阻塞）

**不要读（会导致 file_not_found）**

- `knowledge/results/qianwen/board.json`
- `data/qianwen/board.json`
- 任何未在 `board-latest.json` 登记的历史猜测路径

WorkBuddy 若连续 file_not_found：先 `git pull`，再按本文件路径读；禁止用过期本地缓存冒充远端 Task Hub。
