import type { Lang } from '../../shared/types';
import type { DiagnosticReport, RuleMatchResult } from './types';

export function formatDiagnosticReport(
  match: RuleMatchResult,
  lang: Lang,
  source: 'RULE_ENGINE' | 'AI_ASSISTED' = 'RULE_ENGINE'
): DiagnosticReport {
  const isTr = lang === 'tr';
  const summary = isTr ? match.summary.tr : match.summary.en;
  const whatHappened = isTr ? match.whatHappened.tr : match.whatHappened.en;
  const verifiedFacts = isTr ? match.verifiedFacts.tr : match.verifiedFacts.en;
  const likelyCauses = isTr ? match.likelyCauses.tr : match.likelyCauses.en;
  const uncertainties = isTr ? match.uncertainties.tr : match.uncertainties.en;
  const steps = isTr ? match.safeSteps.tr : match.safeSteps.en;
  const limitations = isTr ? match.knownLimitations.tr : match.knownLimitations.en;

  const header = isTr
    ? '[KURAL TABANLI UZMAN SISTEM TESHIŞ RAPORU]'
    : '[RULE-BASED EXPERT DIAGNOSTIC REPORT]';

  const s1Title = isTr ? '1. Ne oldu?' : '1. What happened?';
  const s2Title = isTr ? '2. Neleri biliyoruz? (Dogrulanmis Kanitlar)' : '2. What we know (Verified Evidence)';
  const s3Title = isTr ? '3. Olası Nedenler:' : '3. Likely Causes:';
  const s4Title = isTr ? '4. Belirsizlikler ve Sinirlamalar:' : '4. Uncertainties & Limitations:';
  const s5Title = isTr ? '5. Adım Adım Güvenli Çözüm:' : '5. Step-by-Step Safe Resolution:';
  const s6Title = isTr ? '6. Bilinen Sinirlamalar:' : '6. Known Diagnostic Boundary:';

  const lines: string[] = [
    header,
    '',
    s1Title,
    whatHappened,
    '',
    s2Title,
    ...verifiedFacts.map(f => '• ' + f),
    '',
    s3Title,
    ...likelyCauses.map(c => '• ' + c),
    '',
    s4Title,
    ...uncertainties.map(u => '• ' + u),
    '',
    s5Title,
    ...steps.map(st => '• ' + st),
    '',
    s6Title,
    limitations,
  ];

  const formattedMarkdown = lines.join('\n');

  const aiHandoffNotes = [
    '=== RULE-BASED DIAGNOSTIC ENGINE FINDINGS ===',
    `Rule ID: ${match.ruleId} (${match.category})`,
    `Evidence Status: ${match.evidenceStatus}`,
    `Confidence: ${match.confidence}`,
    `Summary: ${summary}`,
    `Uncertainties/Gaps: ${uncertainties.join('; ')}`,
    'INSTRUCTION: Do not contradict these verified facts. Do not invent missing logs. State clearly what is known vs. unknown.',
  ].join('\n');

  const canFallbackToAi = match.evidenceStatus !== 'sufficient';

  return {
    source,
    category: match.category,
    evidenceStatus: match.evidenceStatus,
    confidence: match.confidence,
    matchedRuleId: match.ruleId,
    summary,
    explanation: whatHappened,
    supportingEvidence: verifiedFacts,
    missingEvidence: uncertainties,
    steps,
    canFallbackToAi,
    formattedMarkdown,
    aiHandoffNotes,
  };
}

export function formatUnhandledReport(
  reason: 'no-rule' | 'conflicting' | 'insufficient',
  detail: string,
  lang: Lang
): DiagnosticReport {
  const isTr = lang === 'tr';
  const summary = isTr
    ? `Kural motoru bu olay icin ${reason === 'conflicting' ? 'celiskili' : 'yetersiz'} kanit tespit etti; analiz yapay zekaya aktarilacak.`
    : `Rule engine identified ${reason} evidence; escalating to AI assistance.`;

  const aiHandoffNotes = [
    '=== RULE-BASED DIAGNOSTIC ENGINE TRIAGE ===',
    `Status: ${reason}`,
    `Detail: ${detail}`,
    'Please analyze the provided facts and hardware context objectively. Identify what is verified vs. speculation.',
  ].join('\n');

  return {
    source: 'RULE_ENGINE',
    category: 'unknown',
    evidenceStatus: reason,
    confidence: 'low',
    matchedRuleId: null,
    summary,
    explanation: detail,
    supportingEvidence: [],
    missingEvidence: [detail],
    steps: [],
    canFallbackToAi: true,
    formattedMarkdown: '',
    aiHandoffNotes,
  };
}
