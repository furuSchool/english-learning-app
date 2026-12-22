import { NextRequest, NextResponse } from 'next/server'
import { getAgentManager } from '@/lib/agent-session'

export async function POST(request: NextRequest) {
  try {
    const { id, allow } = (await request.json()) as { id?: string; allow?: boolean }
    if (!id || typeof allow !== 'boolean') {
      return NextResponse.json({ error: 'id and allow required' }, { status: 400 })
    }

    const ok = getAgentManager().answerPermission(id, allow)
    if (!ok) {
      return NextResponse.json({ error: 'Permission request not found' }, { status: 404 })
    }
    return NextResponse.json({ ok: true })
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
