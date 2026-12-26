import type { HardwareInfo, MetricSample, PcEvent, Lang } from '../../shared/types';
import type { DiagnosticReport, RuleEvaluationContext, RuleMatchResult } from './types';
import { DIAGNOSTIC_RULES } from './rules';
import { correlateEvents } from './correlation';
import { formatDiagnosticReport, formatUnhandledReport } from './formatter';

export interface EvaluateDiagnosisInput {
  targetEvent: PcEvent | null;
  relatedEvents?: PcEvent[];
  hardware: HardwareInfo | null;
  latestSample: MetricSample | null;
  metricSnapshot?: MetricSample[] | null;
  lang: Lang;
}

/**
 * Main Rule Engine execution function.
 * Evaluates verified facts and temporal correlations deterministically against the rule base.
 */
export function evaluateDiagnosis(input: EvaluateDiagnosisInput): DiagnosticReport {
  const { targetEvent, relatedEvents = [], hardware, latestSample, metricSnapshot = null, lang } = input;

  // 1. If no event was selected by the user (general chat)
  if (!targetEvent) {
    return formatUnhandledReport(
      'no-rule',
      lang === 'tr'
        ? 'Herhangi bir olay kaydi secilmedi; kullanici genel bir soru soruyor.'
        : 'No event record was selected; user inquiry is conversational.',
      lang
    );
  }

  // 2. Cross-Event Correlation and Conflict Detection
  const correlation = correlateEvents(targetEvent, relatedEvents);

  if (correlation.hasConflictingEvidence) {
    return formatUnhandledReport(
      'conflicting',
      correlation.conflictReason || (lang === 'tr' ? 'Olay kayitlari arasinda celiskili sinyaller tespit edildi.' : 'Contradictory event signals detected.'),
      lang
    );
  }

  // 3. Prepare Evaluation Context
  const ctx: RuleEvaluationContext = {
    targetEvent,
    relatedEvents,
    hardware,
    latestSample,
    metricSnapshot,
    lang,
  };

  // 4. Evaluate Diagnostic Rules
  const matchedResults: RuleMatchResult[] = [];

  for (const rule of DIAGNOSTIC_RULES) {
    try {
      if (rule.match(ctx)) {
        const result = rule.evaluate(ctx);
        matchedResults.push(result);
      }
    } catch {
      // Keep engine resilient if any individual rule errors out
    }
  }

  // If no rule matched
  if (matchedResults.length === 0) {
    return formatUnhandledReport(
      'no-rule',
      lang === 'tr'
        ? `Bu olay imzasi icin kural tabaninda eslesen kural bulunamadi (${targetEvent.provider} - Olay Kimligi: ${targetEvent.eventId ?? 'Bilinmiyor'}).`
        : `No rule in the knowledge base matched this event signature (${targetEvent.provider} - Event ID: ${targetEvent.eventId ?? 'Unknown'}).`,
      lang
    );
  }

  // Pick best result (prefer sufficient over insufficient, high confidence over low)
  const bestMatch = matchedResults.sort((a, b) => {
    const scoreA = (a.evidenceStatus === 'sufficient' ? 20 : 0) + (a.confidence === 'high' ? 10 : 5);
    const scoreB = (b.evidenceStatus === 'sufficient' ? 20 : 0) + (b.confidence === 'high' ? 10 : 5);
    return scoreB - scoreA;
  })[0];

  return formatDiagnosticReport(bestMatch, lang, 'RULE_ENGINE');
}
