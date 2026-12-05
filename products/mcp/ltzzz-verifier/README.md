# LTZZZ Verifier · MCP 连接器

把 WorkBuddy 技能「LTZZZ 来源核对清单」扩成任意 MCP 客户端都能用的连接器。连接器只提供**提示模板**，不联网、不调用模型、不留存数据；执行由调用方的 Agent 完成。

## 暴露给客户端的三个 prompt

| prompt | 用途 | 必填参数 |
|---|---|---|
| `source_check` | 文稿事实与来源逐条核对 | `text`、`sources` |
| `delivery_check` | 交付验收逐项核对 | `requirements`、`delivery` |
| `document_tidy` | 结构整理与格式校对 | `material` |

可选参数：`scope`、`online`（yes/no，默认 no）、`contract`、`format`。

## 资源

- `ltzzz://templates/report`：来源核对标准报告模板
- `ltzzz://boundaries`：三项服务的共同边界

## 本地运行

```bash
node server.mjs
```

MCP 客户端配置（stdio）：

```json
{
  "mcpServers": {
    "ltzzz-verifier": {
      "command": "node",
      "args": ["/home/user/ltzzz/products/mcp/ltzzz-verifier/server.mjs"]
    }
  }
}
```

Windows 路径按实际仓库位置替换。

## 自测

```bash
python3 scripts/smoke_test.py
```

覆盖：握手、prompt 列表、必填参数缺失报错、prompt 取用、资源读取。

## 发布位置

1. **WorkBuddy 连接器目录**：提交 MCP server 信息（名称、描述、prompt 列表、隐私说明），由平台审核。
2. **MCP 注册表**：Smithery（需公网 HTTPS 的 Streamable HTTP 入口）、官方 MCP Registry（`server.json` + `mcp-publisher`）、mcp.so、Glama、LobeHub（后两者可从 npm/GitHub 自动索引）。
3. **UUMit**：以“能力”上架三项服务，交付仍由人工完成；UUMit 账号 `AuroraMessenger`，2026-11-07 已有 100 UT 结算记录。

## 边界

- 不执行资金、退款、签名、钱包动作；命中即拒。
- 不替代法律、审计、鉴证意见。
- 未读取的内容一律标未核验，不补造链接与日期。
