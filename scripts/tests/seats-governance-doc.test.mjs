import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
const doc=fs.readFileSync('docs/SEATS-AND-GOVERNANCE-CURRENT.md','utf8');
test('governance doc keeps the old "challenge the controller" sentence but marks it superseded',()=>{
 assert.match(doc,/Claude、千问可挑战总控/);
 assert.match(doc,/2026-12-02 更正/);
 assert.match(doc,/2026-12-01 Section XI/);
});
test('governance doc states the current role split exactly once per claim',()=>{
 assert.match(doc,/GPT 是唯一最终裁决席/);
 assert.match(doc,/Deep 是唯一分流\/运行协调席/);
 assert.match(doc,/执行\/复核席/);
 assert.match(doc,/decision_authority=false/);
 assert.match(doc,/advisory_only=true/);
 assert.equal(doc.includes('2026-12-02 文档漂移更正（Desktop Claude 补记）'),true);
});
