import { app, ipcMain, shell, type BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { CH } from '../shared/ipc';
import type { AiChatResult, CollectorStatus } from '../shared/types';
import { aiStatus, callChat, demoReply, loadAiEnv } from './ai';
import { evaluateDiagnosis } from './diagnostics';
import { buildDiagnosticContext } from './diagnosticContext';
import type { EventCollector } from './eventCollector';
import type { EventStore } from './eventStore';
import type { SystemMonitor } from './monitor';
import type { SettingsStore } from './settings';
import { SettingsSchema } from './settings';

const idSchema = z.number().int().nonnegative();
const langSchema = z.enum(['tr', 'en']);
const filterSchema = z.object({
  search: z.string().max(200).optional(),
  origin: z.enum(['windows', 'app', 'all']).optional(),
  kind: z.enum(['app-crash', 'app-hang', 'app-error', 'wer', 'system-error', 'hardware', 'other', 'all']).optional(),
  level: z.enum(['info', 'warning', 'error', 'critical', 'all']).optional(),
  onlyUnreviewed: z.boolean().optional(),
  limit: z.number().int().min(1).max(1000).optional(),
});
const chatSchema = z.object({
  messages: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(8000) })).min(1).max(60),
  eventId: idSchema.nullable().optional(),
  lang: langSchema,
});
const stepResult = z.enum(['pending', 'worked', 'no-change', 'worse']);

export interface Services {
  store: EventStore;
  monitor: SystemMonitor;
  collector: EventCollector;
  settings: SettingsStore;
  getWindow: () => BrowserWindow | null;
  dataDir: string;
  clearDatabase: () => void;
}

/** Every handler validates its input with zod; failures reject instead of reaching services. */
export function registerIpc(s: Services): void {
  const aiDirs = () => [app.getPath('userData'), process.cwd(), app.getAppPath()];
  const handle = <A extends z.ZodTypeAny, R>(channel: string, schema: A, fn: (args: z.infer<A>) => R | Promise<R>) =>
    ipcMain.handle(channel, (_e, ...raw) => fn(schema.parse(raw)));

  handle(CH.getHardware, z.tuple([]), () => s.monitor.hardware);
  handle(CH.getLatestSample, z.tuple([]), () => s.monitor.buffer.latest());
  handle(CH.getHistory, z.tuple([]), () => s.monitor.buffer.all());

  handle(CH.listEvents, z.tuple([filterSchema]), ([f]) => s.store.list(f));
  handle(CH.getEvent, z.tuple([idSchema]), ([id]) => {
    const event = s.store.get(id);
    if (!event) return null;
    const snapshot = s.store.getSnapshot(id);
    const related = snapshot ? snapshot.relatedEventIds.map((rid) => s.store.get(rid)).filter((e) => e !== null) : [];
    return { event, snapshot, related };
  });
  handle(CH.markReviewed, z.tuple([idSchema, z.boolean()]), ([id, r]) => s.store.markReviewed(id, r));
  handle(CH.scanNow, z.tuple([]), (): Promise<CollectorStatus> => s.collector.scanNow());
  handle(CH.getCollectorStatus, z.tuple([]), () => s.collector.status);

  handle(CH.getSettings, z.tuple([]), () => s.settings.get());
  handle(CH.setSettings, z.tuple([SettingsSchema.partial()]), ([p]) => s.settings.set(p));
  handle(CH.getAiStatus, z.tuple([]), () => {
    const { env, envPath } = loadAiEnv(aiDirs());
    return aiStatus(env, envPath);
  });

  const context = (eventId: number | null | undefined, lang: 'tr' | 'en') => {
    const event = eventId != null ? s.store.get(eventId) : null;
    const snap = event ? s.store.getSnapshot(event.id) : null;
    return buildDiagnosticContext({
      event, snapshot: snap?.samples ?? null, latest: s.monitor.buffer.latest(), hardware: s.monitor.hardware, lang,
    });
  };
  handle(CH.previewAiContext, z.tuple([idSchema.nullable(), langSchema]), ([id, lang]) => context(id, lang));
  handle(CH.listChatMessages, z.tuple([idSchema.nullable()]), ([id]) => s.store.listChatMessages(id));
  handle(CH.addChatMessage, z.tuple([idSchema.nullable(), z.object({
    role: z.enum(['user', 'assistant']), content: z.string().min(1).max(8000), demo: z.boolean().optional(), source: z.enum(['DEMO', 'RULE_ENGINE', 'AI_ASSISTED']).optional(),
  })]), ([id, message]) => { s.store.addChatMessage(id, message); });

  handle(CH.aiChat, z.tuple([chatSchema]), async ([req]): Promise<AiChatResult> => {
    const settings = s.settings.get();
    const event = req.eventId != null ? s.store.get(req.eventId) : null;

    // 1. DEMO MODE: preserve exact prior behavior
    if (settings.aiMode === 'demo') {
      const demoRes = demoReply(req.lang, { messages: req.messages, event });
      return { ...demoRes, source: 'DEMO' };
    }

    // 2. LIVE MODE: Evaluate rule-based diagnostic engine first
    const relatedEvents = event ? s.store.around(event.ts, 120_000, event.id) : [];
    const snap = event ? s.store.getSnapshot(event.id) : null;
    const diagnosis = evaluateDiagnosis({
      targetEvent: event,
      relatedEvents,
      hardware: s.monitor.hardware,
      latestSample: s.monitor.buffer.latest(),
      metricSnapshot: snap?.samples ?? null,
      lang: req.lang,
    });

    // A. Motor yeterli kanita sahipse:
    // Sonucu kendi kural ve bilgi tabanindan uret, Groq cagirma!
    if (diagnosis.evidenceStatus === 'sufficient' && !diagnosis.canFallbackToAi && diagnosis.formattedMarkdown) {
      return {
        ok: true,
        text: diagnosis.formattedMarkdown,
        demo: false,
        source: 'RULE_ENGINE',
      };
    }

    // B. Motor yeterli kanita sahip degilse (eksik, celiskili, kural disi veya genel soru):
    // Groq'a otomatik gec; motorun bulgularini, belirsizlikleri ve olay verilerini ilet.
    const { env, envPath } = loadAiEnv(aiDirs());
    if (!aiStatus(env, envPath).configured) return { ok: false, error: 'no-key' };
    if (!settings.aiConsentGiven) return { ok: false, error: 'no-consent' };

    let baseContext = context(req.eventId, req.lang);
    if (diagnosis.aiHandoffNotes) {
      baseContext += '\n\n' + diagnosis.aiHandoffNotes;
    }

    const aiRes = await callChat(env, req.lang, baseContext, req.messages);
    if (aiRes.ok) {
      return { ...aiRes, source: 'AI_ASSISTED' };
    }
    return aiRes;
  });

  handle(CH.listSteps, z.tuple([idSchema.nullable()]), ([id]) => s.store.listSteps(id));
  handle(CH.addStep, z.tuple([idSchema.nullable(), z.string().min(1).max(300)]), ([id, title]) => s.store.addStep(id, title));
  handle(CH.updateStep, z.tuple([idSchema, stepResult, z.string().max(1000)]), ([id, r, note]) => s.store.updateStep(id, r, note));
  handle(CH.clearSteps, z.tuple([idSchema.nullable()]), ([id]) => s.store.clearSteps(id));

  handle(CH.clearAppData, z.tuple([]), () => {
    s.clearDatabase();
    s.settings.reset();
    s.monitor.buffer.clear();
  });
  handle(CH.openExternalDoc, z.tuple([z.enum(['env-example', 'data-folder'])]), async ([kind]) => {
    if (kind === 'data-folder') { await shell.openPath(s.dataDir); return; }
    const target = path.join(app.getPath('userData'), '.env');
    if (!fs.existsSync(target)) {
      const example = [app.getAppPath(), process.cwd()].map((d) => path.join(d, '.env.example')).find((p) => fs.existsSync(p));
      if (example) fs.copyFileSync(example, target);
    }
    await shell.openPath(fs.existsSync(target) ? target : app.getPath('userData'));
  });
}
