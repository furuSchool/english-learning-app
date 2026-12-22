import { NextRequest, NextResponse } from 'next/server'
import { getDb } from '@/lib/db'

export async function GET() {
  try {
    const db = getDb()
    const rows = db
      .prepare('SELECT id, phrase, meaning_ja, task_type, created_at FROM learned_expressions ORDER BY created_at DESC')
      .all()

    return NextResponse.json(
      rows.map(r => ({
        id: String(r.id),
        user_id: 'local',
        phrase: String(r.phrase),
        meaning_ja: r.meaning_ja ? String(r.meaning_ja) : null,
        task_type: r.task_type ? String(r.task_type) : null,
        created_at: String(r.created_at),
      }))
    )
  } catch (error) {
    console.error('GET /api/phrases error:', error)
    return NextResponse.json({ error: 'Failed to load phrases' }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const id = request.nextUrl.searchParams.get('id')
    if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })

    const db = getDb()
    db.prepare('DELETE FROM learned_expressions WHERE id = ?').run(id)
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('DELETE /api/phrases error:', error)
    return NextResponse.json({ error: 'Failed to delete phrase' }, { status: 500 })
  }
}
