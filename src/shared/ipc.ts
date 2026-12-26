/** IPC channel names shared by main and preload. Only these channels are exposed to the renderer. */
export const CH = {
  getHardware: 'hw:get',
  getLatestSample: 'metrics:latest',
  getHistory: 'metrics:history',
  sample: 'metrics:sample', // main -> renderer push
  listEvents: 'events:list',
  getEvent: 'events:get',
  markReviewed: 'events:review',
  scanNow: 'events:scan',
  getCollectorStatus: 'events:status',
  eventsChanged: 'events:changed', // main -> renderer push
  getSettings: 'settings:get',
  setSettings: 'settings:set',
  getAiStatus: 'ai:status',
  aiChat: 'ai:chat',
  previewAiContext: 'ai:preview',
  listChatMessages: 'ai:history',
  addChatMessage: 'ai:history:add',
  listSteps: 'steps:list',
  addStep: 'steps:add',
  updateStep: 'steps:update',
  clearSteps: 'steps:clear',
  clearAppData: 'data:clear',
  openExternalDoc: 'doc:open',
} as const;
