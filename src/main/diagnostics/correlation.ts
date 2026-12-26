import type { PcEvent } from '../../shared/types';
import type { CorrelatedEvidence } from './types';

/**
 * Correlates events within a temporal window to identify corroborating or conflicting evidence.
 */
export function correlateEvents(target: PcEvent, candidates: PcEvent[]): {
  correlated: CorrelatedEvidence[];
  hasConflictingEvidence: boolean;
  conflictReason?: string;
} {
  const correlated: CorrelatedEvidence[] = [];
  let hasConflictingEvidence = false;
  let conflictReason: string | undefined;

  for (const ev of candidates) {
    if (ev.id === target.id) continue;
    const timeDiffMs = ev.ts - target.ts;
    const absDiff = Math.abs(timeDiffMs);

    // Only consider events within 120 seconds of the target event
    if (absDiff > 120_000) continue;

    // 1. BugCheck 1001 related to Kernel-Power 41
    if (target.eventId === 41 && /kernel-power/i.test(target.provider)) {
      if (ev.eventId === 1001 && /bugcheck|save dump/i.test(ev.provider + ev.message)) {
        correlated.push({
          event: ev,
          relation: 'Olayla eszamanli BlueScreen (BugCheck 1001) sistem koku olustu.',
          timeDiffMs,
        });
      }
      // Check for clean user shutdown request around the same time (conflict)
      if (ev.eventId === 1074 && /user32/i.test(ev.provider)) {
        hasConflictingEvidence = true;
        conflictReason = 'Ayni zaman araliginda kullanici veya sistem tarafindan baslatilmis planli kapatma (User32 1074) kaydi mevcut.';
      }
    }

    // 2. Display TDR (Display 4101 / nvlddmkm) related to App Crash (1000) or Hang (1002)
    if (target.kind === 'app-crash' || target.kind === 'app-hang') {
      if ((ev.eventId === 4101 && /display/i.test(ev.provider)) || /nvlddmkm|amdkmdag|atikmpag/i.test(ev.provider)) {
        correlated.push({
          event: ev,
          relation: 'Uygulama cokmesi/donmasi sirasinda grafik surucusu sifirlanmasi (GPU TDR) tespit edildi.',
          timeDiffMs,
        });
      }
      if (/disk|ntfs/i.test(ev.provider) && (ev.level === 'error' || ev.level === 'critical')) {
        correlated.push({
          event: ev,
          relation: 'Uygulama sorunuyla eszamanli depolama / disk G/C hatasi kaydedildi.',
          timeDiffMs,
        });
      }
    }

    // 3. Disk error alongside filesystem error
    if (/disk/i.test(target.provider) && /ntfs/i.test(ev.provider)) {
      correlated.push({
        event: ev,
        relation: 'Disk fiziksel uyarisiyla iliskili NTFS dosya sistemi bozulma kaydi mevcut.',
        timeDiffMs,
      });
    }
  }

  return { correlated, hasConflictingEvidence, conflictReason };
}
