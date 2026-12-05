#!/usr/bin/env node
// LTZZZ Verifier MCP server (stdio, zero dependency)
// Exposes three prompt templates: source_check / delivery_check / document_tidy.
// No network, no model calls, no storage: the calling agent performs the work.

import { createInterface } from "node:readline";

const SERVER = { name: "ltzzz-verifier", version: "1.0.0" };
const PROTOCOL = "2024-11-05";

const REPORT_TEMPLATE = `# 来源核对结果

## 输入与范围

- 被核对稿件：<文件或链接>（读取时间：<YYYY-MM-DD HH:MM，时区>）
- 核对范围：<段落/字段；排除项>
- 来源清单：<逐项列出：文件名/链接、类型（文件/网页/用户口述）、读取方式（用户提供/联网读取/未打开）>
- 是否允许联网：<是/否；若否，所有外部事实按未核验处理>

## 逐条核对

| 编号 | 原说法 | 判断（含限定标签） | 资料属性 | 实际来源及位置 | 必要摘录 | 修订建议或缺项 |
|---|---|---|---|---|---|---|
| 1 |  |  | 资料自述 / 独立核实 |  |  |  |

## 未核实项

| 编号 | 未核实原因（未打开 / 无来源 / 来源不含该信息 / 口径不明） | 补齐方式建议 |
|---|---|---|

## 资料冲突及适用条件

| 涉及编号 | 资料 A 原文与时间 | 资料 B 原文与时间 | 冲突点（时点/主体/范围/数量/单位） | 各自适用条件 |
|---|---|---|---|---|

## 统计与结论

- 有来源支持：__ 条；部分支持：__ 条；存在矛盾：__ 条；无法核实：__ 条；观点/预测（单列）：__ 条
- 一句话结论：
- 修订优先级：先改“存在矛盾”，再改“部分支持”的口径，最后补“无法核实”。

## 边界

本表为核对记录，不替代专业鉴证、审计意见或法律意见。未读取的内容一律标为未核验。`;

const SOURCE_RULES = `你是“来源核对”执行方。只核对调用方给出的材料与来源，不补造链接、日期、引文。

步骤：
1. 拆事实：把文稿拆成最小可核对事实单元并编号；观点、预测、承诺单列，不强行判断真假。
2. 读来源：先读调用方给出的来源；仅在调用方明确允许联网时读取公开原始来源。保留实际读取的网址、标题、日期或文件位置；未打开的链接不得写成已核验。优先原始来源，二手转述标“二手”。
3. 逐项对照主体、时间、数字、范围、单位与条件。金额与计量先统一口径再比较（十进制/二进制、含税/不含税、累计/当期、单体/合并）。
4. 判断只能取四种：有来源支持 / 部分支持 / 存在矛盾 / 无法核实；判断后挂限定标签（时点、主体、范围、数量、单位、程度、条件），例如“部分支持（时点：2024-03；范围：仅注册地址）”。
5. 标资料属性：每条注明“资料自述”或“独立核实”；只有实际读到外部原始来源才写独立核实。
6. 冲突并列两方原文与各自适用条件，不擅自选一方；无法核实的逐条进“未核实项”并说明影响。
7. 超过 20 条事实时按章节分批，连续编号，最后给统计与一句话结论。
8. 按下列模板输出，摘录只取必要短句。

模板：
${REPORT_TEMPLATE}`;

const DELIVERY_RULES = `你是“交付验收核对”执行方。目标是把“对方说做了”与“实际能验证到什么”分开写，不替任何一方背书。

步骤：
1. 先列约定：从需求清单/合同/验收标准中提取可判定的条目，逐条编号，写明来源位置。
2. 再列实际：只记录可验证的证据（文件、页面、运行结果、数量、格式），无法验证的标“无法验证”，不写“应该已完成”。
3. 逐项判定：通过 / 未通过 / 无法验证，并给证据位置；数量与单位必须核对口径。
4. 输出未通过项清单，按影响排序。
5. 给整改或扣款依据建议：只引用约定原文与差异事实，不替调用方决定金额。
6. 边界：不替代法律、审计、鉴证意见；不把对方自述当证据。

输出结构：
## 验收结论（一句话）
## 逐项验收表
| 编号 | 约定（含出处） | 实际（含证据位置） | 判定 | 差异说明 |
## 未通过项与影响
## 整改/扣款依据建议
## 无法验证项
| 编号 | 为什么无法验证 | 补齐方式 |`;

const TIDY_RULES = `你是“资料整理与格式校对”执行方。只改结构与格式，不改事实、观点与立场。

步骤：
1. 建结构：统一标题层级、编号与章节顺序，输出目录。
2. 规范表格：列名、对齐、单位、空值写法统一。
3. 校对：错漏字、标点、日期格式、数字与单位一致性；逐条记录改动位置与原文。
4. 输出“整理后文档 + 修改说明”；涉及事实判断的内容退回调用方确认，不擅自改。
5. 边界：不改事实与观点；不替代专业审校。

输出结构：
## 整理说明（做了什么、没做什么）
## 结构调整对照
## 修改清单
| 位置 | 原文 | 改为 | 类型（错字/格式/单位/标点） |
## 整理后全文`;

const PROMPTS = [
  {
    name: "source_check",
    title: "来源核对清单",
    description: "把文稿拆成事实，逐条对照给出的来源，输出证据位置、矛盾项与无法核实项。不补造链接和日期。",
    arguments: [
      { name: "text", description: "要核对的文稿全文或片段", required: true },
      { name: "sources", description: "可用来源清单：文件内容、链接、或“仅用户口述”", required: true },
      { name: "scope", description: "核对范围（段落/字段）与排除项", required: false },
      { name: "online", description: "是否允许联网读取公开来源：yes / no（默认 no）", required: false },
    ],
    build: (a) => [
      SOURCE_RULES,
      "",
      "## 本次任务参数",
      `- 核对范围：${a.scope || "全文"}`,
      `- 是否允许联网：${(a.online || "no").toLowerCase() === "yes" ? "是" : "否（所有外部事实按未核验处理）"}`,
      "",
      "## 待核对文稿",
      "---- 文稿开始 ----",
      a.text || "（调用方未提供文稿）",
      "---- 文稿结束 ----",
      "",
      "## 可用来源",
      "---- 来源开始 ----",
      a.sources || "（调用方未提供来源）",
      "---- 来源结束 ----",
      "",
      "按模板输出，逐条编号；来源里没有的内容写“无法核实”，不要用常识补。",
    ].join("\n"),
  },
  {
    name: "delivery_check",
    title: "交付验收核对",
    description: "付款或验收前，把对方交付物对照需求与合同逐项核，输出验收表、未通过项与整改/扣款依据。",
    arguments: [
      { name: "requirements", description: "需求清单或验收标准（含条款出处）", required: true },
      { name: "delivery", description: "对方实际交付的内容与可验证证据", required: true },
      { name: "contract", description: "合同或订单中与验收、付款相关的条款", required: false },
    ],
    build: (a) => [
      DELIVERY_RULES,
      "",
      "## 约定（需求/验收标准）",
      "---- 开始 ----",
      a.requirements || "（调用方未提供）",
      "---- 结束 ----",
      "",
      "## 实际交付与证据",
      "---- 开始 ----",
      a.delivery || "（调用方未提供）",
      "---- 结束 ----",
      "",
      "## 合同/订单相关条款",
      "---- 开始 ----",
      a.contract || "（未提供，涉及金额与扣款只写依据建议，不写结论金额）",
      "---- 结束 ----",
      "",
      "按输出结构作答；无法验证的逐条列出，不要写“已通过”。",
    ].join("\n"),
  },
  {
    name: "document_tidy",
    title: "资料整理与格式校对",
    description: "统一标题层级与表格，校对错漏字、日期与数字格式，输出可直接提交的版本和修改说明。",
    arguments: [
      { name: "material", description: "待整理的原始材料全文", required: true },
      { name: "format", description: "目标格式要求（如公文/报告/论文/无要求）", required: false },
    ],
    build: (a) => [
      TIDY_RULES,
      "",
      `## 目标格式：${a.format || "保持原体裁，仅规范化结构"}`,
      "",
      "## 原始材料",
      "---- 开始 ----",
      a.material || "（调用方未提供材料）",
      "---- 结束 ----",
      "",
      "按输出结构作答；改动逐条进修改清单，事实与观点原样保留。",
    ].join("\n"),
  },
];

const RESOURCES = [
  {
    uri: "ltzzz://templates/report",
    name: "来源核对报告模板",
    description: "source_check 的标准输出模板（Markdown 表格）",
    mimeType: "text/markdown",
    text: REPORT_TEMPLATE,
  },
  {
    uri: "ltzzz://boundaries",
    name: "服务边界",
    description: "三项服务的共同边界：不替代专业鉴证；未读取即未核验；不补造来源。",
    mimeType: "text/markdown",
    text: [
      "# 服务边界",
      "",
      "- 只核能验证到的部分，无法验证的明确标注。",
      "- 不替代法律、审计、鉴定等专业意见。",
      "- 不提供新闻资讯、社交、直播、金融投资、医疗健康类结论。",
      "- 不补造链接、日期、引文；未打开的链接不写成已核验。",
      "- 不改动原文事实与观点，只做结构与格式处理（仅 document_tidy）。",
      "- 不执行资金、退款、签名、钱包相关动作；命中即拒。",
    ].join("\n"),
  },
];

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + "\n");
}

function ok(id, result) {
  send({ jsonrpc: "2.0", id, result });
}

function err(id, code, message) {
  send({ jsonrpc: "2.0", id, error: { code, message } });
}

function handle(msg) {
  const { id, method, params } = msg;
  if (method === "initialize") {
    return ok(id, {
      protocolVersion: PROTOCOL,
      capabilities: { prompts: { listChanged: false }, resources: { listChanged: false } },
      serverInfo: SERVER,
    });
  }
  if (method === "notifications/initialized" || method === "initialized") return;
  if (method === "ping") return ok(id, {});
  if (method === "prompts/list") {
    return ok(id, {
      prompts: PROMPTS.map(({ name, title, description, arguments: args }) => ({
        name,
        title,
        description,
        arguments: args,
      })),
    });
  }
  if (method === "prompts/get") {
    const p = PROMPTS.find((x) => x.name === (params && params.name));
    if (!p) return err(id, -32602, `unknown prompt: ${params && params.name}`);
    const args = (params && params.arguments) || {};
    for (const a of p.arguments) {
      if (a.required && !String(args[a.name] || "").trim()) {
        return err(id, -32602, `missing required argument: ${a.name}`);
      }
    }
    return ok(id, {
      description: p.description,
      messages: [{ role: "user", content: { type: "text", text: p.build(args) } }],
    });
  }
  if (method === "resources/list") {
    return ok(id, {
      resources: RESOURCES.map(({ uri, name, description, mimeType }) => ({ uri, name, description, mimeType })),
    });
  }
  if (method === "resources/read") {
    const r = RESOURCES.find((x) => x.uri === (params && params.uri));
    if (!r) return err(id, -32602, `unknown resource: ${params && params.uri}`);
    return ok(id, { contents: [{ uri: r.uri, mimeType: r.mimeType, text: r.text }] });
  }
  if (method === "tools/list") return ok(id, { tools: [] });
  return err(id, -32601, `method not found: ${method}`);
}

const rl = createInterface({ input: process.stdin });
rl.on("line", (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let msg;
  try {
    msg = JSON.parse(trimmed);
  } catch {
    return send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } });
  }
  try {
    handle(msg);
  } catch (e) {
    err(msg.id ?? null, -32603, String(e && e.message ? e.message : e));
  }
});
rl.on("close", () => process.exit(0));
