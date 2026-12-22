import { NextRequest, NextResponse } from 'next/server'
import { callAgyText } from '@/lib/agy'
import { CHAT_SYSTEM_PROMPTS } from '@/lib/prompts'
import { ChatMessage } from '@/types'

export async function POST(request: NextRequest) {
  try {
    const { taskType, taskContent, messages } = (await request.json()) as {
      taskType: string
      taskContent: Record<string, unknown>
      messages: ChatMessage[]
    }

    const systemPromptFn = CHAT_SYSTEM_PROMPTS[taskType]
    if (!systemPromptFn) {
      return NextResponse.json({ error: 'Unknown interactive task type' }, { status: 400 })
    }

    const systemPrompt = systemPromptFn(taskContent)
    const transcript = messages
      .map(m => `${m.role === 'user' ? 'Learner' : 'You'}: ${m.content}`)
      .join('\n')

    const prompt = `${systemPrompt}

Conversation so far:
${transcript}

Reply as "You" with your next conversational message ONLY (no speaker prefix, no markdown).`

    const reply = await callAgyText({ prompt })
    return NextResponse.json({ reply })
  } catch (error) {
    console.error('chat error:', error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to get AI response' },
      { status: 500 }
    )
  }
}
