import type { EventKind, Severity } from '../shared/types';

/** Shape emitted by the fixed PowerShell script in eventCollector.ts. */
export interface RawWinEvent {
  RecordId: number | null;
  TimeMs: number;
  LogName: string;
  Provider: string;
  Id: number;
  Level: number | null;
  Message: string | null;
  Props: string[] | null;
}

export interface ParsedEvent {
  uid: string;
  ts: number;
  channel: string;
  provider: string;
  eventId: number | null;
  level: Severity;
  kind: EventKind;
  processName: string | null;
  errorCode: string | null;
  message: string;
}

const MAX_MESSAGE = 4000;
const IGNORED_PROCESSES = /^(cmd\.exe|conhost\.exe|powershell\.exe|node\.exe|electron\.exe)$/i;


export function mapLevel(level: number | null | undefined): Severity {
  switch (level) {
    case 1: return 'critical';
    case 2: return 'error';
    case 3: return 'warning';
    default: return 'info';
  }
}

const HARDWARE_PROVIDERS = [
  /^disk$/i, /^ntfs$/i, /^volmgr$/i, /^storahci$/i, /^stornvme$/i, /^iastor/i,
  /whea/i, /^display$/i, /^nvlddmkm$/i, /^amdkmdag$/i, /^atikmpag$/i, /^microsoft-windows-kernel-pnp$/i,
];

function baseName(p: string | undefined): string | null {
  if (!p) return null;
  const t = p.trim();
  if (!t) return null;
  const parts = t.split(/[\\/]/);
  return parts[parts.length - 1] || null;
}

function clean(s: string | null | undefined): string {
  return (s ?? '').replace(/\r\n/g, '\n').trim().slice(0, MAX_MESSAGE);
}

/**
 * Classify a raw Windows event. Returns null for events we deliberately ignore
 * (e.g. Event ID 1001 from providers other than Windows Error Reporting).
 * We do NOT assume every event is an error: kind/level come from source+id+level.
 */
export function parseWindowsEvent(raw: RawWinEvent): ParsedEvent | null {
  if (!raw || typeof raw.TimeMs !== 'number' || typeof raw.Id !== 'number') return null;
  const provider = raw.Provider ?? '';
  const props = Array.isArray(raw.Props) ? raw.Props.map((p) => String(p ?? '')) : [];
  const channel = raw.LogName ?? 'Unknown';
  const uid = `win:${channel}:${raw.RecordId ?? 'x'}:${raw.TimeMs}:${raw.Id}`;
  const message = clean(raw.Message);

  let kind: EventKind = 'other';
  let processName: string | null = null;
  let errorCode: string | null = null;
  let level = mapLevel(raw.Level);

  if (channel === 'Application' && provider === 'Application Error' && raw.Id === 1000) {
    const proc = props[0]?.trim() || '';
    if (IGNORED_PROCESSES.test(proc)) return null;
    kind = 'app-crash';
    processName = proc || null;
    errorCode = props[6]?.trim() || null;
    level = level === 'info' ? 'error' : level;
  } else if (channel === 'Application' && provider === 'Application Hang' && raw.Id === 1002) {
    kind = 'app-hang';
    processName = props[0]?.trim() || null;
    level = level === 'info' ? 'error' : level;
  } else if (channel === 'Application' && /^Windows Error Reporting$/i.test(provider) && raw.Id === 1001) {
    const proc = props[5]?.trim() || '';
    if (IGNORED_PROCESSES.test(proc) || /^Update;/i.test(proc)) return null;
    kind = 'wer';
    // Typical layout: [0]=bucket [1]=type [2]=event name [3]=response [4]=cab id [5]=P1 (app name)
    processName = props[5]?.trim() || null;
    const eventName = props[2]?.trim();
    errorCode = eventName || null;
    level = level === 'info' ? 'warning' : level;
    // Windows' own RADAR memory-leak diagnostics are routine telemetry, not a failure of the app.
    if (/^RADAR_/i.test(eventName ?? '')) level = 'info';
  } else if (channel === 'Application') {
    if (raw.Level !== 1 && raw.Level !== 2) return null;
    kind = 'app-error';
  } else if (channel === 'System') {
    if (HARDWARE_PROVIDERS.some((r) => r.test(provider))) kind = 'hardware';
    else kind = 'system-error';
    if (raw.Id === 41 && /kernel-power/i.test(provider)) {
      errorCode = props[0] ? `BugcheckCode ${props[0]}` : null;
    }
  } else {
    return null;
  }

  return {
    uid, ts: raw.TimeMs, channel, provider, eventId: raw.Id,
    level, kind,
    processName: baseName(processName ?? undefined),
    errorCode, message,
  };
}

/** Parse the JSON emitted by the PowerShell script. Throws on malformed input. */
export function parseCollectorOutput(stdout: string): { events: RawWinEvent[]; error?: 'denied' | 'failed'; detail?: string } {
  const text = stdout.replace(/^\uFEFF/, '').trim();
  if (!text) return { events: [] };
  const data = JSON.parse(text);
  if (Array.isArray(data)) return { events: data as RawWinEvent[] };
  if (data && typeof data === 'object') {
    if ('error' in data) return { events: [], error: data.error === 'denied' ? 'denied' : 'failed', detail: String(data.detail ?? '') };
    if ('Id' in data) return { events: [data as RawWinEvent] }; // single object (PowerShell unrolls 1-element arrays)
  }
  return { events: [] };
}
