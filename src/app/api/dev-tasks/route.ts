import { NextResponse } from 'next/server'
import { getDb, rowToTask } from '@/lib/db'

export async function GET() {
  if (process.env.NODE_ENV === 'production') {
    return NextResponse.json({ error: 'Not available in production' }, { status: 403 })
  }

  try {
    const db = getDb()
    const rows = db.prepare('SELECT * FROM tasks WHERE active = 1 ORDER BY type').all()
    return NextResponse.json(rows.map(rowToTask))
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
