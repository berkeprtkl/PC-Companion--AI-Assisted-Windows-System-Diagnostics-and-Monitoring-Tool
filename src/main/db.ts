import { DatabaseSync } from 'node:sqlite';

/**
 * Opens (and migrates) the local SQLite database.
 * Uses Node's built-in `node:sqlite` (available in Electron's Node runtime), so no native
 * module compilation / Visual Studio Build Tools are required.
 */
export function openDatabase(file: string): DatabaseSync {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      uid TEXT NOT NULL UNIQUE,
      origin TEXT NOT NULL,
      ts INTEGER NOT NULL,
      channel TEXT NOT NULL,
      provider TEXT NOT NULL,
      event_id INTEGER,
      level TEXT NOT NULL,
      kind TEXT NOT NULL,
      process_name TEXT,
      error_code TEXT,
      message TEXT NOT NULL,
      reviewed INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_events_ts ON events(ts DESC);
    CREATE TABLE IF NOT EXISTS snapshots (
      event_id INTEGER PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
      captured_at INTEGER NOT NULL,
      samples_json TEXT NOT NULL,
      related_json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS steps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      result TEXT NOT NULL DEFAULT 'pending',
      note TEXT NOT NULL DEFAULT '',
      ts INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS chat_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER REFERENCES events(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK(role IN ('user', 'assistant')),
      content TEXT NOT NULL,
      demo INTEGER NOT NULL DEFAULT 0,
      ts INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_chat_event_id ON chat_messages(event_id, id);
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);
  try { db.exec('ALTER TABLE chat_messages ADD COLUMN source TEXT;'); } catch { /* ignore if column already exists */ }
  return db;
}
