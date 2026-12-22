import { NextResponse } from 'next/server'
import { getAgentManager } from '@/lib/agent-session'

export async function POST() {
  const stopped = getAgentManager().interrupt()
  return NextResponse.json({ ok: stopped })
}
