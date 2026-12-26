import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { buildDiagnosticContext, sanitize } from '../src/main/diagnosticContext';
import { buildSystemPrompt, callChat, demoReply, parseEnvFile } from '../src/main/ai';
import { dictionaries } from '../src/renderer/i18n';
import type { MetricSample, PcEvent, SensorValue } from '../src/shared/types';

const ok = (v: number): SensorValue => ({ status: 'ok', value: v });
const na: SensorValue = { status: 'unavailable', value: null };
const event: PcEvent = {
  id: 1, uid: 'u', origin: 'windows', ts: 1_700_000_000_000, channel: 'Application', provider: 'Application Error', eventId: 1000,
  level: 'error', kind: 'app-crash', processName: 'game.exe', errorCode: 'c0000005',
  message: 'Faulting path C:\\Users\\Berke\\AppData\\game.exe contact me@example.com from 192.168.1.20', reviewed: false, hasSnapshot: true,
};
const sample = (ts: number, cpu: number): MetricSample => ({
  ts, cpuLoad: ok(cpu), cpuSpeedGhz: ok(2.5), ramUsedPct: ok(70), ramUsedBytes: 1, ramTotalBytes: 2, gpuLoad: na, gpuTemp: na, cpuTemp: na, diskUsedPct: ok(40),
});

describe('diagnostic context', () => {
  it('masks personal data in what is sent', () => {
    const s = sanitize(event.message);
    expect(s).not.toContain('Berke');
    expect(s).not.toContain('me@example.com');
    expect(s).not.toContain('192.168.1.20');
  });

  it('contains the selected event details and metric ranges, and flags unavailable sensors', () => {
    const ctx = buildDiagnosticContext({ event, snapshot: [sample(1, 20), sample(2, 90)], latest: null, hardware: null, lang: 'tr' });
    expect(ctx).toContain('game.exe');
    expect(ctx).toContain('c0000005');
    expect(ctx).toContain('min 20 / avg 55 / max 90');
    expect(ctx).toContain('GPU temp C: no data');
    expect(ctx).toContain('Turkish');
  });

  it('tells the model when no metric history exists instead of inventing values', () => {
    const ctx = buildDiagnosticContext({ event, snapshot: null, latest: null, hardware: null, lang: 'en' });
    expect(ctx).toContain('NO metric history');
  });

  it('does not include other events or unrelated data', () => {
    const ctx = buildDiagnosticContext({ event: null, snapshot: null, latest: null, hardware: null, lang: 'en' });
    expect(ctx).toContain('No event selected');
    expect(ctx).not.toContain('Selected event');
  });
});

describe('AI adapter', () => {
  const env = { apiKey: 'k', baseUrl: 'https://example.test/v1', model: 'm', provider: 'p' };

  it('sends system rules, context and history, and returns text', async () => {
    let body: any; let auth = '';
    const fakeFetch = (async (url: string, init: any) => {
      body = JSON.parse(init.body); auth = init.headers.Authorization;
      expect(url).toBe('https://example.test/v1/chat/completions');
      return { ok: true, json: async () => ({ choices: [{ message: { content: 'answer' } }] }) };
    }) as unknown as typeof fetch;
    const r = await callChat(env, 'tr', 'CONTEXT', [{ role: 'user', content: 'hi' }], fakeFetch);
    expect(r).toMatchObject({ ok: true, text: 'answer', demo: false });
    expect(auth).toBe('Bearer k');
    expect(body.messages[0].content).toContain('Turkish');
    expect(body.messages[1].content).toBe('CONTEXT');
    expect(body.messages[2]).toEqual({ role: 'user', content: 'hi' });
  });

  it('maps HTTP and network failures to error results (no throw)', async () => {
    const http = (async () => ({ ok: false, status: 401, text: async () => 'bad key' })) as unknown as typeof fetch;
    expect(await callChat(env, 'en', '', [{ role: 'user', content: 'x' }], http)).toMatchObject({ ok: false, error: 'api' });
    const net = (async () => { throw new Error('offline'); }) as unknown as typeof fetch;
    expect(await callChat(env, 'en', '', [{ role: 'user', content: 'x' }], net)).toMatchObject({ ok: false, error: 'network' });
  });

  it('system prompt encodes the safety rules', () => {
    const p = buildSystemPrompt('en');
    expect(p).toMatch(/unplug the power/i);
    expect(p).toMatch(/registry/i);
    expect(p).toMatch(/BIOS updates or voltage changes as a first step/i);
  });

  it('demo replies are always flagged as demo', () => {
    expect(demoReply('tr').demo).toBe(true);
    expect(demoReply('en').demo).toBe(true);
  });

  it('parses .env files', () => {
    expect(parseEnvFile('# c\nPCC_AI_API_KEY="abc"\nPCC_AI_MODEL=gpt\n')).toEqual({ PCC_AI_API_KEY: 'abc', PCC_AI_MODEL: 'gpt' });
  });
});

describe('i18n', () => {
  it('Turkish and English define exactly the same keys with no empty values', () => {
    expect(Object.keys(dictionaries.tr).sort()).toEqual(Object.keys(dictionaries.en).sort());
    for (const lang of ['tr', 'en'] as const) for (const [k, v] of Object.entries(dictionaries[lang])) expect(v, `${lang}:${k}`).not.toBe('');
  });

  it('every t(...) key used in the UI exists in the dictionary', () => {
    const dir = path.resolve(__dirname, '../src/renderer');
    const files: string[] = [];
    const walk = (d: string) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : /\.tsx$/.test(e.name) && files.push(path.join(d, e.name))));
    walk(dir);
    const keys = new Set(Object.keys(dictionaries.en));
    const missing: string[] = [];
    for (const f of files) {
      const src = fs.readFileSync(f, 'utf8');
      for (const m of src.matchAll(/\bt\('([a-zA-Z0-9_.-]+)'/g)) if (!keys.has(m[1])) missing.push(`${path.basename(f)}: ${m[1]}`);
      // dynamic keys: t(`ev.kind.${x}` as const) â†’ every known suffix must exist
      for (const m of src.matchAll(/t\(`([a-zA-Z0-9_.-]+)\.\$\{[^}]+\}`/g)) {
        if (![...keys].some((k) => k.startsWith(m[1] + '.'))) missing.push(`${path.basename(f)}: ${m[1]}.*`);
      }
    }
    expect(missing).toEqual([]);
  });
});

