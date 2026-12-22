import { NextRequest, NextResponse } from 'next/server'
import { getDb, rowToTask } from '@/lib/db'

export async function GET(request: NextRequest) {
  try {
    const db = getDb()
    const mode = request.nextUrl.searchParams.get('mode')

    if (mode === 'count') {
      const row = db.prepare('SELECT COUNT(*) AS cnt FROM tasks WHERE active = 1').get() as
        | { cnt: number }
        | undefined
      return NextResponse.json({ count: row?.cnt ?? 0 })
    }

    const rows = db.prepare('SELECT * FROM tasks WHERE active = 1 ORDER BY created_at DESC').all()
    return NextResponse.json(rows.map(rowToTask))
  } catch (error) {
    console.error('GET /api/tasks error:', error)
    return NextResponse.json({ error: 'Failed to load tasks' }, { status: 500 })
  }
}
