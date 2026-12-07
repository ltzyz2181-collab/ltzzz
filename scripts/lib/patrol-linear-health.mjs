import {readLinearBoard} from './linear-read.mjs';

export const SCHEMA = 'ltzzz.patrol-linear-health.v1';

function nowIso(clock) {
  return new Date(clock()).toISOString();
}

/**
 * 只读巡检通道的健康摘要。
 * 失败也要返回可判别的 status，不能把 401 / 缺 key / GraphQL 错误伪装成空看板。
 * 返回体不含凭据、不含评论全文。
 */
export function summarizeLinearBoard(board, {clock = Date.now} = {}) {
  if (!board || board.ok !== true) {
    const http = board?.http ?? null;
    let status = 'read_failed';
    if (http === 401 || http === 403) status = 'unauthorized';
    else if (board?.error === 'linear_graphql_failed') status = 'graphql_error';
    return {
      schema: SCHEMA,
      channel: 'linear',
      ok: false,
      status,
      http,
      error: board?.error ?? 'linear_read_failed',
      graphql_errors: board?.graphql_errors ?? null,
      viewer_name: board?.viewer?.name ?? null,
      organization: board?.organization ?? null,
      issue_count: null,
      has_next_page: null,
      response_sha256: null,
      read_at_utc: board?.read_at_utc ?? nowIso(clock),
      writes_performed: false,
    };
  }

  return {
    schema: SCHEMA,
    channel: 'linear',
    ok: true,
    status: 'ok',
    http: board.http ?? null,
    error: null,
    graphql_errors: null,
    viewer_name: board.viewer?.name ?? null,
    organization: board.organization ?? null,
    issue_count: board.issue_count ?? null,
    has_next_page: board.has_next_page ?? null,
    response_sha256: board.response_sha256 ?? null,
    read_at_utc: board.read_at_utc ?? nowIso(clock),
    writes_performed: false,
  };
}

/**
 * 读一次 Linear 看板并压缩成巡检健康记录。
 * 只发 BOARD_QUERY，不存在 mutation；缺 key 时不发请求。
 */
export async function probeLinearChannel({
  key,
  fetcher = fetch,
  clock = Date.now,
} = {}) {
  if (typeof key !== 'string' || !key.trim()) {
    return {
      schema: SCHEMA,
      channel: 'linear',
      ok: false,
      status: 'missing_key',
      http: null,
      error: 'linear_key_not_configured',
      graphql_errors: null,
      viewer_name: null,
      organization: null,
      issue_count: null,
      has_next_page: null,
      response_sha256: null,
      read_at_utc: nowIso(clock),
      writes_performed: false,
    };
  }

  try {
    const board = await readLinearBoard({key, fetcher, first: 100, clock});
    return summarizeLinearBoard(board, {clock});
  } catch (e) {
    return {
      schema: SCHEMA,
      channel: 'linear',
      ok: false,
      status: 'network_error',
      http: null,
      error: String(e?.message || e).slice(0, 200),
      graphql_errors: null,
      viewer_name: null,
      organization: null,
      issue_count: null,
      has_next_page: null,
      response_sha256: null,
      read_at_utc: nowIso(clock),
      writes_performed: false,
    };
  }
}
