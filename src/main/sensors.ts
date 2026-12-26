import si from 'systeminformation';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import type { HardwareInfo, MetricSample, SensorValue } from '../shared/types';

const unavailable: SensorValue = { status: 'unavailable', value: null };
const ok = (value: number): SensorValue => ({ status: 'ok', value });

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Native Windows filesystem fallback when WMI-backed disk enumeration is unavailable. */
function readWindowsDisks(): HardwareInfo['disks'] {
  if (process.platform !== 'win32') return [];
  const disks: HardwareInfo['disks'] = [];
  for (let code = 67; code <= 90; code++) { // C: through Z:; skip floppy drives A:/B:
    const mount = `${String.fromCharCode(code)}:`;
    try {
      const stat = fs.statfsSync(`${mount}\\`);
      const sizeBytes = stat.blocks * stat.bsize;
      const freeBytes = stat.bavail * stat.bsize;
      if (!Number.isFinite(sizeBytes) || sizeBytes <= 0 || !Number.isFinite(freeBytes)) continue;
      const usedBytes = Math.max(0, sizeBytes - freeBytes);
      disks.push({ mount, fs: '', sizeBytes, usedBytes, freeBytes, usedPct: (usedBytes / sizeBytes) * 100 });
    } catch { /* no accessible volume at this drive letter */ }
  }
  return disks;
}

function mapSystemInformationDisks(disks: Awaited<ReturnType<typeof si.fsSize>>): HardwareInfo['disks'] {
  return disks.map((d) => ({
    mount: d.mount, fs: d.fs, sizeBytes: d.size, usedBytes: d.used, freeBytes: d.size - d.used, usedPct: d.use,
  }));
}

/**
 * Hardware sensor adapter (systeminformation, MIT license).
 * Every reader returns 'unavailable' instead of a fake 0 when the sensor can't be read.
 */
export async function readHardware(): Promise<HardwareInfo> {
  const [osInfo, cpu, gfx, board, fs] = await Promise.all([
    si.osInfo().catch(() => null), si.cpu().catch(() => null), si.graphics().catch(() => null),
    si.baseboard().catch(() => null), si.fsSize().catch(() => []),
  ]);
  const disks = fs.length ? mapSystemInformationDisks(fs) : readWindowsDisks();
  const cpuModel = cpu ? `${cpu.manufacturer} ${cpu.brand}`.trim() : '';
  return {
    os: osInfo?.distro ? `${osInfo.distro} ${osInfo.release}`.trim() : os.version() || osInfo?.release || 'Windows',
    osBuild: osInfo?.build || osInfo?.release || os.release(),
    hostname: osInfo?.hostname || 'unknown',
    cpuModel: cpuModel || os.cpus()[0]?.model || 'unknown',
    cpuCores: cpu?.cores || os.cpus().length || 0,
    gpuModels: (gfx?.controllers ?? []).map((c) => c.model).filter(Boolean),
    motherboard: board ? `${board.manufacturer ?? ''} ${board.model ?? ''}`.trim() : '',
    disks,
    updatedAt: Date.now(),
  };
}

export async function readCpuAndRam(): Promise<Pick<MetricSample, 'cpuLoad' | 'cpuSpeedGhz' | 'ramUsedPct' | 'ramUsedBytes' | 'ramTotalBytes'>> {
  const [load, mem, speed] = await Promise.all([si.currentLoad().catch(() => null), si.mem().catch(() => null), si.cpuCurrentSpeed().catch(() => null)]);
  const total = mem?.total ?? 0;
  const used = mem ? mem.total - mem.available : 0;
  const spd = num(speed?.avg) ?? (speed?.cores && speed.cores.length ? num(speed.cores[0]) : null);
  return {
    cpuLoad: load ? ok(load.currentLoad) : unavailable,
    cpuSpeedGhz: spd !== null && spd > 0 ? ok(spd) : unavailable,
    ramUsedPct: total > 0 ? ok((used / total) * 100) : unavailable,
    ramUsedBytes: used,
    ramTotalBytes: total,
  };
}

/** Read-only, fixed-argument query of NVIDIA's own tool. Resolves null if it is not installed or fails. */
function nvidiaSmi(): Promise<{ load: number | null; temp: number | null } | null> {
  return new Promise((resolve) => {
    execFile('nvidia-smi', ['--query-gpu=utilization.gpu,temperature.gpu', '--format=csv,noheader,nounits'],
      { timeout: 4000, windowsHide: true, encoding: 'utf8' }, (err, stdout) => {
        if (err) return resolve(null);
        const first = stdout.split(/\r?\n/)[0]?.split(',').map((x) => Number.parseFloat(x.trim()));
        if (!first || first.length < 2) return resolve(null);
        resolve({ load: Number.isFinite(first[0]) ? first[0] : null, temp: Number.isFinite(first[1]) ? first[1] : null });
      });
  });
}

export async function readGpu(): Promise<{ gpuLoad: SensorValue; gpuTemp: SensorValue }> {
  const nv = await nvidiaSmi();
  if (nv && (nv.load !== null || nv.temp !== null)) {
    return { gpuLoad: nv.load !== null ? ok(nv.load) : unavailable, gpuTemp: nv.temp !== null ? ok(nv.temp) : unavailable };
  }
  const g = await si.graphics().catch(() => null);
  const ctl = g?.controllers ?? [];
  const load = ctl.map((c) => num(c.utilizationGpu)).find((v) => v !== null) ?? null;
  const temp = ctl.map((c) => num(c.temperatureGpu)).find((v) => v !== null && v > 0) ?? null;
  return { gpuLoad: load !== null ? ok(load) : unavailable, gpuTemp: temp !== null ? ok(temp) : unavailable };
}

/** Query Windows ThermalZone temperature without requiring Administrator elevation */
function queryThermalZoneTemp(): Promise<number | null> {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', 'try { [math]::Round(((Get-CimInstance Win32_PerfFormattedData_Counters_ThermalZoneInformation -ErrorAction Stop | Measure-Object -Property Temperature -Maximum).Maximum - 273.15), 1) } catch { }'],
      { timeout: 3500, windowsHide: true, encoding: 'utf8' },
      (err, stdout) => {
        if (err || !stdout) return resolve(null);
        const val = Number.parseFloat(stdout.replace(',', '.').trim());
        resolve(Number.isFinite(val) && val > 0 && val < 130 ? val : null);
      }
    );
  });
}

export async function readCpuTemp(): Promise<SensorValue> {
  const tz = await queryThermalZoneTemp().catch(() => null);
  if (tz !== null) return ok(tz);
  const t = await si.cpuTemperature().catch(() => null);
  const v = num(t?.main);
  return v !== null && v > 0 && v < 150 ? ok(v) : unavailable;
}

export async function readSystemDisk(): Promise<{ diskUsedPct: SensorValue; disks: HardwareInfo['disks'] }> {
  const fs = await si.fsSize().catch(() => []);
  const disks = fs.length ? mapSystemInformationDisks(fs) : readWindowsDisks();
  const sysDrive = (process.env.SystemDrive ?? 'C:').toUpperCase();
  const sys = disks.find((d) => d.mount.toUpperCase() === sysDrive) ?? disks[0];
  return {
    diskUsedPct: sys ? ok(sys.usedPct) : unavailable,
    disks,
  };
}
