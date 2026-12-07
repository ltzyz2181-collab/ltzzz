// 追加式审计日志：按天分文件，不覆盖、不改写。
// 审计四态：sent（主动发出）/ received（收到）/ processed（处理完）/ replied（回复完）。

import { appendFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

export function localDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export class AuditLog {
  constructor(dataDir) {
    this.dir = dataDir;
  }

  async write(event, detail = {}) {
    const at = new Date().toISOString();
    const day = localDateKey(new Date(at));
    const file = path.join(this.dir, `audit-${day}.jsonl`);
    await mkdir(this.dir, { recursive: true });
    const line = JSON.stringify({ at, event, ...detail });
    await appendFile(file, line + '\n', 'utf8');
    return line;
  }

  info(event, detail) {
    return this.write(event, detail).catch(() => undefined);
  }
}
