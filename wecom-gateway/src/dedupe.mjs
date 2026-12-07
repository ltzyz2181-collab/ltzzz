// 全量消息幂等：同一 msgid 只处理一次（命令和任务都覆盖）。
// append-only JSONL，重启后可恢复。

import { appendFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';

export class MessageDeduper {
  constructor(dataDir) {
    this.dir = dataDir;
    this.file = path.join(dataDir, 'seen-msgids.jsonl');
    this.seen = new Set();
    this.loaded = false;
  }

  async load() {
    if (this.loaded) return this;
    await mkdir(this.dir, { recursive: true });
    try {
      const raw = await readFile(this.file, 'utf8');
      for (const line of raw.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const item = JSON.parse(trimmed);
          if (item && item.msgid) this.seen.add(String(item.msgid));
        } catch {
          // 跳过坏行，继续恢复
        }
      }
    } catch {
      // 首次运行
    }
    this.loaded = true;
    return this;
  }

  async checkAndMark(msgid, detail = {}) {
    await this.load();
    const key = String(msgid || '');
    if (!key) return { duplicate: false, marked: false };
    if (this.seen.has(key)) return { duplicate: true, marked: false };
    this.seen.add(key);
    await appendFile(this.file, JSON.stringify({ msgid: key, at: new Date().toISOString(), ...detail }) + '\n', 'utf8');
    return { duplicate: false, marked: true };
  }

  size() {
    return this.seen.size;
  }
}
