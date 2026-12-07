// 调用现有 Cloudflare Worker：POST /orchestrate
// 只读：不创建资金动作，不改任务状态；Gateway 负责记录返回摘要。

function extractSummary(payload) {
  if (!payload || typeof payload !== 'object') return '';
  const summary = payload.summary;
  if (typeof summary === 'string') return summary;
  if (summary && typeof summary.text === 'string') return summary.text;
  if (typeof payload.answer === 'string') return payload.answer;
  if (Array.isArray(payload.replies)) {
    return payload.replies
      .map((r) => {
        const name = r.agent || '?';
        if (r.ok) return `【${name}】${String(r.text || '').slice(0, 300)}`;
        return `【${name}】${r.stub ? '接口位保留' : `失败：${r.error || '未知错误'}`}`;
      })
      .join('\n\n');
  }
  return JSON.stringify(payload).slice(0, 2000);
}

export async function callOrchestrator(question, config) {
  const url = config.orchestratorUrl;
  const key = config.orchestratorKey;
  if (!url || !key) throw new Error('编排服务未配置');

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Orchestrator-Key': key
    },
    body: JSON.stringify({ question }),
    signal: AbortSignal.timeout(config.orchestratorTimeoutMs || 60_000)
  });

  const raw = await response.text();
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const detail = payload && (payload.error || payload.message);
    throw new Error(`编排服务 HTTP ${response.status}${detail ? `：${detail}` : ''}`);
  }
  if (!payload || payload.ok !== true) {
    throw new Error(`编排服务返回异常：${raw.slice(0, 300)}`);
  }

  return {
    text: extractSummary(payload),
    payload
  };
}
