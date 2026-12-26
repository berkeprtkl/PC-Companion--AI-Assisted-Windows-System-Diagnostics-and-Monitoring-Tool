import { execFile } from 'node:child_process';
import path from 'node:path';
import type { CollectorStatus, MetricSample } from '../shared/types';
import type { EventStore } from './eventStore';
import type { AppLogger } from './appLogger';
import { parseCollectorOutput, parseWindowsEvent } from './parseEvents';
import { selectWindow } from './ringBuffer';

/**
 * Fixed, read-only PowerShell script. The only inputs are two environment variables
 * (a validated epoch-ms number and a whitelisted log name). No AI-generated text is ever executed.
 */
const SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
try {
  Import-Module Microsoft.PowerShell.Diagnostics -ErrorAction Stop
  $since = [DateTimeOffset]::FromUnixTimeMilliseconds([long]$env:PCC_SINCE).LocalDateTime
  function Read-Events($filter, $limit) {
    try { return @(Get-WinEvent -FilterHashtable $filter -MaxEvents $limit -ErrorAction Stop) }
    catch {
      if ($_.FullyQualifiedErrorId -like 'NoMatchingEventsFound*') { return @() }
      throw
    }
  }
  if ($env:PCC_LOG -eq 'Application') {
    $ev = @(Read-Events @{ LogName='Application'; StartTime=$since; Level=1,2 } 5000)
    $ev += @(Read-Events @{ LogName='Application'; StartTime=$since; Id=1000,1001,1002 } 1000)
    $ev = @($ev | Sort-Object RecordId -Unique)
  } else {
    $ev = @(Read-Events @{ LogName='System'; StartTime=$since; Level=1,2 } 5000)
  }
  $out = foreach ($e in $ev) {
    $msg = ''
    if ($e.Message) { $msg = $e.Message.Substring(0, [Math]::Min(4000, $e.Message.Length)) }
    [pscustomobject]@{
      RecordId = $e.RecordId
      TimeMs = [DateTimeOffset]::new($e.TimeCreated).ToUnixTimeMilliseconds()
      LogName = $e.LogName
      Provider = $e.ProviderName
      Id = $e.Id
      Level = $e.Level
      Message = $msg
      Props = @($e.Properties | ForEach-Object { [string]$_.Value })
    }
  }
  if ($null -eq $out) { '[]' } else { ConvertTo-Json -InputObject @($out) -Compress -Depth 4 }
} catch {
  $m = $_.Exception.Message
  $inner = $_.Exception.InnerException
  while ($inner) { $m = "$m $($inner.Message)"; $inner = $inner.InnerException }
  if ($_.FullyQualifiedErrorId -like 'NoMatchingEventsFound*') { '[]' }
  elseif ($_.Exception -is [System.UnauthorizedAccessException] -or
          $_.FullyQualifiedErrorId -match 'UnauthorizedAccess|AccessDenied' -or
          $m -match 'unauthorized|access denied|not authorized|yetkisiz|erişim izni') {
    ConvertTo-Json -InputObject @{ error = 'denied'; detail = $m } -Compress
  }
  else { ConvertTo-Json -InputObject @{ error = 'failed'; detail = $m } -Compress }
}
`;

const ENCODED = Buffer.from(SCRIPT, 'utf16le').toString('base64');
export const CHANNELS = ['Application', 'System'] as const;
type Channel = (typeof CHANNELS)[number];

const FIRST_RUN_LOOKBACK_MS = 7 * 24 * 3600_000;
const SNAPSHOT_KINDS = new Set(['app-crash', 'app-hang', 'app-error', 'wer', 'hardware']);

export type PsRunner = (channel: Channel, sinceMs: number) => Promise<string>;

export const defaultPsRunner: PsRunner = (channel, sinceMs) =>
  new Promise((resolve, reject) => {
    if (!Number.isFinite(sinceMs) || sinceMs < 0) return reject(new Error('invalid since'));
    // Avoid host-injected PSModulePath entries (for example, bundled runtime modules)
    // shadowing the documented Windows event-log module.
    const systemRoot = process.env.SystemRoot ?? 'C:\\Windows';
    const programFiles = process.env.ProgramFiles ?? 'C:\\Program Files';
    const psModulePath = [
      path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'Modules'),
      path.join(programFiles, 'WindowsPowerShell', 'Modules'),
    ].join(path.delimiter);
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', ENCODED],
      { env: { ...process.env, PSModulePath: psModulePath, PCC_SINCE: String(Math.floor(sinceMs)), PCC_LOG: channel }, timeout: 60_000, maxBuffer: 32 * 1024 * 1024, windowsHide: true, encoding: 'utf8' },
      (err, stdout) => (err ? reject(err) : resolve(stdout)),
    );
  });

export class EventCollector {
  private timer: NodeJS.Timeout | null = null;
  private scanning = false;
  status: CollectorStatus = { state: 'idle' };

  constructor(
    private readonly store: EventStore,
    private readonly getSamples: () => MetricSample[],
    private readonly logger: AppLogger,
    private readonly onChange: () => void,
    private readonly runner: PsRunner = defaultPsRunner,
  ) {}

  start(intervalMs = 15_000): void {
    void this.scanNow();
    this.timer = setInterval(() => void this.scanNow(), intervalMs);
  }
  stop(): void { if (this.timer) clearInterval(this.timer); this.timer = null; }

  /** Incremental scan: per-channel cursor stored in the DB; dedup by uid protects against overlap. */
  async scanNow(): Promise<CollectorStatus> {
    if (this.scanning) return this.status;
    this.scanning = true;
    let added = 0;
    const newSnapshotTargets: { id: number; ts: number }[] = [];
    let denied: { channel: string; message: string } | null = null;
    let failed: string | null = null;
    try {
      for (const channel of CHANNELS) {
        try {
          const cursor = Number(this.store.getMeta(`cursor:${channel}`) ?? '0');
          const since = cursor > 0 ? cursor - 2000 : Date.now() - FIRST_RUN_LOOKBACK_MS;
          const out = parseCollectorOutput(await this.runner(channel, since));
          if (out.error === 'denied') { denied = { channel, message: out.detail || 'Access denied' }; continue; }
          if (out.error === 'failed') throw new Error(out.detail || 'collector failed');
          let maxTs = cursor;
          for (const raw of out.events.sort((a, b) => a.TimeMs - b.TimeMs)) {
            const parsed = parseWindowsEvent(raw);
            if (!parsed) continue;
            maxTs = Math.max(maxTs, parsed.ts);
            const { id, isNew } = this.store.insert(parsed, 'windows');
            if (isNew) {
              added++;
              if (SNAPSHOT_KINDS.has(parsed.kind)) newSnapshotTargets.push({ id, ts: parsed.ts });
            }
          }
          if (maxTs > cursor) this.store.setMeta(`cursor:${channel}`, String(maxTs));
        } catch (e) {
          failed = `${channel}: ${(e as Error).message}`.slice(0, 300);
        }
      }
      // Save snapshots only after both channels have been inserted so related events
      // include later records in the same scan as well as earlier ones.
      const samplesNow = this.getSamples();
      for (const target of newSnapshotTargets) {
        const samples = selectWindow(samplesNow, target.ts);
        if (samples.length) {
          const related = this.store.around(target.ts, 60_000, target.id).map((e) => e.id);
          this.store.saveSnapshot(target.id, samples, related);
        }
      }
    } finally {
      this.scanning = false;
    }
    const lastScanAt = Date.now();
    if (denied) {
      this.status = { state: 'denied', channel: denied.channel, message: denied.message, lastScanAt };
      this.logger.log('warning', 'collector-denied', `Access to Windows event log '${denied.channel}' was denied. Some events may be missing.`);
    } else if (failed) {
      this.status = { state: 'error', message: failed, lastScanAt };
      this.logger.log('warning', 'collector-failed', `Event collection problem: ${failed}`);
    } else {
      this.status = { state: 'ok', lastScanAt, newEvents: added };
    }
    if (added > 0) this.onChange();
    return this.status;
  }
}
