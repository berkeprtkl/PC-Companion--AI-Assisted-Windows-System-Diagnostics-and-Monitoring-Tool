/* Real-machine verification (not a unit test): runs the real sensors and the real Windows event collector. */
import { openDatabase } from '../src/main/db';
import { EventStore } from '../src/main/eventStore';
import { AppLogger } from '../src/main/appLogger';
import { EventCollector } from '../src/main/eventCollector';
import { SystemMonitor } from '../src/main/monitor';

async function main() {
  const store = new EventStore(openDatabase(':memory:'));
  const logger = new AppLogger(store, () => undefined);
  let n = 0;
  const monitor = new SystemMonitor(() => { n++; }, logger);
  await monitor.start();
  await new Promise((r) => setTimeout(r, 12_000));
  monitor.stop();
  const all = monitor.buffer.all();
  const last = all[all.length - 1];
  console.log('HARDWARE', JSON.stringify(monitor.hardware, null, 1));
  console.log('SAMPLES', n, 'buffered', all.length);
  console.log('LAST', JSON.stringify(last));

  const collector = new EventCollector(store, () => all, logger, () => undefined);
  const t0 = Date.now();
  const st = await collector.scanNow();
  console.log('SCAN1', JSON.stringify(st), `${Date.now() - t0}ms`);
  const c1 = store.list({ limit: 1000 });
  const st2 = await collector.scanNow();
  const c2 = store.list({ limit: 1000 });
  console.log('SCAN2', JSON.stringify(st2), 'events', c1.length, '->', c2.length, '(must be equal => no duplicates)');
  const kinds: Record<string, number> = {};
  for (const e of c2) kinds[e.kind] = (kinds[e.kind] ?? 0) + 1;
  console.log('KINDS', JSON.stringify(kinds));
  console.log('APP EVENTS', store.list({ origin: 'app' }).map((e) => e.message));
  for (const e of c2.slice(0, 4)) console.log('SAMPLE EVENT', new Date(e.ts).toISOString(), e.kind, e.level, e.provider, e.eventId, e.processName, JSON.stringify(e.message.slice(0, 100)));
  process.exit(0);
}
main().catch((e) => { console.error('FAILED', e); process.exit(1); });
