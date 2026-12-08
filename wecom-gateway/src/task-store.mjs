// 任务存储：append-only JSONL + 内存索引。
// 任务七态：received → routed → running → blocked → done / failed / cancelled
// 同一 msgid 只建一次任务，重复消息返回已有任务（幂等）。

import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const TASK_STATES = Object.freeze([
  'received',
  'routed',
  'running',
  'blocked',
  'done',
  'failed',
  'cancelled'
]);

const TERMINAL_STATES = new Set(['done', 'failed', 'cancelled']);

export function isValidState(state) {
  return TASK_STATES.includes(state);
}

function dateKey(date = new Date()) {
  return `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(
    date.getDate()
  ).padStart(2, '0')}`;
}

function taskIdFor(seq, date = new Date()) {
  return `LTZ-${dateKey(date)}-${String(seq).padStart(4, '0')}`;
}

export class TaskStore {
  constructor(dataDir) {
    this.dir = dataDir;
    this.tasksFile = path.join(dataDir, 'tasks.jsonl');
    this.stateFile = path.join(dataDir, 'task-state.json');
    this.tasks = new Map();
    this.byMsgid = new Map();
    this.seq = 0;
    this.seqDate = dateKey();
    this.loaded = false;
  }

  async load() {
    if (this.loaded) return this;
    await mkdir(this.dir, { recursive: true });
    try {
      const stateRaw = await readFile(this.stateFile, 'utf8');
      const state = JSON.parse(stateRaw);
      if (state && Number.isInteger(state.seq) && state.seq >= 0) {
        this.seq = state.seq;
        this.seqDate = String(state.date || this.seqDate);
      }
    } catch {
      // 首次运行没有状态文件
    }

    try {
      const raw = await readFile(this.tasksFile, 'utf8');
      for (const line of raw.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        let event;
        try {
          event = JSON.parse(trimmed);
        } catch {
          continue;
        }
        this.applyEvent(event);
      }
    } catch {
      // 首次运行没有任务文件
    }

    this.loaded = true;
    return this;
  }

  applyEvent(event) {
    if (!event || !event.task_id || !event.type) return;
    if (event.type === 'created') {
      const task = {
        id: event.task_id,
        msgid: event.msgid,
        userid: event.userid,
        chattype: event.chattype,
        chatid: event.chatid || '',
        text: event.text || '',
        seat: event.seat || '',
        state: 'received',
        createdAt: event.at || new Date().toISOString(),
        updatedAt: event.at || new Date().toISOString(),
        history: [{ state: 'received', at: event.at, note: 'created' }]
      };
      this.tasks.set(task.id, task);
      if (task.msgid) this.byMsgid.set(task.msgid, task.id);
      return;
    }
    const task = this.tasks.get(event.task_id);
    if (!task) return;
    if (event.type === 'transition') {
      task.state = event.state;
      task.updatedAt = event.at || task.updatedAt;
      task.history.push({ state: event.state, at: event.at, note: event.note || '' });
      return;
    }
    if (event.type === 'note') {
      task.updatedAt = event.at || task.updatedAt;
      task.history.push({ state: task.state, at: event.at, note: event.note || '' });
    }
  }

  async append(event) {
    await mkdir(this.dir, { recursive: true });
    await appendFile(this.tasksFile, JSON.stringify(event) + '\n', 'utf8');
    this.applyEvent(event);
  }

  async saveSeq() {
    await writeFile(this.stateFile, JSON.stringify({ date: this.seqDate, seq: this.seq }), 'utf8');
  }

  nextId(now = new Date()) {
    const today = dateKey(now);
    if (today !== this.seqDate) {
      this.seqDate = today;
      this.seq = 0;
    }
    this.seq += 1;
    return taskIdFor(this.seq, now);
  }

  get(id) {
    return this.tasks.get(id) || null;
  }

  getByMsgid(msgid) {
    if (!msgid) return null;
    const id = this.byMsgid.get(msgid);
    return id ? this.tasks.get(id) : null;
  }

  recent(limit = 5) {
    return [...this.tasks.values()]
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
      .slice(0, Math.max(1, limit));
  }

  counts() {
    const out = Object.fromEntries(TASK_STATES.map((s) => [s, 0]));
    for (const task of this.tasks.values()) out[task.state] = (out[task.state] || 0) + 1;
    return out;
  }

  isTerminal(id) {
    const task = this.get(id);
    return Boolean(task && TERMINAL_STATES.has(task.state));
  }

  async create({ msgid, userid, chattype, chatid = '', text = '', seat = '' }, now = new Date()) {
    await this.load();
    const existing = this.getByMsgid(msgid);
    if (existing) return { task: existing, duplicate: true };

    const id = this.nextId(now);
    const at = now.toISOString();
    const event = {
      type: 'created',
      task_id: id,
      msgid,
      userid,
      chattype,
      chatid,
      text,
      seat,
      at
    };
    await this.append(event);
    await this.saveSeq();
    return { task: this.get(id), duplicate: false };
  }

  async transition(id, state, note = '', now = new Date()) {
    await this.load();
    if (!isValidState(state)) throw new Error(`非法任务状态：${state}`);
    const task = this.get(id);
    if (!task) throw new Error(`任务不存在：${id}`);
    const at = now.toISOString();
    await this.append({ type: 'transition', task_id: id, state, note, at });
    return this.get(id);
  }

  async note(id, note, now = new Date()) {
    await this.load();
    const task = this.get(id);
    if (!task) throw new Error(`任务不存在：${id}`);
    await this.append({ type: 'note', task_id: id, note, at: now.toISOString() });
    return this.get(id);
  }
}
