import type { HardwareInfo, MetricSample, PcEvent, Lang, SensorValue } from '../shared/types';

const MAX_MESSAGE_FOR_AI = 1800;

/** Remove personal path segments and obvious identifiers before anything leaves the machine. */
export function sanitize(text: string): string {
  return text
    .replace(/([A-Za-z]:\\Users\\)[^\\\s"']+/gi, '$1<user>')
    .replace(/\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g, '<email>')
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '<ip>');
}

function fmt(v: SensorValue, unit: string): string {
  if (v.status === 'ok' && v.value !== null) return `${Math.round(v.value * 10) / 10}${unit}`;
  return v.status === 'denied' ? 'access denied' : 'unavailable';
}

function stats(samples: MetricSample[], pick: (s: MetricSample) => SensorValue): string {
  const vals = samples.map(pick).filter((v) => v.status === 'ok' && v.value !== null).map((v) => v.value as number);
  if (!vals.length) return 'no data';
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
  return `min ${Math.min(...vals).toFixed(0)} / avg ${avg.toFixed(0)} / max ${Math.max(...vals).toFixed(0)} (${vals.length} samples)`;
}

export interface ContextInput {
  event: PcEvent | null;
  snapshot: MetricSample[] | null;
  latest: MetricSample | null;
  hardware: HardwareInfo | null;
  lang: Lang;
}

/**
 * Build the exact text that is sent to the AI provider as "facts from this PC".
 * Only the selected event, a small metric summary and basic hardware info are included —
 * never the whole database or unrelated personal data.
 */
export function buildDiagnosticContext(input: ContextInput): string {
  const lines: string[] = [];
  lines.push('=== FACTS COLLECTED FROM THIS PC (verified by the app) ===');

  if (input.hardware) {
    const h = input.hardware;
    lines.push(`OS: ${h.os} (build ${h.osBuild})`);
    lines.push(`CPU: ${h.cpuModel} (${h.cpuCores} threads)`);
    lines.push(`GPU: ${h.gpuModels.join(', ') || 'unknown'}`);
    lines.push(`Motherboard: ${h.motherboard || 'unknown'}`);
  } else {
    lines.push('Hardware info: not available');
  }

  if (input.event) {
    const e = input.event;
    lines.push('');
    lines.push('--- Selected event ---');
    lines.push(`Time: ${new Date(e.ts).toISOString()}`);
    lines.push(`Origin: ${e.origin === 'windows' ? 'Windows event log' : 'PC Companion own event'}`);
    lines.push(`Channel/Provider: ${e.channel} / ${e.provider}`);
    lines.push(`Event ID: ${e.eventId ?? 'n/a'}`);
    lines.push(`Kind: ${e.kind}, Severity: ${e.level}`);
    lines.push(`Process: ${e.processName ?? 'unknown'}`);
    lines.push(`Error code: ${e.errorCode ?? 'none recorded'}`);
    lines.push(`Original message: ${sanitize(e.message).slice(0, MAX_MESSAGE_FOR_AI)}`);

    lines.push('');
    lines.push('--- Metrics around the event ---');
    if (input.snapshot && input.snapshot.length) {
      const s = input.snapshot;
      lines.push(`Captured samples: ${s.length}, window ${new Date(s[0].ts).toISOString()} .. ${new Date(s[s.length - 1].ts).toISOString()}`);
      lines.push(`CPU load %: ${stats(s, (x) => x.cpuLoad)}`);
      lines.push(`RAM used %: ${stats(s, (x) => x.ramUsedPct)}`);
      lines.push(`GPU load %: ${stats(s, (x) => x.gpuLoad)}`);
      lines.push(`GPU temp C: ${stats(s, (x) => x.gpuTemp)}`);
      lines.push(`CPU temp C: ${stats(s, (x) => x.cpuTemp)}`);
      lines.push(`Disk used %: ${stats(s, (x) => x.diskUsedPct)}`);
    } else {
      lines.push('NO metric history exists for this event (the app was not running/sampling at that time). Do not guess metric values.');
    }
  } else {
    lines.push('');
    lines.push('No event selected: the user is describing a problem in their own words.');
  }

  if (input.latest) {
    const l = input.latest;
    lines.push('');
    lines.push('--- Current readings ---');
    lines.push(`CPU ${fmt(l.cpuLoad, '%')}, RAM ${fmt(l.ramUsedPct, '%')}, GPU ${fmt(l.gpuLoad, '%')}, GPU temp ${fmt(l.gpuTemp, 'C')}, CPU temp ${fmt(l.cpuTemp, 'C')}, Disk ${fmt(l.diskUsedPct, '%')}`);
  }

  lines.push(`UI language selected by user: ${input.lang === 'tr' ? 'Turkish' : 'English'}`);
  return lines.join('\n');
}
