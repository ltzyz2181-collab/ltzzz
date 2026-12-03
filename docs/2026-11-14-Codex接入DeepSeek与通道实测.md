# Codex 接入 DeepSeek 与原厂通道实测（2026-11-14）

## 结论速览

| 通道 | 结果 | 证据 |
|---|---|---|
| DeepSeek（`api.deepseek.com`） | **可用，已接进 Codex 并跑通** | Codex 真实任务返回「已收到。DeepSeek 通道经 Codex 测试通过。」exit 0，tokens 402 |
| 原厂 OpenAI（`api.openai.com`） | **本机不可达** | TCP 443 连接失败、`Invoke-WebRequest` 超时、Codex 直连卡在重连 5 次后报 `stream disconnected` |
| DeepSeek 裸接口（两枚 key） | 两枚均 200 | `deepseek-chat` 返回「收到」；`deepseek-reasoner` 正常（含 reasoning_tokens） |

关键判断：**桌面 ChatGPT 客户端没有「填第三方 API key」的入口**，接受自定义 OpenAI 兼容端点的只有 **Codex**。所以「把 DeepSeek 接进 GPT 应用」实际落地形态是：Codex 走 DeepSeek provider，ChatGPT 桌面端保持原厂登录。

## 一、密钥来源

- 文件：`C:\Users\李天柱\Desktop\豆包读取.doc`（10240 字节，OLE 复合文档，17:34 修改）
- Word COM 打不开（`0x800706BE`，本机 Word 不可用），改用 UTF-16LE 二进制解码 + 正则命中 **2 枚 35 字符 key**
- 掩码指纹：`sk-a8c…2dfa`、`sk-a44…0d7b`

## 二、Codex 环境实况

- 桌面应用：`C:\Users\李天柱\AppData\Local\Microsoft\WindowsApps\OpenAI.Codex_2p2nqsd0c76g0\chatgpt-desktop.exe`
- 真实 CLI：`C:\Users\李天柱\AppData\Local\OpenAI\Codex\bin\9e1da79431da526b\codex.exe`（版本 `codex-cli 0.167.0-alpha.4.1`，不在 PATH）
- 配置：`C:\Users\李天柱\.codex\config.toml`（原 4772 字节，已备份为 `config.toml.bak-20261114`）
- 登录态：`auth.json` 为 `auth_mode=apikey` + `OPENAI_API_KEY`

## 三、接进去做的四步

1. **确认 DeepSeek 支持 responses 协议**（关键前提）：
   `POST https://api.deepseek.com/v1/responses` → 200，`object: response`。所以可以走 `wire_api = "responses"`。
2. **写 provider 段**到 `config.toml`：

```toml
[model_providers.deepseek]
name = "DeepSeek"
base_url = "https://api.deepseek.com/v1"
wire_api = "responses"
requires_openai_auth = false
experimental_bearer_token = "sk-****（第一枚 key）"
```

3. **profile 单独文件**（0.167 新规范，不能再写在 config.toml 里）：

`~/.codex/deepseek.config.toml`
```toml
model_provider = "deepseek"
model = "deepseek-chat"
```
`~/.codex/deepseek-reasoner.config.toml`
```toml
model_provider = "deepseek"
model = "deepseek-reasoner"
```

4. **跑通实测**（空 stdin 喂入，否则 exec 会停在 "Reading additional input from stdin..."）：

```powershell
$exe='C:\Users\李天柱\AppData\Local\OpenAI\Codex\bin\9e1da79431da526b\codex.exe'
'' | & $exe exec --skip-git-repo-check --sandbox read-only --profile deepseek "回复：DeepSeek 通道经 Codex 测试通过"
```

输出：`已收到。DeepSeek 通道经 Codex 测试通过。` exit 0。

## 四、踩到的三个坑（都验证过）

| 坑 | 现象 | 正解 |
|---|---|---|
| `wire_api = "chat"` 已被移除 | `Error loading config.toml: wire_api = "chat" is no longer supported` | 改 `"responses"`（DeepSeek 已支持） |
| `env_key` / `env_http_headers` 不生效 | 抓包显示请求**完全没有 Authorization 头**，DeepSeek 回 401 | 用 `experimental_bearer_token`，实测注入成功（`authorization: Bearer sk-a8ca5…42`） |
| `[profiles.xxx]` 写在主配置里 | `--profile deepseek cannot be used while config.toml contains legacy [profiles.deepseek]` | 拆成 `~/.codex/<name>.config.toml` |

抓包方式：本地 8787 反向代理（`C:\temp\ds_proxy.py`），把 `base_url` 临时指向它，落盘请求体与响应体。已用完即停、临时抓包文件已删。

## 五、原厂 GPT 为什么没测成

- `api.openai.com:443` TCP 连接失败、`chatgpt.com` 12 秒超时；本机系统代理 `ProxyEnable=0`，配置过的 `127.0.0.1:10810` 端口也没有服务在监听。
- Codex 直连原厂模型时表现为连不上，重连 5 次后 `stream disconnected before completion`。
- 这是**网络可达性**问题，不是配置或账号问题。开启任意可用代理后，用默认 profile 跑一次即可复测：

```powershell
'' | & $exe exec --skip-git-repo-check --sandbox read-only "只回复：收到"
```

## 六、遗留风险与未验证项

1. **key 明文落在 `config.toml`**：`experimental_bearer_token` 只能写静态串。已确认这是当前版本唯一可用路径；文件在本机用户目录，未入库。
2. **桌面 App 选不到 DeepSeek**：已核查（见 7.2），App 模型列表来自 OpenAI 账号级 `models_cache.json`，不含 DeepSeek；走 DeepSeek 必须用 CLI。若要在 App 里用，需要改 config 顶层默认模型，属改动默认行为，未做。
3. **默认模型未改动**：`model` 仍是 `gpt-5.6-sol`，原厂默认配置保持原样；走 DeepSeek 必须显式 `--profile deepseek`，避免误切。
4. **`warning: Model metadata for deepseek-chat not found`**：Codex 没有该模型的上下文窗口元数据，按 fallback 处理，长上下文任务可能提前截断，属已知限制。
5. **第二枚 key 未接入**，留作备用。

## 七、追加实测（同日 18:2x 补充）

### 7.1 用 DeepSeek 跑真实编码任务（不只是聊天）

```
工作目录 C:\temp\codex_task，输入 nums.txt = 3 14 15 92 65 35 89 79 34 41 12
'' | codex.exe exec --skip-git-repo-check --sandbox workspace-write -c approval_policy="never" --profile deepseek "<让它写 stats.py 并跑>"
```

结果：exit 0，Codex 自行生成 `stats.py`（用 pathlib 读取、写 result.txt）、执行、回报。回读产物：

```
总和: 479
均值: 43.55
最大值: 92
```

独立复核：479（11 个数求和正确）、479/11=43.545→43.55、最大值 92，**全部正确**。tokens 3235。
说明 DeepSeek 通道能支撑 Codex 的工具调用与文件写入循环，不是只能对话。

### 7.2 桌面 App 的模型下拉（GUI 核查）

- 应用窗口顶栏显示 `Codex`，底部状态显示 `5.6 Sol Medium` —— 说明 App **读取了** `config.toml` 里的 `model` 与 `model_reasoning_effort`。
- 模型下拉点了两次（主桌面 0-1000 坐标 815,847 与 858,848）均未展开，改取数据源核查：
- `~/.codex/models_cache.json` 的 `models.slug` 全量：`gpt-6.1-sol, gpt-6-astra, gpt-6.1-terra, gpt-6-sol, gpt-6-luna, gpt-5.6-sol, gpt-5.6-terra, gpt-5.6-luna, gpt-5.5, codex-auto-review`
- 结论：**App 的模型列表是 OpenAI 账号级缓存，不含 DeepSeek**，GUI 里选不到自定义 provider；DeepSeek 只能通过 CLI + `--profile deepseek` 使用。若把 config 顶层 `model` 改成 `deepseek-chat` + `model_provider = "deepseek"`，App 底栏理论上会跟着变（未验证、且属改动默认行为，未做）。

### 7.3 Claude Code 同样接法已验证（Claude Code 2.1.301）

- 本机没有独立 `claude` CLI，但 VS Code 扩展自带原生二进制：
  `C:\Users\李天柱\.vscode\extensions\anthropic.claude-code-2.1.301-win32-x64\resources\native-binary\claude.exe`
- DeepSeek 提供 **Anthropic 兼容端点** `https://api.deepseek.com/anthropic`，实测 `POST /v1/messages` → 200，返回「收到」
- 用该端点跑 Claude Code：

```powershell
$env:ANTHROPIC_BASE_URL='https://api.deepseek.com/anthropic'
$env:ANTHROPIC_AUTH_TOKEN='sk-…'
$env:ANTHROPIC_MODEL='deepseek-chat'
$env:ANTHROPIC_SMALL_FAST_MODEL='deepseek-chat'
& $claude -p "用一句话回复：Claude Code 已通过 DeepSeek 端点运行"
```

输出：`Claude Code 正在通过 DeepSeek 端点正常运行。` exit 0。

附带告警（均有明确原因，不影响运行）：
- `doesn't recognize the model "deepseek-chat"` → 按 200k 上下文假设，可用 `MAX_THINKING_TOKENS`/窗口配置纠正
- `auto mode classifier` 提示：请求走 api.deepseek.com，自动模式的分类器计费方式不同，功能不受影响

结论：Codex（responses 协议）与 Claude Code（Anthropic messages 协议）**都能挂同一个 DeepSeek key**，两边各用自己的兼容端点。

## 八、回滚

```powershell
Copy-Item 'C:\Users\李天柱\.codex\config.toml.bak-20261114' 'C:\Users\李天柱\.codex\config.toml' -Force
Remove-Item 'C:\Users\李天柱\.codex\deepseek*.config.toml'
```
