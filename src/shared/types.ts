/** Types shared by main, preload and renderer. No Node/Electron imports here. */

export type Lang = 'tr' | 'en';
export type Theme = 'dark' | 'light';

export type Severity = 'info' | 'warning' | 'error' | 'critical';
export type EventKind = 'app-crash' | 'app-hang' | 'app-error' | 'wer' | 'system-error' | 'hardware' | 'other';
export type EventOrigin = 'windows' | 'app';

export interface SensorValue {
  /** 'ok' = value valid, 'unavailable' = hardware/driver does not expose it, 'denied' = needs elevation. */
  status: 'ok' | 'unavailable' | 'denied';
  value: number | null;
}

export interface MetricSample {
  ts: number; // epoch ms
  cpuLoad: SensorValue;
  cpuSpeedGhz: SensorValue;
  ramUsedPct: SensorValue;
  ramUsedBytes: number;
  ramTotalBytes: number;
  gpuLoad: SensorValue;
  gpuTemp: SensorValue;
  cpuTemp: SensorValue;
  diskUsedPct: SensorValue;
}

export interface DiskInfo { mount: string; fs: string; sizeBytes: number; usedBytes: number; freeBytes: number; usedPct: number }

export interface HardwareInfo {
  os: string;
  osBuild: string;
  hostname: string;
  cpuModel: string;
  cpuCores: number;
  gpuModels: string[];
  motherboard: string;
  disks: DiskInfo[];
  updatedAt: number;
}

export interface PcEvent {
  id: number;
  uid: string; // dedup key
  origin: EventOrigin;
  ts: number;
  channel: string; // Application / System / PCCompanion
  provider: string;
  eventId: number | null;
  level: Severity;
  kind: EventKind;
  processName: string | null;
  errorCode: string | null;
  message: string; // original message (may be truncated)
  reviewed: boolean;
  hasSnapshot: boolean;
}

export interface EventFilter {
  search?: string;
  origin?: EventOrigin | 'all';
  kind?: EventKind | 'all';
  level?: Severity | 'all';
  onlyUnreviewed?: boolean;
  limit?: number;
}

export interface EventSnapshot {
  eventId: number;
  capturedAt: number;
  samples: MetricSample[];
  /** Windows events within +/- window around the event (ids). */
  relatedEventIds: number[];
}

export type CollectorStatus =
  | { state: 'idle' }
  | { state: 'ok'; lastScanAt: number; newEvents: number }
  | { state: 'denied'; channel: string; message: string; lastScanAt: number }
  | { state: 'error'; message: string; lastScanAt: number };

export interface AppSettings {
  lang: Lang;
  theme: Theme;
  aiConsentGiven: boolean;
  aiMode: 'live' | 'demo';
}

export interface AiConfigStatus {
  configured: boolean;
  provider: string;
  model: string;
  baseUrl: string;
  envPath: string;
}

export type DiagnosticSource = 'DEMO' | 'RULE_ENGINE' | 'AI_ASSISTED';

export interface ChatMessage { role: 'user' | 'assistant'; content: string; demo?: boolean; source?: DiagnosticSource; }

export interface AiChatRequest {
  messages: ChatMessage[];
  eventId?: number | null;
  lang: Lang;
}

export interface AiChatResult {
  ok: boolean;
  text?: string;
  demo?: boolean;
  source?: DiagnosticSource;
  error?: 'no-key' | 'no-consent' | 'network' | 'api' | 'invalid';
  detail?: string;
  /** What was sent (for transparency in the UI). */
  sentContext?: string;
}

export interface TroubleshootStep {
  id: number;
  eventId: number | null;
  title: string;
  result: 'pending' | 'worked' | 'no-change' | 'worse';
  note: string;
  ts: number;
}

export interface CompanionApi {
  getHardware(): Promise<HardwareInfo>;
  getLatestSample(): Promise<MetricSample | null>;
  getHistory(): Promise<MetricSample[]>;
  onSample(cb: (s: MetricSample) => void): () => void;

  listEvents(filter: EventFilter): Promise<PcEvent[]>;
  getEvent(id: number): Promise<{ event: PcEvent; snapshot: EventSnapshot | null; related: PcEvent[] } | null>;
  markReviewed(id: number, reviewed: boolean): Promise<void>;
  scanNow(): Promise<CollectorStatus>;
  getCollectorStatus(): Promise<CollectorStatus>;
  onEventsChanged(cb: () => void): () => void;

  getSettings(): Promise<AppSettings>;
  setSettings(patch: Partial<AppSettings>): Promise<AppSettings>;
  getAiStatus(): Promise<AiConfigStatus>;
  aiChat(req: AiChatRequest): Promise<AiChatResult>;
  previewAiContext(eventId: number | null, lang: Lang): Promise<string>;
  listChatMessages(eventId: number | null): Promise<ChatMessage[]>;
  addChatMessage(eventId: number | null, message: ChatMessage): Promise<void>;

  listSteps(eventId: number | null): Promise<TroubleshootStep[]>;
  addStep(eventId: number | null, title: string): Promise<TroubleshootStep>;
  updateStep(id: number, result: TroubleshootStep['result'], note: string): Promise<void>;
  clearSteps(eventId: number | null): Promise<void>;

  clearAppData(): Promise<void>;
  openExternalDoc(kind: 'env-example' | 'data-folder'): Promise<void>;
}
