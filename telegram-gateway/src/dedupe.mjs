// update_id / message_id dedupe — append-only JSONL, survives restart.

import { appendFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';

export class UpdateDeduper {
  constructor(dataDir) {
    this.dir = dataDir;
    this.file = path.join(dataDir, 'seen-updates.jsonl');
    this.seen = new Set();
    this.loaded = false;
  }

  async load() {
    if (this.loaded) return this;
    await mkdir(this.dir, { recursive: true });
    try {
      const raw = await readFile(this.file, 'utf8');
      for (const line of raw.split('\n')) {
        const t = line.trim();
        if (!t) continue;
        try {
          const item = JSON.parse(t);
          if (item && item.key) this.seen.add(String(item.key));
        } catch {
          /* skip bad line */
        }
      }
    } catch {
      /* first run */
    }
    this.loaded = true;
    return this;
  }

  async checkAndMark(key, detail = {}) {
    await this.load();
    const k = String(key || '');
    if (!k) return { duplicate: false, marked: false };
    if (this.seen.has(k)) return { duplicate: true, marked: false };
    this.seen.add(k);
    await appendFile(
      this.file,
      JSON.stringify({ key: k, at: new Date().toISOString(), ...detail }) + '\n',
      'utf8'
    );
    return { duplicate: false, marked: true };
  }

  size() {
    return this.seen.size;
  }
}
