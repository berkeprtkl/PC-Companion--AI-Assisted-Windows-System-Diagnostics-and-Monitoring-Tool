import type { MetricSample } from '../shared/types';

/**
 * Time-bounded in-memory buffer of metric samples.
 * Keeps roughly the last `windowMs` of samples (default 90s: the requested ~60s
 * plus headroom for the delay between a crash and the event log polling it).
 */
export class RingBuffer {
  private samples: MetricSample[] = [];
  constructor(private readonly windowMs = 90_000, private readonly maxItems = 200) {}

  push(s: MetricSample): void {
    this.samples.push(s);
    const cutoff = s.ts - this.windowMs;
    while (this.samples.length && this.samples[0].ts < cutoff) this.samples.shift();
    while (this.samples.length > this.maxItems) this.samples.shift();
  }

  all(): MetricSample[] { return [...this.samples]; }
  latest(): MetricSample | null { return this.samples.length ? this.samples[this.samples.length - 1] : null; }
  clear(): void { this.samples = []; }
}

/** Select samples from `all` that fall around an event time. Never invents data. */
export function selectWindow(all: MetricSample[], eventTs: number, beforeMs = 60_000, afterMs = 30_000): MetricSample[] {
  return all.filter((s) => s.ts >= eventTs - beforeMs && s.ts <= eventTs + afterMs);
}
