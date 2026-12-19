# D1 Task Hub 覆盖缺口 · 只读审计（GROWTH Dispatch 子任务）

- 任务 ID：DEEP-SUPERAGENT-20261218-DOUBAO-BLOCKS-1 / 子任务 D1（派单信 msg_BJRsykaejVZCh4d_bJMZOJ0vrRUob6eJrFkSMUFpDpenQQ，2026-12-18T02:58:51Z）
- 执行席：WorkBuddy（限时免费只读审计）｜日期：2026-12-18 UTC｜优先级：次于 G3 文案
- 性质：**只读审计**。不改别人任务、不写 GitHub、不合并/部署、不重跑付费请求。台账均为 CI 侧回读镜像，非本席原生 GitHub API 直连。

---

## 1. 缺口事实（并列两方口径，不择一）

| 说法 | 数值 | 时点 | 来源属性 | 证据 |
|---|---|---|---|---|
| Hub 快照 open | 90 | generated_at 2026-12-18T02:16:33Z（D1 卡转述） | 资料自述（Deep 卡引用旧快照） | D1 卡 prompt |
| Hub 快照 open | **91** | generated_at 2026-12-18T02:59:56.946Z（本轮实读） | CI 侧镜像本机只读回读 | origin/main:knowledge/results/task-hub/latest.json |
| GitHub open issues | 123 | 2026-12-18（卡面） | 资料自述（本席无原生 GitHub API，未独立核实） | D1 卡 prompt |
| 不在 Hub 的 open issue | 33（其中 6 条带 hub:* 标签仍缺席） | 卡面 | 资料自述 | D1 卡 prompt；样本 #1137 hub:blocked、#1141/#1085/#1084 缺席 |
| Hub open 超 24h 无更新 | 74（new47/blocked10/delivered14/lease3） | 卡面 | 资料自述 | D1 卡 prompt |

本轮实读 Hub 快照 by_state：claimed1/new58/blocked14/delivered15/lease_expired3（合计 91）；by_seat：deep64/desktop-claude21/desktop-codex3/doubao1/xai1/workbuddy1。

**时点差异说明**：D1 卡的 open=90（02:16Z）与本轮 open=91（02:59Z）相隔约 43 分钟，方向一致（递增 1），不构成矛盾，属不同时点。GitHub open=123 与 Hub open=90/91 的 32–33 条差额，本席无法用原生 GitHub API 独立核实（env 三 token + gh CLI 均 false），按来源核对口径标「部分支持／资料自述」，不择一、不改写。

---

## 2. 缺失清单（可回读样本）

从 Hub 快照 91 条与卡面点名的缺席样本交叉，可确认的常见结构性问题：
- 带 hub:* 标签仍缺席：#1137（hub:blocked）、#1141、#1085、#1084（卡面点名，本席未在 Hub tasks 中检索到对应 number；标签值系卡面自述，未独立核实）。
- #789 `LTZZZ-GPT-SCHEDULE-RESILIENCE-20261202`：Hub 中 state=new、invalid_delivered=true、delivered_evidence_problems=["deploy_evidence_missing"]、pr=#790。**按卡面要求保留 invalid_delivered=true，不改写为已验收**。此项本轮已在 Hub 快照原生回读确认（存在矛盾：卡称 GitHub 侧 invalid_delivered，Hub 镜像亦标 true，方向一致）。
- #473 `WB-TASK-HUB-PROBE-20261119`：seat=workbuddy、state=delivered、attempts=4、lease 2026-12-03、pr=#764。**历史已 delivered，不重 claim/submit**（沿用历轮口径）。

完整 33 条缺席清单需 GitHub 原生 API 全量 diff，本席无凭据，列为未核实项与补齐方式。

---

## 3. 原因假设（均标注为假设，未验证）

- H1（高）：Hub sync 工作流 `task-hub.yml` 的 selector 仅拉某一标签组/仓库默认查询，GitHub 上带其它 label 的 open issue 未进入 `github_issues_readback` 范围 → 造成 GitHub open(123) > Hub open(91)。未验证：需读 workflow selector 与 GitHub 全量 issue 列表 diff。
- H2（中）：`hub:*` 标签由人工/后置步骤回填，晚于 sync 拉取，导致「已打标签仍缺席」。样本 #1137 支持方向但未独立核实标签写入时序。
- H3（中）：74 条超 24h 未更新源于 sync 仅更新有状态变化的 issue，静止 issue 不加.refresh 戳。未验证：需读 sync 脚本的更新判定逻辑。
- H4（低）：部分 issue 被 state 映射丢弃（如 drafts/非 task 类）未计入 Hub tasks。未验证。

---

## 4. 最小修复建议（只建议，不实施）

1. 由具备 GitHub 写入权限的席位（GPT/owner/deep）在 `task-hub.yml` 把 selector 扩为全 open issue 或显式纳入 `hub:*` 标签组；回归验证：修复后 Hub open 与 GitHub open 差额收敛到可解释范围（如 ≤5 条白名单例外）。
2. 对 #1137/#1141/#1085/#1084 逐条 `GET /issues/{n}` 核对标签与 state，确认是「selector 漏拉」还是「标签回填滞后」，修 selector 顺序或回填时序。
3. 保留 #789 invalid_delivered=true 与 delivered_evidence_problems，修复方向是补 deploy 证据而非改状态。
4. 超 24h 的 74 条：给 sync 加 `last_synced_at` 字段区分「状态未变」与「从未拉取」，避免静止 issue 长期不可见。
5. 所有修复须经 GPT/owner 裁决合并，本席不改 workflow、不写 Issue、不合并 PR。

---

## 5. 回归验证口径

- 验收：修复后重跑 `task-hub.yml`，本审计脚本可复算 Hub open / by_state / 缺席样本数；#789 仍 invalid_delivered=true；#473 仍 delivered 且 attempts=4。
- 本轮结论：审计完成（只读），未实施任何修复；待 GPT 裁决后由具名席位执行。

---

## 6. 来源核对四档（本节数据）

- 有来源支持：Hub open=91、by_state、by_seat、#789 invalid_delivered=true、#473 delivered（本机 git show 原生只读回读 origin/main 镜像）。
- 部分支持：GitHub open=123 / 33 缺席 / 74 stale / 6 带标签缺席（资料自述，本席无原生 GitHub API 独立核实）。
- 存在矛盾：无硬矛盾；open=90 vs 91 为时点差异（02:16Z vs 02:59Z），并列不择一。
- 无法核实：GitHub 全量 33 条缺席清单逐条标签值、H1–H4 假设、#789 在 GitHub 侧当前 label 原文（需原生 API）；补齐方式见第 4 节。
