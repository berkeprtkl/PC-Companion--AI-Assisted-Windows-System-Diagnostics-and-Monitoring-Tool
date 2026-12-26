import type { HardwareInfo, MetricSample, SensorValue } from '../shared/types';
import { RingBuffer } from './ringBuffer';
import { readCpuAndRam, readCpuTemp, readGpu, readHardware, readSystemDisk } from './sensors';
import type { AppLogger } from './appLogger';

const TICK_MS = 2000; // CPU/RAM
const GPU_MS = 5000;
const CPU_TEMP_MS = 20_000;
const DISK_MS = 30_000;
const STALE_FACTOR = 3;
const GAP_MS = 15_000; // sampling gap that means "monitoring was interrupted" (sleep, freeze, ...)

const na: SensorValue = { status: 'unavailable', value: null };

interface Cached<T> { at: number; value: T }

/** Samples live metrics at modest intervals and keeps a rolling in-memory window. */
export class SystemMonitor {
  readonly buffer = new RingBuffer();
  hardware: HardwareInfo | null = null;
  private timer: NodeJS.Timeout | null = null;
  private lastTick = 0;
  private busy = false;
  private gpu: Cached<{ gpuLoad: SensorValue; gpuTemp: SensorValue }> | null = null;
  private cpuTemp: Cached<SensorValue> | null = null;
  private disk: Cached<{ diskUsedPct: SensorValue; disks: HardwareInfo['disks'] }> | null = null;
  private slowBusy = { gpu: false, temp: false, disk: false };

  constructor(private readonly onSample: (s: MetricSample) => void, private readonly logger: AppLogger) {}

  async start(): Promise<void> {
    this.hardware = await readHardware().catch(() => null);
    this.lastTick = Date.now();
    await this.tick();
    this.timer = setInterval(() => void this.tick(), TICK_MS);
  }
  stop(): void { if (this.timer) clearInterval(this.timer); this.timer = null; }

  private fresh<T>(c: Cached<T> | null, ttl: number, now: number): T | null {
    return c && now - c.at < ttl * STALE_FACTOR ? c.value : null;
  }

  private refreshSlow(now: number): void {
    const run = <T>(key: 'gpu' | 'temp' | 'disk', due: boolean, fn: () => Promise<T>, set: (v: T) => void) => {
      if (!due || this.slowBusy[key]) return;
      this.slowBusy[key] = true;
      fn().then((v) => set(v)).catch(() => undefined).finally(() => { this.slowBusy[key] = false; });
    };
    run('gpu', !this.gpu || now - this.gpu.at >= GPU_MS, readGpu, (v) => { this.gpu = { at: Date.now(), value: v }; });
    run('temp', !this.cpuTemp || now - this.cpuTemp.at >= CPU_TEMP_MS, readCpuTemp, (v) => { this.cpuTemp = { at: Date.now(), value: v }; });
    run('disk', !this.disk || now - this.disk.at >= DISK_MS, readSystemDisk, (v) => {
      this.disk = { at: Date.now(), value: v };
      if (this.hardware) this.hardware = { ...this.hardware, disks: v.disks, updatedAt: Date.now() };
    });
  }

  private async tick(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const now = Date.now();
      if (this.lastTick && now - this.lastTick > GAP_MS) {
        this.logger.log('warning', 'monitor-gap', `Metric sampling was interrupted for about ${Math.round((now - this.lastTick) / 1000)} s (sleep, heavy load or app freeze). No metrics exist for that period.`);
      }
      this.lastTick = now;
      this.refreshSlow(now);
      const base = await readCpuAndRam();
      const gpu = this.fresh(this.gpu, GPU_MS, now);
      const temp = this.fresh(this.cpuTemp, CPU_TEMP_MS, now);
      const disk = this.fresh(this.disk, DISK_MS, now);
      const sample: MetricSample = {
        ts: now, ...base,
        gpuLoad: gpu?.gpuLoad ?? na, gpuTemp: gpu?.gpuTemp ?? na,
        cpuTemp: temp ?? na, diskUsedPct: disk?.diskUsedPct ?? na,
      };
      this.buffer.push(sample);
      this.onSample(sample);
    } catch (e) {
      this.logger.log('warning', 'monitor-tick', `Metric sampling error: ${(e as Error).message}`.slice(0, 300));
    } finally {
      this.busy = false;
    }
  }
}
