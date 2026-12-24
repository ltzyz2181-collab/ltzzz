import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { UpdateDeduper } from '../src/dedupe.mjs';

describe('UpdateDeduper', () => {
  let dir;
  before(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'tg-dedupe-'));
  });

  it('marks once', async () => {
    const d = new UpdateDeduper(dir);
    const a = await d.checkAndMark('upd:1');
    const b = await d.checkAndMark('upd:1');
    assert.equal(a.duplicate, false);
    assert.equal(b.duplicate, true);
  });

  it('survives reload', async () => {
    const d2 = new UpdateDeduper(dir);
    const c = await d2.checkAndMark('upd:1');
    assert.equal(c.duplicate, true);
  });
});
