import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { DEV_FIXTURES } from '@/lib/dev-fixtures'
import type { Task, TaskCategory, TaskContent, TaskType } from '@/types'

const DATA_DIR = path.join(process.cwd(), 'data')
export const DB_PATH = path.join(DATA_DIR, 'english-app.db')

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  category TEXT NOT NULL,
  content TEXT NOT NULL,
  difficulty INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS task_completions (
  id TEXT PRIMARY KEY,
  task_id TEXT,
  task_type TEXT NOT NULL,
  transcript TEXT,
  completed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS learned_expressions (
  id TEXT PRIMARY KEY,
  phrase TEXT NOT NULL,
  meaning_ja TEXT,
  task_type TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS activity_logs (
  date TEXT PRIMARY KEY,
  task_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`

declare global {
  var __englishAppDb: DatabaseSync | undefined
}

function seedInitialTasks(db: DatabaseSync): void {
  const row = db.prepare('SELECT COUNT(*) AS cnt FROM tasks').get() as { cnt: number } | undefined
  if ((row?.cnt ?? 0) > 0) return

  const now = new Date().toISOString()
  const insert = db.prepare(
    'INSERT INTO tasks (id, type, category, content, difficulty, created_at, active) VALUES (?, ?, ?, ?, ?, ?, 1)'
  )

  for (const fixture of DEV_FIXTURES) {
    insert.run(
      crypto.randomUUID(),
      fixture.type,
      fixture.category,
      JSON.stringify(fixture.content),
      fixture.difficulty,
      now
    )
  }

  // Extra live-task placeholders matching migration.sql
  const liveSeeds: Array<[TaskType, TaskCategory, number]> = [
    ['tech_news_react', 'input', 1],
    ['tech_news_react', 'input', 1],
    ['podcast_listening', 'input', 2],
    ['news_discussion', 'interactive', 2],
  ]
  for (const [type, category, difficulty] of liveSeeds) {
    insert.run(crypto.randomUUID(), type, category, JSON.stringify({ live: true }), difficulty, now)
  }
}

function ensureV2ExerciseSeeds(db: DatabaseSync): void {
  const done = db.prepare("SELECT value FROM agent_state WHERE key = 'migration_v2_exercises'").get()
  if (done) return

  const now = new Date().toISOString()
  const insert = db.prepare(
    'INSERT INTO tasks (id, type, category, content, difficulty, created_at, active) VALUES (?, ?, ?, ?, ?, ?, 1)'
  )
  for (const type of ['instant_recall', 'paraphrase_sprint'] as const) {
    const existing = db.prepare('SELECT COUNT(*) AS cnt FROM tasks WHERE type = ?').get(type) as { cnt: number } | undefined
    if ((existing?.cnt ?? 0) === 0) {
      const fixture = DEV_FIXTURES.find(t => t.type === type)
      if (fixture) {
        insert.run(
          crypto.randomUUID(),
          fixture.type,
          fixture.category,
          JSON.stringify(fixture.content),
          fixture.difficulty,
          now
        )
      }
    }
  }
  db.prepare("INSERT OR REPLACE INTO agent_state (key, value) VALUES ('migration_v2_exercises', '1')").run()
}

let v2SeedChecked = false

export function getDb(): DatabaseSync {
  const existing = globalThis.__englishAppDb
  if (existing) {
    if (!v2SeedChecked) {
      v2SeedChecked = true
      ensureV2ExerciseSeeds(existing)
    }
    return existing
  }

  fs.mkdirSync(DATA_DIR, { recursive: true })
  const db = new DatabaseSync(DB_PATH)
  db.exec('PRAGMA journal_mode = WAL;')
  db.exec(SCHEMA_SQL)
  seedInitialTasks(db)
  ensureV2ExerciseSeeds(db)
  v2SeedChecked = true

  globalThis.__englishAppDb = db
  return db
}

export function rowToTask(row: Record<string, unknown>): Task {
  return {
    id: String(row.id),
    type: String(row.type) as TaskType,
    category: String(row.category) as TaskCategory,
    content: JSON.parse(String(row.content)) as TaskContent,
    difficulty: Number(row.difficulty ?? 1),
    created_at: String(row.created_at),
    active: Boolean(row.active),
  }
}
