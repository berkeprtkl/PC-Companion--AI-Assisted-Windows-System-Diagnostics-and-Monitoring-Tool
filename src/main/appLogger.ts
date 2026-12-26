import type { EventStore } from './eventStore';
import type { Severity } from '../shared/types';

/**
 * Prevents the monitoring module's own problems from creating an endless error-log loop:
 *  - identical messages are recorded at most once per `dedupMs`
 *  - at most `maxPerHour` own events overall
 *  - re-entrancy guard + all failures swallowed
 */
export class RateLimiter {
  private lastByKey = new Map<string, number>();
  private stamps: number[] = [];
  constructor(private readonly dedupMs = 5 * 60_000, private readonly maxPerHour = 30) {}

  allow(key: string, now = Date.now()): boolean {
    const last = this.lastByKey.get(key);
    if (last !== undefined && now - last < this.dedupMs) return false;
    this.stamps = this.stamps.filter((t) => now - t < 3_600_000);
    if (this.stamps.length >= this.maxPerHour) return false;
    this.lastByKey.set(key, now);
    this.stamps.push(now);
    return true;
  }
}

export class AppLogger {
  private busy = false;
  private readonly limiter = new RateLimiter();
  constructor(private readonly store: EventStore, private readonly onChange: () => void) {}

  log(level: Severity, key: string, message: string): void {
    if (this.busy) return;
    this.busy = true;
    try {
      const now = Date.now();
      if (!this.limiter.allow(key, now)) return;
      this.store.insert({
        uid: `app:${now}:${key}`, ts: now, channel: 'PCCompanion', provider: 'PC Companion',
        eventId: null, level, kind: 'other', processName: 'PC Companion', errorCode: key, message,
      }, 'app');
      this.onChange();
    } catch {
      /* never log a failure of the logger itself */
    } finally {
      this.busy = false;
    }
  }
}
