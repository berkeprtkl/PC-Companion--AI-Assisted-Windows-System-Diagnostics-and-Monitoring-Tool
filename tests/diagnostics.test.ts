import { describe, expect, it } from 'vitest';
import type { PcEvent } from '../src/shared/types';
import { evaluateDiagnosis } from '../src/main/diagnostics/engine';
import { correlateEvents } from '../src/main/diagnostics/correlation';
import { DIAGNOSTIC_RULES } from '../src/main/diagnostics/rules';
import { demoReply } from '../src/main/ai';

const baseEvent = (overrides: Partial<PcEvent>): PcEvent => ({
  id: 1,
  uid: 'win:System:100:1700000000000:41',
  origin: 'windows',
  ts: 1_700_000_000_000,
  channel: 'System',
  provider: 'Microsoft-Windows-Kernel-Power',
  eventId: 41,
  level: 'critical',
  kind: 'system-error',
  processName: null,
  errorCode: null,
  message: 'The system has rebooted without cleanly shutting down first.',
  reviewed: false,
  hasSnapshot: false,
  ...overrides,
});

describe('Rule-Based Diagnostic Engine', () => {
  // Senaryo 1: Bilinen ve yeterli kanıtı olan bir olay (Örn. Display 4101 TDR)
  it('1. evaluates known event with sufficient evidence deterministically (Display TDR 4101)', () => {
    const tdrEvent = baseEvent({
      id: 10,
      provider: 'Display',
      channel: 'System',
      eventId: 4101,
      level: 'warning',
      kind: 'hardware',
      message: 'Display driver nvlddmkm stopped responding and has successfully recovered.',
    });

    const report = evaluateDiagnosis({
      targetEvent: tdrEvent,
      relatedEvents: [],
      hardware: null,
      latestSample: null,
      lang: 'tr',
    });

    expect(report.source).toBe('RULE_ENGINE');
    expect(report.category).toBe('display-gpu-reset');
    expect(report.evidenceStatus).toBe('sufficient');
    expect(report.canFallbackToAi).toBe(false);
    expect(report.confidence).toBe('high');
    expect(report.matchedRuleId).toBe('GPU_TDR_RESET');
    expect(report.formattedMarkdown).toContain('TDR');
    expect(report.formattedMarkdown).toContain('5.');
    expect(report.steps.length).toBeGreaterThanOrEqual(4);
  });

  // Senaryo 2: Kernel-Power 41 var ama güç kaynağı arızasını kanıtlayan veri yok (BugcheckCode 0)
  it('2. evaluates Kernel-Power 41 without BugCheck as insufficient evidence, never falsely blames PSU', () => {
    const kp41Event = baseEvent({
      id: 20,
      provider: 'Microsoft-Windows-Kernel-Power',
      eventId: 41,
      level: 'critical',
      errorCode: 'BugcheckCode 0',
      message: 'The system has rebooted without cleanly shutting down first. This error could be caused if the system stopped responding, crashed, or lost power unexpectedly.',
    });

    const report = evaluateDiagnosis({
      targetEvent: kp41Event,
      relatedEvents: [],
      hardware: null,
      latestSample: null,
      lang: 'tr',
    });

    expect(report.matchedRuleId).toBe('KP41_NO_BUGCHECK');
    expect(report.evidenceStatus).toBe('insufficient');
    expect(report.canFallbackToAi).toBe(true);
    // Must NOT declare PSU is definitely faulty
    expect(report.explanation).not.toContain('Guc kaynagi arizalidir');
    expect(report.formattedMarkdown).toMatch(/tek basina|tek başına/i);
    expect(report.missingEvidence.join(' ')).toMatch(/Bugcheck kodu 0/i);
  });

  // Senaryo 3: Bilinmeyen bir olay
  it('3. handles unknown events cleanly and prepares AI handoff notes', () => {
    const unknownEvent = baseEvent({
      id: 30,
      provider: 'SomeObscureVendorService',
      eventId: 99999,
      channel: 'Application',
      level: 'info',
      kind: 'other',
      message: 'Routine internal ping completed.',
    });

    const report = evaluateDiagnosis({
      targetEvent: unknownEvent,
      relatedEvents: [],
      hardware: null,
      latestSample: null,
      lang: 'tr',
    });

    expect(report.evidenceStatus).toBe('no-rule');
    expect(report.canFallbackToAi).toBe(true);
    expect(report.aiHandoffNotes).toContain('SomeObscureVendorService');
  });

  // Senaryo 4: Birbiriyle çelişen kanıtlar (Örn. Kernel-Power 41 anında User32 1074 planlı kapatma kaydı)
  it('4. detects conflicting evidence between abrupt reboot and clean shutdown intent', () => {
    const kpEvent = baseEvent({
      id: 40,
      ts: 1_700_000_000_000,
      provider: 'Microsoft-Windows-Kernel-Power',
      eventId: 41,
    });
    const cleanShutdownEvent = baseEvent({
      id: 41,
      ts: 1_700_000_005_000, // 5 seconds later
      provider: 'User32',
      channel: 'System',
      eventId: 1074,
      level: 'info',
      message: 'The process C:\\Windows\\System32\\shutdown.exe initiated the restart of computer.',
    });

    const correlation = correlateEvents(kpEvent, [cleanShutdownEvent]);
    expect(correlation.hasConflictingEvidence).toBe(true);

    const report = evaluateDiagnosis({
      targetEvent: kpEvent,
      relatedEvents: [cleanShutdownEvent],
      hardware: null,
      latestSample: null,
      lang: 'tr',
    });

    expect(report.evidenceStatus).toBe('conflicting');
    expect(report.canFallbackToAi).toBe(true);
  });

  // Senaryo 5: İlgili çözüm kuralı bulunmayan senaryo (boş olay seçimi)
  it('5. safely handles empty event selection (conversational triage)', () => {
    const report = evaluateDiagnosis({
      targetEvent: null,
      relatedEvents: [],
      hardware: null,
      latestSample: null,
      lang: 'tr',
    });

    expect(report.evidenceStatus).toBe('no-rule');
    expect(report.canFallbackToAi).toBe(true);
    expect(report.aiHandoffNotes).toContain('kullanici genel bir soru soruyor');
  });

  // Senaryo 6: WHEA-Logger CPU donanım hatası (WHEA 18)
  it('6. WHEA Event ID 18 evaluates CPU MCE hardware error with safety warnings', () => {
    const wheaEvent = baseEvent({
      id: 60,
      provider: 'Microsoft-Windows-WHEA-Logger',
      channel: 'System',
      eventId: 18,
      level: 'error',
      kind: 'hardware',
      message: 'A fatal hardware error has occurred. Component: Processor Core.',
    });

    const report = evaluateDiagnosis({
      targetEvent: wheaEvent,
      relatedEvents: [],
      hardware: null,
      latestSample: null,
      lang: 'tr',
    });

    expect(report.category).toBe('hardware-whea');
    expect(report.evidenceStatus).toBe('sufficient');
    expect(report.confidence).toBe('high');
    expect(report.formattedMarkdown).toContain('WHEA-Logger');
    expect(report.formattedMarkdown).toMatch(/Islemci|CPU/i);
    // Must include step formatting
    expect(report.steps.length).toBeGreaterThanOrEqual(4);
  });

  // Senaryo 7: Disk Bozuk Sektör (disk ID 7)
  it('7. Disk bad block Event ID 7 warns of physical sector risk and gives read-only safe steps', () => {
    const diskEvent = baseEvent({
      id: 70,
      provider: 'disk',
      channel: 'System',
      eventId: 7,
      level: 'error',
      kind: 'hardware',
      message: 'The device, \\Device\\Harddisk0\\DR0, has a bad block.',
    });

    const report = evaluateDiagnosis({
      targetEvent: diskEvent,
      relatedEvents: [],
      hardware: null,
      latestSample: null,
      lang: 'tr',
    });

    expect(report.category).toBe('disk-storage');
    expect(report.evidenceStatus).toBe('sufficient');
    expect(report.formattedMarkdown).toMatch(/Bozuk|Bad Block/i);
    expect(report.formattedMarkdown).toMatch(/Yedekleme/i);
  });

  // Senaryo 8: Demo modunun önceki davranışını %100 koruması
  it('8. demo mode preserves exact prior behavior with demo: true', () => {
    const resTr = demoReply('tr');
    expect(resTr.demo).toBe(true);
    expect(resTr.ok).toBe(true);
    expect(resTr.text).toContain('[DEMO CEVAP');

    const resEn = demoReply('en');
    expect(resEn.demo).toBe(true);
    expect(resEn.ok).toBe(true);
    expect(resEn.text).toContain('[DEMO REPLY');
  });
});
