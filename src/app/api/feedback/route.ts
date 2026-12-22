import { NextRequest, NextResponse } from 'next/server'
import { callAgyJson } from '@/lib/agy'
import { buildFeedbackPrompt } from '@/lib/prompts'

const PER_TURN_SCHEMA = {
  type: 'object',
  properties: {
    corrections: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          original: { type: 'string' },
          corrected: { type: 'string' },
        },
        required: ['original', 'corrected'],
      },
    },
  },
  required: ['corrections'],
}

const FEEDBACK_SCHEMA = {
  type: 'object',
  properties: {
    corrected_text: { type: 'string' },
    corrections: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          original: { type: 'string' },
          corrected: { type: 'string' },
          reason_ja: { type: 'string' },
        },
        required: ['original', 'corrected', 'reason_ja'],
      },
    },
    saveable_phrases: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          phrase: { type: 'string' },
          meaning_ja: { type: 'string' },
        },
        required: ['phrase', 'meaning_ja'],
      },
    },
    overall_comment_ja: { type: 'string' },
    ideal_answer: { type: 'string' },
  },
  required: ['corrections', 'saveable_phrases', 'overall_comment_ja', 'ideal_answer'],
}

export async function POST(request: NextRequest) {
  try {
    const { task_type, context } = (await request.json()) as {
      task_type: string
      context: Record<string, unknown>
    }

    const prompt = buildFeedbackPrompt(task_type, context)
    const jsonSchema = task_type === 'per_turn_correction' ? PER_TURN_SCHEMA : FEEDBACK_SCHEMA

    const feedback = await callAgyJson<Record<string, unknown>>({
      prompt,
      jsonSchema,
    })

    return NextResponse.json(feedback)
  } catch (error) {
    console.error('feedback error:', error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to get feedback' },
      { status: 500 }
    )
  }
}
