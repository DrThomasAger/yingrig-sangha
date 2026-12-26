// Composable zero-dependency Cloudflare D1 adapter backed by Node 22 built-in node:sqlite (WAL).
// Runs worker/src/index.js verbatim on Namecheap Shared Hosting, Google Cloud Run, Docker, or any Linux/Windows host.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

function normalizeParam(v) {
  if (v === undefined) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  return v;
}

class SqliteStatement {
  constructor(db, sql, params = []) {
    this._db = db;
    this._sql = sql;
    this._params = params;
  }

  bind(...args) {
    return new SqliteStatement(this._db, this._sql, args.map(normalizeParam));
  }

  _runSync() {
    const stmt = this._db.prepare(this._sql);
    const trimmed = this._sql.trim().toUpperCase();
    const returnsRows = /^(SELECT|WITH|PRAGMA)\b/.test(trimmed) || /\bRETURNING\b/i.test(this._sql);
    if (returnsRows) {
      const results = stmt.all(...this._params);
      return { success: true, results, meta: { changes: results.length } };
    }
    const info = stmt.run(...this._params);
    return {
      success: true,
      results: [],
      meta: {
        changes: Number(info.changes || 0),
        last_row_id: Number(info.lastInsertRowid || 0),
      },
    };
  }

  async first(colName) {
    const stmt = this._db.prepare(this._sql);
    const row = stmt.get(...this._params);
    if (!row) return null;
    if (colName !== undefined) return row[colName] ?? null;
    return { ...row };
  }

  async all() {
    const stmt = this._db.prepare(this._sql);
    const rows = stmt.all(...this._params).map((r) => ({ ...r }));
    return { success: true, results: rows, meta: { changes: 0 } };
  }

  async run() {
    return this._runSync();
  }
}

export function openD1Sqlite(dbFilePath, migrationsDir) {
  fs.mkdirSync(path.dirname(dbFilePath), { recursive: true });
  const db = new DatabaseSync(dbFilePath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA synchronous = NORMAL;');

  if (migrationsDir && fs.existsSync(migrationsDir)) {
    const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
    for (const file of files) {
      db.exec(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
    }
  }

  return {
    raw: db,
    path: dbFilePath,
    prepare(sql) {
      return new SqliteStatement(db, sql);
    },
    async batch(statements) {
      const results = [];
      db.exec('BEGIN IMMEDIATE;');
      try {
        for (const s of statements) {
          results.push(s._runSync());
        }
        db.exec('COMMIT;');
      } catch (err) {
        try { db.exec('ROLLBACK;'); } catch {}
        throw err;
      }
      return results;
    },
    async exec(sql) {
      db.exec(sql);
      return { count: 1 };
    },
    hotBackupTo(destPath) {
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
      const safe = destPath.replace(/'/g, "''");
      db.exec(`VACUUM INTO '${safe}';`);
      return destPath;
    },
    close() {
      db.close();
    },
  };
}
