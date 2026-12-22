import crypto from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { getDb } from '@/lib/db'

export async function POST(request: NextRequest) {
  try {
    const { phrase, meaning_ja, task_type } = await request.json()
    if (!phrase?.trim()) return NextResponse.json({ error: 'No phrase' }, { status: 400 })

    const db = getDb()
    db.prepare(
      'INSERT INTO learned_expressions (id, phrase, meaning_ja, task_type, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(
      crypto.randomUUID(),
      phrase.trim(),
      meaning_ja ?? null,
      task_type ?? null,
      new Date().toISOString()
    )

    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('save-phrase error:', error)
    return NextResponse.json({ error: 'Failed to save' }, { status: 500 })
  }
}
