import type { EventKind, HardwareInfo, MetricSample, PcEvent, Severity, Lang } from '../../shared/types';

export type DiagnosticSource = 'DEMO' | 'RULE_ENGINE' | 'AI_ASSISTED';

export type IssueCategory =
  | 'unexpected-shutdown'
  | 'hardware-whea'
  | 'display-gpu-reset'
  | 'disk-storage'
  | 'app-crash-hang'
  | 'unknown';

export type EvidenceStatus =
  | 'sufficient'    // Evidence is complete, verified, and supports a direct deterministic diagnosis
  | 'insufficient'  // Vital evidence is missing or ambiguous (e.g. Kernel-Power 41 with no BugCheck code)
  | 'conflicting'   // Contradictory signals found across events or metrics
  | 'no-rule';      // No rule in knowledge base matches this event signature

export type ConfidenceLevel = 'high' | 'medium' | 'low';

export interface CorrelatedEvidence {
  event: PcEvent;
  relation: string; // e.g. "TDR reset occurred 3 seconds before crash"
  timeDiffMs: number;
}

export interface RuleEvaluationContext {
  targetEvent: PcEvent;
  relatedEvents: PcEvent[];
  hardware: HardwareInfo | null;
  latestSample: MetricSample | null;
  metricSnapshot: MetricSample[] | null;
  lang: Lang;
}

export interface DiagnosticRule {
  id: string;
  category: IssueCategory;
  name: { tr: string; en: string };
  description: { tr: string; en: string };
  /** Evaluates whether this rule applies to the given context */
  match: (ctx: RuleEvaluationContext) => boolean;
  /** Executes the diagnostic logic and produces findings */
  evaluate: (ctx: RuleEvaluationContext) => RuleMatchResult;
}

export interface RuleMatchResult {
  ruleId: string;
  category: IssueCategory;
  evidenceStatus: EvidenceStatus;
  confidence: ConfidenceLevel;
  canProduceDefinitiveDiagnosis: boolean;
  summary: { tr: string; en: string };
  whatHappened: { tr: string; en: string };
  verifiedFacts: { tr: string[]; en: string[] };
  likelyCauses: { tr: string[]; en: string[] };
  uncertainties: { tr: string[]; en: string[] };
  safeSteps: { tr: string[]; en: string[] };
  knownLimitations: { tr: string; en: string };
}

export interface DiagnosticReport {
  source: DiagnosticSource;
  category: IssueCategory;
  evidenceStatus: EvidenceStatus;
  confidence: ConfidenceLevel;
  matchedRuleId: string | null;
  summary: string;
  explanation: string;
  supportingEvidence: string[];
  missingEvidence: string[];
  steps: string[];
  canFallbackToAi: boolean;
  /** Ready-to-render Markdown text conforming to the 5-step UI guidance format */
  formattedMarkdown: string;
  /** Structured context to pass to Groq if falling back to AI */
  aiHandoffNotes?: string;
}
