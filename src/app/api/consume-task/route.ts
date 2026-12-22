import { NextRequest, NextResponse } from 'next/server'
import { getDb } from '@/lib/db'

// Removes a task from the pool as soon as the learner engages with its first
// part (first sub-answer submitted / first chat message sent) — not just on
// full completion — so a partially-seen task never resurfaces in a later
// session. Idempotent: deleting an already-gone id is a silent no-op.
export async function POST(request: NextRequest) {
  const { taskId } = await request.json()
  if (!taskId) return NextResponse.json({ error: 'taskId required' }, { status: 400 })

  const db = getDb()
  db.prepare('DELETE FROM tasks WHERE id = ?').run(taskId)
  return NextResponse.json({ ok: true })
}
