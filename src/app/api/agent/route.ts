import { NextRequest, NextResponse } from 'next/server'
import { getAgentManager } from '@/lib/agent-session'

export async function GET() {
  const manager = getAgentManager()
  return NextResponse.json({
    items: manager.getItems(),
    busy: manager.busy,
    conversationId: manager.getConversationId(),
  })
}

export async function POST(request: NextRequest) {
  try {
    const { message, context, model, mode } = (await request.json()) as {
      message?: string
      context?: string
      model?: string
      mode?: 'default' | 'auto'
    }

    const trimmed = message?.trim()
    if (!trimmed) {
      return NextResponse.json({ error: 'message required' }, { status: 400 })
    }

    const manager = getAgentManager()
    manager.startTurn({
      userDisplay: trimmed,
      contextSummary: context,
      model,
      mode: mode === 'default' ? 'default' : 'auto',
    })

    return NextResponse.json({ ok: true })
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    const status = msg.includes('応答中') ? 409 : 500
    return NextResponse.json({ error: msg }, { status })
  }
}

export async function DELETE() {
  try {
    getAgentManager().clear()
    return NextResponse.json({ ok: true })
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    return NextResponse.json({ error: msg }, { status: 409 })
  }
}
