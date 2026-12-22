import { NextRequest, NextResponse } from 'next/server'
import { getDb } from '@/lib/db'

export async function GET(request: NextRequest) {
  try {
    const daysParam = Number(request.nextUrl.searchParams.get('days') ?? '365')
    const days = Number.isFinite(daysParam) && daysParam > 0 ? Math.min(daysParam, 3650) : 365

    const since = new Date()
    since.setDate(since.getDate() - days)
    const sinceStr = since.toISOString().split('T')[0]

    const db = getDb()
    const rows = db
      .prepare('SELECT date, task_count FROM activity_logs WHERE date >= ? ORDER BY date ASC')
      .all(sinceStr)

    return NextResponse.json(
      rows.map(r => ({
        date: String(r.date),
        task_count: Number(r.task_count ?? 0),
      }))
    )
  } catch (error) {
    console.error('GET /api/activity error:', error)
    return NextResponse.json({ error: 'Failed to load activity' }, { status: 500 })
  }
}
