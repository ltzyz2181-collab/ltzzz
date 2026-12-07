import test from 'node:test';
import assert from 'node:assert/strict';
import {probeLinearChannel, summarizeLinearBoard, SCHEMA} from '../lib/patrol-linear-health.mjs';

const BOARD = {
  data: {
    viewer: {name: '李天柱', email: 'ltzyz2181@gmail.com'},
    organization: {name: 'LTZZZ', urlKey: 'ltzzz'},
    issues: {
      pageInfo: {hasNextPage: false},
      nodes: [{
        identifier: 'LTZ-5',
        title: '微信小程序沙箱路由与真实回调验收',
        priority: 2,
        updatedAt: '2026-11-10T09:00:00.000Z',
        url: 'https://linear.app/ltzzz/issue/LTZ-5',
        state: {name: 'In Progress', type: 'started'},
        comments: {nodes: [{id: 'c-1', body: 'comment body', createdAt: '2026-11-10T09:01:00.000Z'}]},
      }],
    },
  },
};

test('missing key returns a structured health failure without making a request', async () => {
  let calls = 0;
  const record = await probeLinearChannel({key: '', fetcher: async () => { calls++; return Response.json(BOARD); }});
  assert.equal(record.schema, SCHEMA);
  assert.equal(record.channel, 'linear');
  assert.equal(record.ok, false);
  assert.equal(record.status, 'missing_key');
  assert.equal(record.http, null);
  assert.equal(record.writes_performed, false);
  assert.equal(calls, 0);
});

test('a healthy read reports identity, count and hash but never the key', async () => {
  let seen = null;
  const secret = 'lin_api_should_not_leak';
  const record = await probeLinearChannel({
    key: secret,
    fetcher: async (url, options) => {
      seen = {url, options};
      return Response.json(BOARD);
    },
  });
  assert.equal(seen.options.headers.Authorization, secret);
  assert.ok(seen.options.signal, 'the read must carry a timeout');
  assert.equal(JSON.stringify(seen.options).includes('mutation'), false, 'the channel probe must stay read-only');
  assert.equal(record.ok, true);
  assert.equal(record.status, 'ok');
  assert.equal(record.http, 200);
  assert.equal(record.viewer_name, '李天柱');
  assert.equal(record.organization.url_key, 'ltzzz');
  assert.equal(record.issue_count, 1);
  assert.match(record.response_sha256, /^[0-9a-f]{64}$/);
  assert.equal(record.writes_performed, false);
  assert.equal(JSON.stringify(record).includes(secret), false, 'the health record must not serialize the key');
});

test('401 and GraphQL errors are distinct failures, not an empty board', async () => {
  const unauthorized = await probeLinearChannel({
    key: 'lin_api_bad',
    fetcher: async () => new Response('Authentication required', {status: 401}),
  });
  assert.equal(unauthorized.ok, false);
  assert.equal(unauthorized.status, 'unauthorized');
  assert.equal(unauthorized.http, 401);

  const graphql = await probeLinearChannel({
    key: 'lin_api_bad',
    fetcher: async () => Response.json({errors: [{message: 'Argument orderBy is invalid'}]}, {status: 200}),
  });
  assert.equal(graphql.ok, false);
  assert.equal(graphql.status, 'graphql_error');
  assert.equal(graphql.http, 200);
  assert.deepEqual(graphql.graphql_errors, ['Argument orderBy is invalid']);
});

test('a thrown network error is recorded as network_error and still stays read-only', async () => {
  const record = await probeLinearChannel({
    key: 'lin_api_fixture',
    fetcher: async () => { throw new Error('ECONNRESET'); },
  });
  assert.equal(record.ok, false);
  assert.equal(record.status, 'network_error');
  assert.equal(record.error, 'ECONNRESET');
  assert.equal(record.writes_performed, false);
});

test('summarize rejects a non-ok board and never promotes it to ok', () => {
  const record = summarizeLinearBoard({ok: false, http: 500, error: 'linear_graphql_failed', graphql_errors: ['boom']});
  assert.equal(record.ok, false);
  assert.equal(record.status, 'graphql_error');
  assert.equal(record.writes_performed, false);
});
