import fs from 'node:fs';

// 1. ipc.ts (shared)
let ipcShared = fs.readFileSync('src/shared/ipc.ts', 'utf-8');
if (!ipcShared.includes('clearSteps:')) {
  ipcShared = ipcShared.replace(
    updateStep: 'steps:update',,
    updateStep: 'steps:update',\n clearSteps: 'steps:clear',
  );
  fs.writeFileSync('src/shared/ipc.ts', ipcShared, 'utf-8');
  console.log('src/shared/ipc.ts updated');
}

// 2. types.ts
let types = fs.readFileSync('src/shared/types.ts', 'utf-8');
if (!types.includes('clearSteps(')) {
  types = types.replace(
    updateStep(id: number, result: TroubleshootStep['result'], note: string): Promise<void>;,
    updateStep(id: number, result: TroubleshootStep['result'], note: string): Promise<void>;\n clearSteps(eventId: number | null): Promise<void>;
  );
  fs.writeFileSync('src/shared/types.ts', types, 'utf-8');
  console.log('src/shared/types.ts updated');
}

// 3. eventStore.ts
let store = fs.readFileSync('src/main/eventStore.ts', 'utf-8');
if (!store.includes('clearSteps(')) {
  store = store.replace(
    updateStep(id: number, result: TroubleshootStep['result'], note: string): void {\n this.db.prepare('UPDATE steps SET result = ?, note = ? WHERE id = ?').run(result, note, id);\n },
    updateStep(id: number, result: TroubleshootStep['result'], note: string): void {\n this.db.prepare('UPDATE steps SET result = ?, note = ? WHERE id = ?').run(result, note, id);\n }\n clearSteps(eventId: number | null): void {\n if (eventId === null) {\n this.db.prepare('DELETE FROM steps WHERE event_id IS NULL').run();\n } else {\n this.db.prepare('DELETE FROM steps WHERE event_id = ?').run(eventId);\n }\n }
  );
  fs.writeFileSync('src/main/eventStore.ts', store, 'utf-8');
  console.log('src/main/eventStore.ts updated');
}

// 4. ipc.ts (main)
let ipcMain = fs.readFileSync('src/main/ipc.ts', 'utf-8');
if (!ipcMain.includes('CH.clearSteps')) {
  ipcMain = ipcMain.replace(
    handle(CH.updateStep, z.tuple([idSchema, stepResult, z.string().max(1000)]), ([id, r, note]) => s.store.updateStep(id, r, note));,
    handle(CH.updateStep, z.tuple([idSchema, stepResult, z.string().max(1000)]), ([id, r, note]) => s.store.updateStep(id, r, note));\n handle(CH.clearSteps, z.tuple([idSchema.nullable()]), ([id]) => s.store.clearSteps(id));
  );
  fs.writeFileSync('src/main/ipc.ts', ipcMain, 'utf-8');
  console.log('src/main/ipc.ts updated');
}

// 5. preload/index.ts
let preload = fs.readFileSync('src/preload/index.ts', 'utf-8');
if (!preload.includes('clearSteps:')) {
  preload = preload.replace(
    updateStep: (id, result, note) => invoke(CH.updateStep, id, result, note),,
    updateStep: (id, result, note) => invoke(CH.updateStep, id, result, note),\n clearSteps: (id) => invoke(CH.clearSteps, id),
  );
  fs.writeFileSync('src/preload/index.ts', preload, 'utf-8');
  console.log('src/preload/index.ts updated');
}
