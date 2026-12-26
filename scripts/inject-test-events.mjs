import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';

const dbPath = path.join(process.env.APPDATA, 'pc-companion', 'pc-companion.db');
console.log('Connecting to database:', dbPath);

const db = new DatabaseSync(dbPath);
db.exec('PRAGMA journal_mode = WAL;');

const now = Date.now();

const mockEvents = [
  {
    uid: 'mock:app-crash:cyberpunk',
    origin: 'windows',
    ts: now - 1000 * 60 * 3, // 3 dk once
    channel: 'Application',
    provider: 'Application Error',
    event_id: 1000,
    level: 'error',
    kind: 'app-crash',
    process_name: 'Cyberpunk2077.exe',
    error_code: '0xc0000005',
    message: '[Yapay Hata] Hata veren uygulama adi: Cyberpunk2077.exe, surum: 2.1.0.0, hata veren modul: Cyberpunk2077.exe, ozel durum kodu: 0xc0000005, hata uzakligi: 0x00000000021a8b90.',
  },
  {
    uid: 'mock:app-hang:photoshop',
    origin: 'windows',
    ts: now - 1000 * 60 * 7, // 7 dk once
    channel: 'Application',
    provider: 'Application Hang',
    event_id: 1002,
    level: 'warning',
    kind: 'app-hang',
    process_name: 'Photoshop.exe',
    error_code: null,
    message: '[Yapay Hata] Photoshop.exe programi Windows ile etkilesimi durdurdu ve kapatildi. Islem Kimligi: 3412. Sonlandirma Zaman Asimi: 12.',
  },
  {
    uid: 'mock:hardware:display-tdr',
    origin: 'windows',
    ts: now - 1000 * 60 * 12, // 12 dk once
    channel: 'System',
    provider: 'Display',
    event_id: 4101,
    level: 'warning',
    kind: 'hardware',
    process_name: null,
    error_code: null,
    message: '[Yapay Hata] nvlddmkm goruntu surucusu yanit vermeyi kesti ve basariyla bu durumdan kurtuldu.',
  },
  {
    uid: 'mock:hardware:whea-cpu',
    origin: 'windows',
    ts: now - 1000 * 60 * 18, // 18 dk once
    channel: 'System',
    provider: 'Microsoft-Windows-WHEA-Logger',
    event_id: 18,
    level: 'error',
    kind: 'hardware',
    process_name: null,
    error_code: null,
    message: '[Yapay Hata] Onemli bir donanim hatasi olustu. Bilesen: Islemci Cekirdegi (Processor Core), Hata Kaynagi: Machine Check Exception.',
  },
  {
    uid: 'mock:hardware:disk-bad-block',
    origin: 'windows',
    ts: now - 1000 * 60 * 24, // 24 dk once
    channel: 'System',
    provider: 'disk',
    event_id: 7,
    level: 'error',
    kind: 'hardware',
    process_name: null,
    error_code: null,
    message: '[Yapay Hata] \\Device\\Harddisk0\\DR0 aygitinda bozuk bir blok (bad block) var.',
  },
  {
    uid: 'mock:system-error:kp41',
    origin: 'windows',
    ts: now - 1000 * 60 * 30, // 30 dk once
    channel: 'System',
    provider: 'Microsoft-Windows-Kernel-Power',
    event_id: 41,
    level: 'critical',
    kind: 'system-error',
    process_name: null,
    error_code: 'BugcheckCode 0',
    message: '[Yapay Hata] Sistem duzgun kapatilmadan yeniden baslatilmis. Bu hatanin nedeni sistemin yanit vermeyi durdurmasi veya beklenmeyen bir guc kesintisi olabilir.',
  },
  {
    uid: 'mock:app-error:discord',
    origin: 'windows',
    ts: now - 1000 * 60 * 35, // 35 dk once
    channel: 'Application',
    provider: 'Discord Updater',
    event_id: 100,
    level: 'error',
    kind: 'app-error',
    process_name: 'Discord.exe',
    error_code: 'ERR_CONNECTION_TIMED_OUT',
    message: '[Yapay Hata] Discord guncelleme sunucusuna baglanirken zaman asimina ugradi. Baglanti koptu: ERR_CONNECTION_TIMED_OUT.',
  },
  {
    uid: 'mock:wer:valorant',
    origin: 'windows',
    ts: now - 1000 * 60 * 40, // 40 dk once
    channel: 'Application',
    provider: 'Windows Error Reporting',
    event_id: 1001,
    level: 'warning',
    kind: 'wer',
    process_name: 'Valorant.exe',
    error_code: 'APPCRASH',
    message: '[Yapay Hata] Hata demeti 1849204123, tur 5, Olay Adi: APPCRASH, Yanit: Kullanilamiyor, P1: Valorant.exe, P2: 1.0.0, P3: ntdll.dll.',
  },
  {
    uid: 'mock:other:pc-companion',
    origin: 'app',
    ts: now - 1000 * 60 * 45, // 45 dk once
    channel: 'PCCompanion',
    provider: 'PC Companion',
    event_id: null,
    level: 'info',
    kind: 'other',
    process_name: 'PC Companion',
    error_code: 'SENSOR_PROBE_TEST',
    message: '[Yapay Hata] PC Companion dahili hata ayiklama ve teshis mekanizmasi test bildirimi.',
  },
];

const insertStmt = db.prepare(`
  INSERT INTO events (uid, origin, ts, channel, provider, event_id, level, kind, process_name, error_code, message, reviewed)
  VALUES (@uid, @origin, @ts, @channel, @provider, @event_id, @level, @kind, @process_name, @error_code, @message, 0)
  ON CONFLICT(uid) DO UPDATE SET
    ts = excluded.ts,
    message = excluded.message,
    level = excluded.level,
    kind = excluded.kind;
`);

let inserted = 0;
for (const ev of mockEvents) {
  insertStmt.run(ev);
  inserted++;
}

console.log(`Successfully injected/updated ${inserted} test events across all error kinds into ${dbPath}`);
