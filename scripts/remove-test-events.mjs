import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';

const dbPath = path.join(process.env.APPDATA, 'pc-companion', 'pc-companion.db');
console.log('Connecting to database:', dbPath);

const db = new DatabaseSync(dbPath);
const stmt = db.prepare("DELETE FROM events WHERE uid LIKE 'mock:%' OR message LIKE '[Yapay Hata]%';");
const result = stmt.run();
console.log(`Successfully removed ${result.changes ?? 0} test events from database.`);
