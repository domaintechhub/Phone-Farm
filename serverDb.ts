import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  AnalyticsSavedView,
  AnalyticsScheduledReport,
  AuditLogEntry,
  AuthRole,
  DeviceSession,
  SessionPreset,
} from './src/types.ts';

let db: DatabaseSync | null = null;

export function getDbPath(): string {
  const configured = (process.env.PHONEFARM_DB_PATH || '').trim();
  if (configured) return path.resolve(configured);
  return path.resolve(process.cwd(), 'data', 'phonefarm.db');
}

export function initDatabase(): DatabaseSync {
  if (db) return db;
  const dbPath = getDbPath();
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const instance = new DatabaseSync(dbPath);
  instance.exec('PRAGMA journal_mode = WAL;');
  instance.exec('PRAGMA synchronous = NORMAL;');
  instance.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      data_json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS presets (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      data_json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS saved_views (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      data_json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS scheduled_reports (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      next_run_at INTEGER NOT NULL,
      data_json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      timestamp INTEGER NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      target TEXT,
      detail TEXT,
      request_id TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_audit_ts ON audit_logs(timestamp DESC);
    CREATE INDEX IF NOT EXISTS idx_sessions_created ON sessions(created_at ASC);
  `);
  db = instance;
  return instance;
}

const MAX_PERSISTED_SESSIONS = 1500;

export function loadPersistedSessions(): DeviceSession[] {
  const database = initDatabase();
  const stmt = database.prepare('SELECT data_json FROM sessions ORDER BY created_at ASC LIMIT ?');
  const rows = stmt.all(MAX_PERSISTED_SESSIONS) as Array<{ data_json: string }>;
  const out: DeviceSession[] = [];
  for (const row of rows) {
    try {
      const parsed = JSON.parse(row.data_json) as DeviceSession;
      if (parsed && typeof parsed.id === 'string') {
        out.push(parsed);
      }
    } catch {
      // skip corrupt row
    }
  }
  return out;
}

export function persistSessionsSnapshot(sessionsMap: Map<string, DeviceSession>): void {
  const database = initDatabase();
  const now = Date.now();
  database.exec('BEGIN IMMEDIATE;');
  try {
    database.exec('DELETE FROM sessions;');
    const insert = database.prepare(
      'INSERT OR REPLACE INTO sessions (id, created_at, updated_at, data_json) VALUES (?, ?, ?, ?)'
    );
    let count = 0;
    for (const session of sessionsMap.values()) {
      if (count >= MAX_PERSISTED_SESSIONS) break;
      // Strip volatile large frame PNG from persisted row to keep DB compact
      const copy: DeviceSession = { ...session };
      delete copy.lastFramePng;
      if (copy.activityLog && copy.activityLog.length > 20) {
        copy.activityLog = copy.activityLog.slice(0, 20);
      }
      insert.run(session.id, session.createdAt, now, JSON.stringify(copy));
      count += 1;
    }
    database.exec('COMMIT;');
  } catch (err) {
    database.exec('ROLLBACK;');
    throw err;
  }
}

export function deletePersistedSession(id: string): void {
  const database = initDatabase();
  database.prepare('DELETE FROM sessions WHERE id = ?').run(id);
}

export function clearPersistedSessions(): void {
  const database = initDatabase();
  database.exec('DELETE FROM sessions;');
}

export function listPresetsFromDb(): SessionPreset[] {
  const database = initDatabase();
  const rows = database
    .prepare('SELECT data_json FROM presets ORDER BY created_at DESC LIMIT 100')
    .all() as Array<{ data_json: string }>;
  const out: SessionPreset[] = [];
  for (const r of rows) {
    try {
      out.push(JSON.parse(r.data_json) as SessionPreset);
    } catch {
      // ignore
    }
  }
  return out;
}

export function savePresetToDb(preset: SessionPreset): void {
  const database = initDatabase();
  database
    .prepare('INSERT OR REPLACE INTO presets (id, name, created_at, data_json) VALUES (?, ?, ?, ?)')
    .run(preset.id, preset.name, preset.createdAt, JSON.stringify(preset));
}

export function deletePresetFromDb(id: string): void {
  const database = initDatabase();
  database.prepare('DELETE FROM presets WHERE id = ?').run(id);
}

export function listSavedViewsFromDb(): AnalyticsSavedView[] {
  const database = initDatabase();
  const rows = database
    .prepare('SELECT data_json FROM saved_views ORDER BY created_at DESC LIMIT 100')
    .all() as Array<{ data_json: string }>;
  return rows.flatMap((r) => {
    try {
      return [JSON.parse(r.data_json) as AnalyticsSavedView];
    } catch {
      return [];
    }
  });
}

export function saveAnalyticsViewToDb(view: AnalyticsSavedView): void {
  const database = initDatabase();
  database
    .prepare(
      'INSERT OR REPLACE INTO saved_views (id, name, created_at, data_json) VALUES (?, ?, ?, ?)'
    )
    .run(view.id, view.name, view.createdAt, JSON.stringify(view));
}

export function deleteAnalyticsViewFromDb(id: string): void {
  const database = initDatabase();
  database.prepare('DELETE FROM saved_views WHERE id = ?').run(id);
}

export function listScheduledReportsFromDb(): AnalyticsScheduledReport[] {
  const database = initDatabase();
  const rows = database
    .prepare('SELECT data_json FROM scheduled_reports ORDER BY next_run_at ASC LIMIT 50')
    .all() as Array<{ data_json: string }>;
  return rows.flatMap((r) => {
    try {
      return [JSON.parse(r.data_json) as AnalyticsScheduledReport];
    } catch {
      return [];
    }
  });
}

export function saveScheduledReportToDb(report: AnalyticsScheduledReport): void {
  const database = initDatabase();
  database
    .prepare(
      'INSERT OR REPLACE INTO scheduled_reports (id, name, next_run_at, data_json) VALUES (?, ?, ?, ?)'
    )
    .run(report.id, report.name, report.nextRunAt, JSON.stringify(report));
}

export function deleteScheduledReportFromDb(id: string): void {
  const database = initDatabase();
  database.prepare('DELETE FROM scheduled_reports WHERE id = ?').run(id);
}

export function appendAuditLogToDb(entry: {
  actorRole: AuthRole;
  action: string;
  target?: string;
  detail?: string;
  requestId?: string;
}): AuditLogEntry {
  const database = initDatabase();
  const row: AuditLogEntry = {
    id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: Date.now(),
    actorRole: entry.actorRole,
    action: entry.action,
    ...(entry.target ? { target: entry.target.slice(0, 140) } : {}),
    ...(entry.detail ? { detail: entry.detail.slice(0, 240) } : {}),
    ...(entry.requestId ? { requestId: entry.requestId } : {}),
  };
  database
    .prepare(
      'INSERT INTO audit_logs (id, timestamp, actor_role, action, target, detail, request_id) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .run(
      row.id,
      row.timestamp,
      row.actorRole,
      row.action,
      row.target || null,
      row.detail || null,
      row.requestId || null
    );
  database.exec(
    'DELETE FROM audit_logs WHERE id NOT IN (SELECT id FROM audit_logs ORDER BY timestamp DESC LIMIT 500);'
  );
  return row;
}

export function listAuditLogsFromDb(limit = 100): AuditLogEntry[] {
  const database = initDatabase();
  const safeLimit = Math.max(1, Math.min(250, limit));
  const rows = database
    .prepare(
      'SELECT id, timestamp, actor_role, action, target, detail, request_id FROM audit_logs ORDER BY timestamp DESC LIMIT ?'
    )
    .all(safeLimit) as Array<{
    id: string;
    timestamp: number;
    actor_role: AuthRole;
    action: string;
    target: string | null;
    detail: string | null;
    request_id: string | null;
  }>;
  return rows.map((r) => ({
    id: r.id,
    timestamp: r.timestamp,
    actorRole: r.actor_role,
    action: r.action,
    ...(r.target ? { target: r.target } : {}),
    ...(r.detail ? { detail: r.detail } : {}),
    ...(r.request_id ? { requestId: r.request_id } : {}),
  }));
}
