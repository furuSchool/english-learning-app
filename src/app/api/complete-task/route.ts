import crypto from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { getDb } from '@/lib/db'

export async function POST(request: NextRequest) {
  try {
    const { taskId, taskType, transcript } = await request.json()
    const now = new Date().toISOString()
    const today = now.split('T')[0]

    const db = getDb()

    db.prepare(
      'INSERT INTO task_completions (id, task_id, task_type, transcript, completed_at) VALUES (?, ?, ?, ?, ?)'
    ).run(crypto.randomUUID(), taskId ?? null, taskType, transcript ?? null, now)

    db.prepare(
      `INSERT INTO activity_logs (date, task_count, created_at)
       VALUES (?, 1, ?)
       ON CONFLICT(date) DO UPDATE SET task_count = activity_logs.task_count + 1`
    ).run(today, now)

    if (taskId) {
      db.prepare('DELETE FROM tasks WHERE id = ?').run(taskId)
    }

    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('complete-task error:', error)
    return NextResponse.json({ error: 'Failed to record completion' }, { status: 500 })
  }
}
