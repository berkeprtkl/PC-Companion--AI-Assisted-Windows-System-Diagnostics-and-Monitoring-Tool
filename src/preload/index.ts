import { contextBridge, ipcRenderer } from 'electron';
import { CH } from '../shared/ipc';
import type { CompanionApi } from '../shared/types';

const invoke = <T>(channel: string, ...args: unknown[]) => ipcRenderer.invoke(channel, ...args) as Promise<T>;
const subscribe = <T>(channel: string, cb: (payload: T) => void) => {
  const handler = (_e: unknown, payload: T) => cb(payload);
  ipcRenderer.on(channel, handler);
  return () => { ipcRenderer.removeListener(channel, handler); };
};

/** The ONLY surface the renderer gets: a fixed set of typed functions (no raw ipcRenderer, no Node). */
const api: CompanionApi = {
  getHardware: () => invoke(CH.getHardware),
  getLatestSample: () => invoke(CH.getLatestSample),
  getHistory: () => invoke(CH.getHistory),
  onSample: (cb) => subscribe(CH.sample, cb),

  listEvents: (f) => invoke(CH.listEvents, f),
  getEvent: (id) => invoke(CH.getEvent, id),
  markReviewed: (id, r) => invoke(CH.markReviewed, id, r),
  scanNow: () => invoke(CH.scanNow),
  getCollectorStatus: () => invoke(CH.getCollectorStatus),
  onEventsChanged: (cb) => subscribe<void>(CH.eventsChanged, () => cb()),

  getSettings: () => invoke(CH.getSettings),
  setSettings: (p) => invoke(CH.setSettings, p),
  getAiStatus: () => invoke(CH.getAiStatus),
  aiChat: (req) => invoke(CH.aiChat, req),
  previewAiContext: (id, lang) => invoke(CH.previewAiContext, id, lang),
  listChatMessages: (id) => invoke(CH.listChatMessages, id),
  addChatMessage: (id, message) => invoke(CH.addChatMessage, id, message),

  listSteps: (id) => invoke(CH.listSteps, id),
  addStep: (id, title) => invoke(CH.addStep, id, title),
  updateStep: (id, result, note) => invoke(CH.updateStep, id, result, note),
  clearSteps: (id) => invoke(CH.clearSteps, id),

  clearAppData: () => invoke(CH.clearAppData),
  openExternalDoc: (kind) => invoke(CH.openExternalDoc, kind),
};

contextBridge.exposeInMainWorld('companion', api);
