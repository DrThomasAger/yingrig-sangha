// D1-compatible SQLite adapter for Node.js (uses built-in node:sqlite on Node 22.5+, falls back to better-sqlite3).
// Allows worker/src/*.js to run unchanged on Namecheap Shared Hosting / standard Node.js servers.

import fs from 'node:fs';
import path from 'node:path';

async function openRawDatabase(dbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  try {
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(dbPath);
    return { db, driver: 'node:sqlite' };
  } catch (nativeErr) {
    try {
      const mod = await import('better-sqlite3');
      const Database = mod.default || mod;
      const db = new Database(dbPath);
      return { db, driver: 'better-sqlite3' };
    } catch (fallbackErr) {
      throw new Error(
        `No SQLite driver available (node:sqlite failed: ${nativeErr.message}; better-sqlite3 failed: ${fallbackErr.message})`
      );
    }
  }
}

function normalizeRow(row) {
  if (!row || typeof row !== 'object') return row;
  // Convert BigInt values (if any) to Number to match Cloudflare D1 JSON semantics
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    out[k] = typeof v === 'bigint' ? Number(v) : v;
  }
  return out;
}

function bindValue(v) {
  if (v === undefined) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  return v;
}

class D1PreparedStatement {
  constructor(db, sql, params = []) {
    this._db = db;
    this._sql = sql;
    this._params = params;
  }

  bind(...params) {
    return new D1PreparedStatement(this._db, this._sql, params.map(bindValue));
  }

  _execSync(mode) {
    const stmt = this._db.prepare(this._sql);
    if (mode === 'first') {
      const row = stmt.get(...this._params);
      return row === undefined ? null : normalizeRow(row);
    }
    if (mode === 'all') {
      const rows = stmt.all(...this._params).map(normalizeRow);
      return { results: rows, success: true, meta: {} };
    }
    const info = stmt.run(...this._params);
    return {
      success: true,
      meta: {
        changes: Number(info?.changes ?? 0),
        last_row_id: Number(info?.lastInsertRowid ?? 0),
      },
    };
  }

  async first(colName) {
    const row = this._execSync('first');
    if (row === null) return null;
    if (colName !== undefined) return row[colName];
    return row;
  }

  async all() {
    return this._execSync('all');
  }

  async run() {
    return this._execSync('run');
  }
}

export async function createD1Database(dbPath, migrationSqlPath) {
  const { db, driver } = await openRawDatabase(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 5000;');

  if (migrationSqlPath && fs.existsSync(migrationSqlPath)) {
    const sql = fs.readFileSync(migrationSqlPath, 'utf8');
    db.exec(sql);
  }

  return {
    driver,
    raw: db,
    prepare(sql) {
      return new D1PreparedStatement(db, sql);
    },
    async batch(statements) {
      const results = [];
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const st of statements) {
          const isSelect = /^\s*(SELECT|PRAGMA|WITH)\b/i.test(st._sql) || /\bRETURNING\b/i.test(st._sql);
          results.push(st._execSync(isSelect ? 'all' : 'run'));
        }
        db.exec('COMMIT');
        return results;
      } catch (err) {
        try {
          db.exec('ROLLBACK');
        } catch {}
        throw err;
      }
    },
    async exec(sql) {
      db.exec(sql);
      return { count: 1 };
    },
    close() {
      db.close();
    },
  };
}
