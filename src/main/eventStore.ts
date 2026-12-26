import type { DatabaseSync } from 'node:sqlite';
import type {
  ChatMessage, EventFilter, EventKind, EventOrigin, EventSnapshot, MetricSample, PcEvent, Severity, TroubleshootStep,
} from '../shared/types';
import type { ParsedEvent } from './parseEvents';

type Row = Record<string, unknown>;

function toEvent(r: Row): PcEvent {
  return {
    id: Number(r.id), uid: String(r.uid), origin: r.origin as EventOrigin, ts: Number(r.ts),
    channel: String(r.channel), provider: String(r.provider),
    eventId: r.event_id === null ? null : Number(r.event_id),
    level: r.level as Severity, kind: r.kind as EventKind,
    processName: (r.process_name as string | null) ?? null,
    errorCode: (r.error_code as string | null) ?? null,
    message: String(r.message), reviewed: Number(r.reviewed) === 1,
    hasSnapshot: r.has_snapshot !== undefined ? Number(r.has_snapshot) === 1 : false,
  };
}

export class EventStore {
  constructor(private readonly db: DatabaseSync) {}

  /** Insert if not seen before (dedup by uid). Returns the row id and whether it is new. */
  insert(e: ParsedEvent, origin: EventOrigin): { id: number; isNew: boolean } {
    const res = this.db.prepare(
      `INSERT OR IGNORE INTO events (uid, origin, ts, channel, provider, event_id, level, kind, process_name, error_code, message)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(e.uid, origin, e.ts, e.channel, e.provider, e.eventId, e.level, e.kind, e.processName, e.errorCode, e.message);
    if (Number(res.changes) > 0) return { id: Number(res.lastInsertRowid), isNew: true };
    const row = this.db.prepare('SELECT id FROM events WHERE uid = ?').get(e.uid) as Row;
    return { id: Number(row.id), isNew: false };
  }

  list(f: EventFilter = {}): PcEvent[] {
    const where: string[] = [];
    const args: (string | number)[] = [];
    if (f.origin && f.origin !== 'all') { where.push('e.origin = ?'); args.push(f.origin); }
    if (f.kind && f.kind !== 'all') { where.push('e.kind = ?'); args.push(f.kind); }
    if (f.level && f.level !== 'all') { where.push('e.level = ?'); args.push(f.level); }
    if (f.onlyUnreviewed) where.push('e.reviewed = 0');
    if (f.search && f.search.trim()) {
      const like = `%${f.search.trim().replace(/[%_]/g, (m) => '\\' + m)}%`;
      where.push(`(e.message LIKE ? ESCAPE '\\' OR e.process_name LIKE ? ESCAPE '\\' OR e.provider LIKE ? ESCAPE '\\' OR e.error_code LIKE ? ESCAPE '\\' OR CAST(e.event_id AS TEXT) LIKE ? ESCAPE '\\')`);
      args.push(like, like, like, like, like);
    }
    const limit = Math.min(Math.max(f.limit ?? 300, 1), 1000);
    const sql = `SELECT e.*, (SELECT COUNT(1) FROM snapshots s WHERE s.event_id = e.id) AS has_snapshot
                 FROM events e ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
                 ORDER BY e.ts DESC LIMIT ${limit}`;
    return (this.db.prepare(sql).all(...args) as Row[]).map(toEvent);
  }

  get(id: number): PcEvent | null {
    const r = this.db.prepare(
      `SELECT e.*, (SELECT COUNT(1) FROM snapshots s WHERE s.event_id = e.id) AS has_snapshot FROM events e WHERE e.id = ?`,
    ).get(id) as Row | undefined;
    return r ? toEvent(r) : null;
  }

  /** Events within +/- windowMs of a timestamp, excluding the event itself. */
  around(ts: number, windowMs: number, excludeId: number): PcEvent[] {
    const rows = this.db.prepare(
      `SELECT e.*, 0 AS has_snapshot FROM events e WHERE e.ts BETWEEN ? AND ? AND e.id != ? ORDER BY e.ts`,
    ).all(ts - windowMs, ts + windowMs, excludeId) as Row[];
    return rows.map(toEvent);
  }

  markReviewed(id: number, reviewed: boolean): void {
    this.db.prepare('UPDATE events SET reviewed = ? WHERE id = ?').run(reviewed ? 1 : 0, id);
  }

  saveSnapshot(eventId: number, samples: MetricSample[], relatedEventIds: number[]): void {
    this.db.prepare(
      `INSERT OR REPLACE INTO snapshots (event_id, captured_at, samples_json, related_json) VALUES (?, ?, ?, ?)`,
    ).run(eventId, Date.now(), JSON.stringify(samples), JSON.stringify(relatedEventIds));
  }

  getSnapshot(eventId: number): EventSnapshot | null {
    const r = this.db.prepare('SELECT * FROM snapshots WHERE event_id = ?').get(eventId) as Row | undefined;
    if (!r) return null;
    return {
      eventId, capturedAt: Number(r.captured_at),
      samples: JSON.parse(String(r.samples_json)) as MetricSample[],
      relatedEventIds: JSON.parse(String(r.related_json)) as number[],
    };
  }

  getMeta(key: string): string | null {
    const r = this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as Row | undefined;
    return r ? String(r.value) : null;
  }
  setMeta(key: string, value: string): void {
    this.db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
  }

  listSteps(eventId: number | null): TroubleshootStep[] {
    const rows = (eventId === null
      ? this.db.prepare('SELECT * FROM steps WHERE event_id IS NULL ORDER BY ts DESC').all()
      : this.db.prepare('SELECT * FROM steps WHERE event_id = ? ORDER BY ts DESC').all(eventId)) as Row[];
    return rows.map((r) => ({
      id: Number(r.id), eventId: r.event_id === null ? null : Number(r.event_id), title: String(r.title),
      result: r.result as TroubleshootStep['result'], note: String(r.note), ts: Number(r.ts),
    }));
  }

  listChatMessages(eventId: number | null): ChatMessage[] {
    const rows = (eventId === null
      ? this.db.prepare('SELECT role, content, demo, source FROM chat_messages WHERE event_id IS NULL ORDER BY id DESC LIMIT 500').all()
      : this.db.prepare('SELECT role, content, demo, source FROM chat_messages WHERE event_id = ? ORDER BY id DESC LIMIT 500').all(eventId)) as Row[];
    return rows.reverse().map((r) => ({
      role: r.role as ChatMessage['role'], content: String(r.content), ...(Number(r.demo) === 1 ? { demo: true } : {}), ...(r.source ? { source: String(r.source) as ChatMessage['source'] } : {}),
    }));
  }

  addChatMessage(eventId: number | null, message: ChatMessage): void {
    this.db.prepare('INSERT INTO chat_messages (event_id, role, content, demo, source, ts) VALUES (?, ?, ?, ?, ?, ?)')
      .run(eventId, message.role, message.content, message.demo ? 1 : 0, message.source ?? null, Date.now());
    if (eventId === null) {
      this.db.prepare('DELETE FROM chat_messages WHERE event_id IS NULL AND id NOT IN (SELECT id FROM chat_messages WHERE event_id IS NULL ORDER BY id DESC LIMIT 500)').run();
    } else {
      this.db.prepare('DELETE FROM chat_messages WHERE event_id = ? AND id NOT IN (SELECT id FROM chat_messages WHERE event_id = ? ORDER BY id DESC LIMIT 500)').run(eventId, eventId);
    }
  }
  addStep(eventId: number | null, title: string): TroubleshootStep {
    const ts = Date.now();
    const res = this.db.prepare('INSERT INTO steps (event_id, title, ts) VALUES (?, ?, ?)').run(eventId, title, ts);
    return { id: Number(res.lastInsertRowid), eventId, title, result: 'pending', note: '', ts };
  }
  updateStep(id: number, result: TroubleshootStep['result'], note: string): void {
    this.db.prepare('UPDATE steps SET result = ?, note = ? WHERE id = ?').run(result, note, id);
  }
  clearSteps(eventId: number | null): void {
    if (eventId === null) {
      this.db.prepare('DELETE FROM steps WHERE event_id IS NULL').run();
    } else {
      this.db.prepare('DELETE FROM steps WHERE event_id = ?').run(eventId);
    }
  }

  clearAll(): void {
    this.db.exec('DELETE FROM snapshots; DELETE FROM steps; DELETE FROM chat_messages; DELETE FROM events; DELETE FROM meta;');
  }
}
