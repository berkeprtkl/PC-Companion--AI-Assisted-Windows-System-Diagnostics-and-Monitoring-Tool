import { describe, expect, it } from 'vitest';
import { mapLevel, parseCollectorOutput, parseWindowsEvent, type RawWinEvent } from '../src/main/parseEvents';

const base = (o: Partial<RawWinEvent>): RawWinEvent => ({
  RecordId: 100, TimeMs: 1_700_000_000_000, LogName: 'Application', Provider: 'Application Error', Id: 1000,
  Level: 2, Message: 'msg', Props: [], ...o,
});

describe('parseWindowsEvent', () => {
  it('parses an application crash with process name and exception code', () => {
    const e = parseWindowsEvent(base({ Props: ['game.exe', '1.0', 'abc', 'KERNELBASE.dll', '1', 'x', 'c0000005'] }))!;
    expect(e.kind).toBe('app-crash');
    expect(e.processName).toBe('game.exe');
    expect(e.errorCode).toBe('c0000005');
    expect(e.level).toBe('error');
  });

  it('strips directories from process names', () => {
    const e = parseWindowsEvent(base({ Props: ['C:\\Games\\Foo\\foo.exe'] }))!;
    expect(e.processName).toBe('foo.exe');
  });

  it('parses an application hang', () => {
    const e = parseWindowsEvent(base({ Provider: 'Application Hang', Id: 1002, Props: ['app.exe'] }))!;
    expect(e.kind).toBe('app-hang');
    expect(e.processName).toBe('app.exe');
  });

  it('parses WER events and ignores Event ID 1001 from other providers', () => {
    const wer = parseWindowsEvent(base({ Provider: 'Windows Error Reporting', Id: 1001, Level: 4, Props: ['b', 't', 'APPCRASH', 'r', 'c', 'foo.exe'] }))!;
    expect(wer.kind).toBe('wer');
    expect(wer.errorCode).toBe('APPCRASH');
    expect(wer.processName).toBe('foo.exe');
    expect(wer.level).toBe('warning'); // info-level WER is not treated as an error
    expect(parseWindowsEvent(base({ Provider: 'SomethingElse', Id: 1001, Level: 4 }))).toBeNull();
    const radar = parseWindowsEvent(base({ Provider: 'Windows Error Reporting', Id: 1001, Level: 4, Props: ['b', 't', 'RADAR_PRE_LEAK_64', 'r', 'c', 'foo.exe'] }))!;
    expect(radar.level).toBe('info'); // routine Windows leak telemetry is not an error
  });

  it('includes general critical and error events from the Application log', () => {
    const error = parseWindowsEvent(base({ Provider: 'Application Provider', Id: 42, Level: 2 }))!;
    expect(error.kind).toBe('app-error');
    expect(error.level).toBe('error');
    expect(parseWindowsEvent(base({ Provider: 'Application Provider', Id: 43, Level: 3 }))).toBeNull();
  });

  it('classifies System log hardware vs generic errors and does not assume severity', () => {
    const hw = parseWindowsEvent(base({ LogName: 'System', Provider: 'disk', Id: 7, Level: 2 }))!;
    expect(hw.kind).toBe('hardware');
    const sys = parseWindowsEvent(base({ LogName: 'System', Provider: 'Service Control Manager', Id: 7034, Level: 2 }))!;
    expect(sys.kind).toBe('system-error');
    const kp = parseWindowsEvent(base({ LogName: 'System', Provider: 'Microsoft-Windows-Kernel-Power', Id: 41, Level: 1, Props: ['0x9f'] }))!;
    expect(kp.level).toBe('critical');
    expect(kp.errorCode).toContain('0x9f');
  });

  it('produces stable unique ids and rejects malformed input', () => {
    expect(parseWindowsEvent(base({}))!.uid).toBe(parseWindowsEvent(base({}))!.uid);
    expect(parseWindowsEvent(base({ RecordId: 101 }))!.uid).not.toBe(parseWindowsEvent(base({}))!.uid);
    expect(parseWindowsEvent({} as RawWinEvent)).toBeNull();
    expect(parseWindowsEvent(base({ LogName: 'Security' }))).toBeNull();
  });

  it('truncates very long messages', () => {
    expect(parseWindowsEvent(base({ Message: 'x'.repeat(10_000) }))!.message.length).toBeLessThanOrEqual(4000);
  });

  it('maps levels', () => {
    expect([1, 2, 3, 4, null].map(mapLevel)).toEqual(['critical', 'error', 'warning', 'info', 'info']);
  });
});

describe('parseCollectorOutput', () => {
  it('handles empty, array, single object, denied and failed outputs', () => {
    expect(parseCollectorOutput('').events).toEqual([]);
    expect(parseCollectorOutput('\uFEFF[]').events).toEqual([]);
    expect(parseCollectorOutput(JSON.stringify(base({}))).events).toHaveLength(1);
    expect(parseCollectorOutput(JSON.stringify([base({}), base({ RecordId: 2 })])).events).toHaveLength(2);
    expect(parseCollectorOutput('{"error":"denied"}').error).toBe('denied');
    expect(parseCollectorOutput('{"error":"failed","detail":"boom"}')).toMatchObject({ error: 'failed', detail: 'boom' });
  });
  it('throws on garbage', () => {
    expect(() => parseCollectorOutput('not json')).toThrow();
  });
});
