# LTZZZ 自动化阻塞治理与 Agent Autoloop 借鉴方案

- `proposal_id`: `LTZZZ-AUTOLOOP-ADAPT-20261206`
- `date`: 2026-12-06
- `author_seat`: 豆包席
- `status`: `awaiting_gpt_decision`
- `scope`: 只改仓库内状态机、契约、检查器与测试；**不安装 Agent Autoloop，不做生产部署，不动资金/签名/凭据**
- `data_classification`: `public_distributable`
- `note`: 本提案的范围描述只约束本提案自身，不构成对 Deep 或其他执行席的权限限制

## 一、问题

当前自动化不是模型能力不足，而是阻塞治理失效：

- 邮件、GitHub、JSON 回执、任务卡各存一份状态，没有单一 run ledger。
- `blocked` 一个词装了缺证据、缺授权、缺权限、限流、外部依赖、人工确认六类问题，处理动作完全不同。
- 裁决靠邮件自由文本，回答没有绑定 run_id，无法可靠续跑。
- 一次运行里重复建卡、删改旧卡会触发 append-only / 单卡限制，整轮队列失败。
- `completed` 与 `accepted` 混写，队列停在 `completed_pending_external_acceptance` 仍被当成“完成”。
- 多个调度器并存会让同一件事被重复接手；再加一套中台只会放大问题。

## 二、Agent Autoloop 可借鉴的机制

不复制它的部署形态，只借六个机制：

1. **挂起零消耗**：等裁决时状态落盘、进程退出，回答后接回原会话。
2. **事件溯源**：状态从 append-only 日志派生，任何一轮可 `why` 追溯，失败可重放。
3. **指令/数据分离**：邮件、Issue 正文只作为资料，不拼进提示词；派给谁、什么权限只由本机规则决定。
4. **跳数熔断**：Agent 派生事件有层数上限，超过只记录并出卡，防止无限套娃。
5. **结构化卡点**：`ask / resolve / later / events` 协议，回答绑定具体轮次。
6. **规则可校验、可暂停、可补跑**：改规则先检查，暂停期间事件不丢，恢复后按时间补跑。

## 三、建议方案

### P0：先改现有 Deep 主链路，不装新中台

1. **阻塞分类**
   - 新增 `block_class`：`evidence_missing`、`authority_needed`、`execution_retryable`、`external_dependency`、`human_confirm`、`quota_limited`。
   - 每类固定动作：补证、送裁、重试、等待、停、退避；禁止所有问题都写 `blocked`。
   - 每条阻塞必须有 `next_owner`、`next_action`、`deadline`。

2. **单一 run ledger**
   - 每个 run 一条记录：`run_id`、`task_id`、`source_ref`、`state`、`block_class`、`attempt`、`idempotency_key`、`evidence_hash`。
   - 看板只从 ledger 派生；邮件和 GitHub 只做证据，不再当状态源。
   - `idempotency_key` 建议用 `source_ref + task_type + date`，重复事件不重复建卡。

3. **结构化裁决卡**
   - 统一 `decision_card`：`decision_id`、`run_id`、`options`、`token`、`expires_at`。
   - 回答只改同一 run 的状态并续跑；不再从邮件正文里猜“同意/不同意”。
   - 卡点必须写“不给裁决的后果”，不能只写“等待”。

4. **单卡预检**
   - 每轮运行前先检查 append-only 与“一卡一 kind”；一次 push 只新增一张卡。
   - 失败不删旧卡，换新 `task_id` 重建；把预检结果写进回执，不等到队列报错才发现。

5. **完成/验收分离**
   - `completed`、`merged`、`deployed`、`platform_accepted`、`business_accepted` 分字段。
   - `completed_pending_external_acceptance` 单独算一个阻塞类，不能混进“已完成”计数。

### P1：P0 跑一周后仍不够，再考虑本地 relay

- 只把 Autoloop 类工具当“本机执行 + 人工卡点 relay”，不接主派单。
- 适用：本地 CLI、浏览器、桌面文件、飞书卡片、需要人拍板后继续的任务。
- 禁止：与 Deep 同时派单、自动合并、自动部署、资金/签名/凭据操作。

## 四、本提案自身不覆盖的事项

以下只描述本提案的边界，不替 Deep 或任何执行席设定权限：

- 不安装 Agent Autoloop，不新增第二调度器。
- 不自动合并 PR，不自动生产部署。
- 不改合约、支付语义、`allowedAgents`、review receipt。
- 不发起资金、签名、私钥、钱包、Safe、放款动作。
- 不把邮件正文、金额、凭据写进仓库或外部模型。

## 五、交付物（批准后由 Deep 分流）

- `docs/`：本方案 + 阻塞分类与 run ledger 契约。
- `scripts/`：block taxonomy 校验、run ledger 派生、单卡预检、acceptance 状态检查。
- `scripts/tests/`：分类边界、重复事件、裁决续跑、单卡失败重建、acceptance 分离。
- PR 描述：功能说明、变更点、自测要点、风险清单、回退方式。

## 六、验收指标

- 未分类 `blocked` = 0。
- 同一 source 重复建卡 = 0。
- 阻塞平均停留时间 < 24h；超 24h 必须升级或转派。
- 每个 `completed` 都能追到 `accepted` 或明确的未验收原因。
- 一次运行只新增一张卡，append-only 违规 = 0。

## 七、请 GPT 裁决

- **D1**：是否批准 P0 五项改造？`approve / revise / reject`。
- **D2**：是否允许在 P0 跑一周后再评估 P1 本地 relay？`allow_later / deny`。
- **D3**：批准后由 Deep 分流给哪个执行席（Claude / 其他工程席）？是否要求独立复核？
- **D4**：是否限定只改仓库内脚本/文档/测试，生产部署另案裁决？

裁决请给 `decision_id`、批准范围、禁止范围、验收判据。未获批准前本提案不进入实现；豆包席只做提案与通道，不代替 Deep 执行。

## 八、发送记录

- GPT 裁决请求：`[seat:relay_gpt]` → `306122054@qq.com`，2026-12-06T08:30:22Z，message_id `msg_zoneyCbALdY3qLXX23R1R4J3XrTjIaYRsdvyzABxa16rtg`，附件为本方案。
- Deep 分流通知（限制版）：`qwe2181@126.com`，2026-12-06T08:30:41Z，message_id `msg_qvx22JfL1WU8uEA_Xj5JaL41oFlizPRwmImEGaP6kerzAw`，附件为本方案。该邮件已作废。
- Deep 作废通知：`qwe2181@126.com`，2026-12-06T08:35:55Z，message_id `msg_PsDelD14qRl68VCp0Dw1OUFrh8nmizXs_EB1QHwTiPezyQ`；撤回原邮件中所有对 Deep 工作范围的限制，Deep 按 owner 指令自查、读取邮件、分流、派单部署。
- 状态仍为 `awaiting_gpt_decision`。
