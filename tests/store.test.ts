import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase } from '../src/main/db';
import { EventStore } from '../src/main/eventStore';
import { AppLogger, RateLimiter } from '../src/main/appLogger';
import { EventCollector } from '../src/main/eventCollector';
import { RingBuffer, selectWindow } from '../src/main/ringBuffer';
import type { MetricSample, SensorValue } from '../src/shared/types';
import type { ParsedEvent } from '../src/main/parseEvents';

const ok = (v: number): SensorValue => ({ status: 'ok', value: v });
const na: SensorValue = { status: 'unavailable', value: null };
const sample = (ts: number, cpu = 10): MetricSample => ({
  ts, cpuLoad: ok(cpu), cpuSpeedGhz: ok(2.5), ramUsedPct: ok(50), ramUsedBytes: 1, ramTotalBytes: 2, gpuLoad: na, gpuTemp: na, cpuTemp: na, diskUsedPct: ok(40),
});
const ev = (o: Partial<ParsedEvent> = {}): ParsedEvent => ({
  uid: 'u1', ts: 1_000_000, channel: 'Application', provider: 'Application Error', eventId: 1000, level: 'error',
  kind: 'app-crash', processName: 'game.exe', errorCode: 'c0000005', message: 'crashed', ...o,
});

const tmp: string[] = [];
afterEach(() => { for (const d of tmp.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

describe('EventStore', () => {
  it('does not insert the same event twice', () => {
    const store = new EventStore(openDatabase(':memory:'));
    const a = store.insert(ev(), 'windows');
    const b = store.insert(ev(), 'windows');
    expect(a.isNew).toBe(true);
    expect(b.isNew).toBe(false);
    expect(b.id).toBe(a.id);
    expect(store.list()).toHaveLength(1);
  });

  it('filters and searches (including SQL wildcard characters literally)', () => {
    const store = new EventStore(openDatabase(':memory:'));
    store.insert(ev({ uid: 'a', processName: 'game.exe' }), 'windows');
    store.insert(ev({ uid: 'b', processName: 'other.exe', kind: 'app-hang', level: 'warning', message: '100% cpu' }), 'windows');
    store.insert(ev({ uid: 'c', channel: 'PCCompanion', processName: 'PC Companion', kind: 'other' }), 'app');
    expect(store.list({ search: 'game' })).toHaveLength(1);
    expect(store.list({ kind: 'app-hang' })).toHaveLength(1);
    expect(store.list({ origin: 'app' })).toHaveLength(1);
    expect(store.list({ level: 'warning' })).toHaveLength(1);
    expect(store.list({ search: '100%' })).toHaveLength(1);
    expect(store.list({ search: '%' })).toHaveLength(1); // only the message containing a literal %
  });

  it('keeps events and snapshots after the database is reopened', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pcc-'));
    tmp.push(dir);
    const file = path.join(dir, 'x.db');
    const db1 = openDatabase(file);
    const s1 = new EventStore(db1);
    const { id } = s1.insert(ev(), 'windows');
    s1.saveSnapshot(id, [sample(1_000_000)], []);
    s1.setMeta('cursor:Application', '123');
    db1.close();
    const db2 = openDatabase(file);
    const s2 = new EventStore(db2);
    expect(s2.list()).toHaveLength(1);
    expect(s2.getSnapshot(id)?.samples).toHaveLength(1);
    expect(s2.getMeta('cursor:Application')).toBe('123');
    expect(s2.insert(ev(), 'windows').isNew).toBe(false);
    db2.close();
  });

  it('clearAll removes everything', () => {
    const store = new EventStore(openDatabase(':memory:'));
    const { id } = store.insert(ev(), 'windows');
    store.saveSnapshot(id, [sample(1)], []);
    store.addStep(id, 'try x');
    store.clearAll();
    expect(store.list()).toHaveLength(0);
    expect(store.getSnapshot(id)).toBeNull();
    expect(store.listSteps(id)).toHaveLength(0);
  });

  it('tracks steps', () => {
    const store = new EventStore(openDatabase(':memory:'));
    const st = store.addStep(null, 'reseat RAM');
    store.updateStep(st.id, 'no-change', 'n');
    expect(store.listSteps(null)[0]).toMatchObject({ title: 'reseat RAM', result: 'no-change' });
  });

  it('persists separate chat histories by selected event and clears them with app data', () => {
    const store = new EventStore(openDatabase(':memory:'));
    const { id } = store.insert(ev(), 'windows');
    store.addChatMessage(id, { role: 'user', content: 'Why did this crash?' });
    store.addChatMessage(id, { role: 'assistant', content: 'The log reports a crash.', demo: true });
    store.addChatMessage(null, { role: 'user', content: 'My PC is slow.' });
    expect(store.listChatMessages(id)).toEqual([
      { role: 'user', content: 'Why did this crash?' },
      { role: 'assistant', content: 'The log reports a crash.', demo: true },
    ]);
    expect(store.listChatMessages(null)).toEqual([{ role: 'user', content: 'My PC is slow.' }]);
    store.clearAll();
    expect(store.listChatMessages(null)).toEqual([]);
  });
});

describe('RingBuffer / selectWindow', () => {
  it('keeps only the configured time window', () => {
    const rb = new RingBuffer(60_000);
    for (let t = 0; t <= 200_000; t += 2000) rb.push(sample(t));
    const all = rb.all();
    expect(all[0].ts).toBeGreaterThanOrEqual(140_000);
    expect(all[all.length - 1].ts).toBe(200_000);
  });
  it('selects samples around an event and never invents data', () => {
    const all = [sample(0), sample(50_000), sample(100_000), sample(200_000)];
    expect(selectWindow(all, 100_000).map((s) => s.ts)).toEqual([50_000, 100_000]);
    expect(selectWindow(all, 900_000)).toEqual([]);
  });
});

describe('RateLimiter', () => {
  it('suppresses duplicates and enforces an hourly cap', () => {
    const rl = new RateLimiter(1000, 3);
    expect(rl.allow('a', 0)).toBe(true);
    expect(rl.allow('a', 500)).toBe(false);
    expect(rl.allow('a', 1500)).toBe(true);
    expect(rl.allow('b', 1600)).toBe(true);
    expect(rl.allow('c', 1700)).toBe(false); // cap of 3 within the hour
  });
});

describe('EventCollector', () => {
  const rawCrash = (record: number, ts: number) => ({
    RecordId: record, TimeMs: ts, LogName: 'Application', Provider: 'Application Error', Id: 1000, Level: 2, Message: 'crash', Props: ['game.exe', '', '', '', '', '', 'c0000005'],
  });
  const make = (runner: (c: string, s: number) => Promise<string>, samples: MetricSample[] = []) => {
    const store = new EventStore(openDatabase(':memory:'));
    const logger = new AppLogger(store, () => undefined);
    const collector = new EventCollector(store, () => samples, logger, () => undefined, runner as never);
    return { store, collector };
  };

  it('is incremental and does not duplicate events across scans', async () => {
    const calls: number[] = [];
    const t0 = Date.now() - 60_000;
    const { store, collector } = make(async (channel, since) => {
      if (channel === 'Application') { calls.push(since); return JSON.stringify([rawCrash(1, t0), rawCrash(2, t0 + 1000)]); }
      return '[]';
    });
    await collector.scanNow();
    await collector.scanNow();
    expect(store.list({ origin: 'windows' })).toHaveLength(2);
    expect(calls[1]).toBeGreaterThan(calls[0]); // second scan starts from the saved cursor, not the 7-day lookback
  });

  it('stores a metric snapshot only when samples exist near the event', async () => {
    const now = 10_000_000;
    const { store, collector } = make(async (c) => (c === 'Application' ? JSON.stringify([rawCrash(1, now), rawCrash(2, now + 1000), rawCrash(3, 1_000)]) : '[]'),
      [sample(now - 30_000), sample(now - 2000), sample(now + 4000)]);
    await collector.scanNow();
    const events = store.list({ origin: 'windows' });
    const withSnap = events.find((e) => e.ts === now)!;
    const without = events.find((e) => e.ts === 1_000)!;
    expect(store.getSnapshot(withSnap.id)?.samples).toHaveLength(3);
    expect(store.getSnapshot(without.id)).toBeNull();
    expect(store.getSnapshot(withSnap.id)?.relatedEventIds).toEqual([events.find((e) => e.ts === now + 1000)!.id]);
  });

  it('survives access denied and runner failures without throwing', async () => {
    const denied = make(async () => '{"error":"denied"}');
    expect((await denied.collector.scanNow()).state).toBe('denied');
    const broken = make(async () => { throw new Error('powershell missing'); });
    const st = await broken.collector.scanNow();
    expect(st.state).toBe('error');
    // The failure is recorded as an app event, not a Windows one, and repeating it does not flood the log.
    await broken.collector.scanNow();
    expect(broken.store.list({ origin: 'app' }).length).toBe(1);
    expect(broken.store.list({ origin: 'windows' })).toHaveLength(0);
  });
});

