import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { AppSettings } from '../shared/types';

export const SettingsSchema = z.object({
  lang: z.enum(['tr', 'en']),
  theme: z.enum(['dark', 'light']).default('dark'),
  aiConsentGiven: z.boolean(),
  aiMode: z.enum(['live', 'demo']),
});

export const DEFAULT_SETTINGS: AppSettings = { lang: 'tr', theme: 'dark', aiConsentGiven: false, aiMode: 'live' };

export class SettingsStore {
  private current: AppSettings;
  constructor(private readonly file: string) {
    this.current = this.load();
  }
  private load(): AppSettings {
    try {
      const parsed = SettingsSchema.safeParse({ ...DEFAULT_SETTINGS, ...JSON.parse(fs.readFileSync(this.file, 'utf8')) });
      if (parsed.success) return parsed.data;
    } catch { /* first run or corrupt file → defaults */ }
    return { ...DEFAULT_SETTINGS };
  }
  get(): AppSettings { return { ...this.current }; }
  set(patch: Partial<AppSettings>): AppSettings {
    const next = SettingsSchema.parse({ ...this.current, ...patch });
    this.current = next;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(next, null, 2));
    return this.get();
  }
  reset(): AppSettings {
    try { fs.rmSync(this.file, { force: true }); } catch { /* ignore */ }
    this.current = { ...DEFAULT_SETTINGS };
    return this.get();
  }
}
