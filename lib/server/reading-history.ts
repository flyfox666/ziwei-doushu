import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

let database: DatabaseSync | undefined;

export function readingHistory(): DatabaseSync {
  if (database) return database;
  const directory = path.join(process.cwd(), 'data', 'history');
  mkdirSync(directory, { recursive: true });
  const db = new DatabaseSync(path.join(directory, 'readings.sqlite'));
  try {
    db.exec(`
      PRAGMA busy_timeout=5000;
      PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS readings (
        id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('single', 'pair')),
        title TEXT NOT NULL, snapshot TEXT NOT NULL, updatedAt INTEGER NOT NULL
      );
    `);
  } catch (error) {
    db.close();
    throw error;
  }
  database = db;
  return db;
}

export const missingReading = () => Response.json({ error: '这条记录已删除或不存在' }, { status: 404 });
