import crypto from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { callAgyJson } from '@/lib/agy'
import { getDb } from '@/lib/db'
import { buildGeneratePrompt } from '@/lib/prompts'
import { CURATED_VIDEOS, pickRandomVideo } from '@/lib/ted-talks'

const CATEGORY_MAP: Record<string, string> = {
  rapid_fire_qa: 'warmup',
  shadowing_drill: 'warmup',
  paraphrase_sprint: 'warmup',
  video_listening: 'input',
  quote_reaction: 'input',
  ai_conversation: 'interactive',
  devils_advocate: 'interactive',
  information_gap: 'interactive',
  phrase_activation: 'expression',
  collocation_builder: 'expression',
  natural_expression: 'expression',
  discourse_marker_drill: 'expression',
  social_formula: 'expression',
  instant_recall: 'expression',
  impromptu_speak: 'output',
  situation_survival: 'output',
}

const CATEGORY_TASK_TYPES: Record<string, string[]> = {
  warmup: ['rapid_fire_qa', 'shadowing_drill', 'paraphrase_sprint'],
  input: ['quote_reaction'],
  interactive: ['ai_conversation', 'devils_advocate', 'information_gap'],
  expression: ['phrase_activation', 'collocation_builder', 'natural_expression', 'discourse_marker_drill', 'social_formula', 'instant_recall'],
  output: ['impromptu_speak', 'situation_survival'],
}

const DEFAULT_ROUNDS = 5
const CATEGORIES_PER_ROUND = 2
const CONCURRENCY = 3

const TASK_SCHEMA = {
  type: 'object',
  properties: {
    difficulty: { type: 'integer' },
    content: { type: 'object' },
  },
  required: ['difficulty', 'content'],
}

function pickOne<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)]
}

function pickDistinct<T>(arr: T[], n: number): T[] {
  const shuffled = [...arr].sort(() => Math.random() - 0.5)
  return shuffled.slice(0, n)
}

function buildVideoTasks() {
  const usedIds: string[] = []
  return Array.from({ length: 3 }, () => {
    const video = pickRandomVideo(usedIds)
    usedIds.push(video.youtube_id)
    return {
      type: 'video_listening',
      category: 'input',
      difficulty: 1,
      content: {
        youtube_id: video.youtube_id,
        title: video.title,
        speaker: video.speaker,
        channel: video.channel,
        question: video.question,
      },
    }
  })
}

async function generateOneTask(type: string) {
  const prompt = buildGeneratePrompt(type)
  const parsed = await callAgyJson<{ difficulty?: number; content: unknown }>({
    prompt,
    jsonSchema: TASK_SCHEMA,
  })

  return {
    type,
    category: CATEGORY_MAP[type],
    content: parsed.content,
    difficulty: parsed.difficulty ?? 1,
  }
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({})) as { rounds?: number }
  const rounds = typeof body.rounds === 'number' && body.rounds > 0 && body.rounds <= 15
    ? body.rounds
    : DEFAULT_ROUNDS

  const db = getDb()
  const insert = db.prepare(
    'INSERT INTO tasks (id, type, category, content, difficulty, created_at, active) VALUES (?, ?, ?, ?, ?, ?, 1)'
  )
  const now = new Date().toISOString()

  let totalAdded = 0
  const errors: string[] = []

  // 1. Curated video_listening tasks
  for (const vt of buildVideoTasks()) {
    try {
      insert.run(crypto.randomUUID(), vt.type, vt.category, JSON.stringify(vt.content), vt.difficulty, now)
      totalAdded += 1
    } catch (e) {
      errors.push(`video_listening insert failed: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  // 2. Pick task types across rounds and generate with bounded concurrency
  const categories = Object.keys(CATEGORY_TASK_TYPES)
  const typesToGenerate: string[] = []
  for (let r = 0; r < rounds; r++) {
    for (const cat of pickDistinct(categories, CATEGORIES_PER_ROUND)) {
      typesToGenerate.push(pickOne(CATEGORY_TASK_TYPES[cat]))
    }
  }

  for (let i = 0; i < typesToGenerate.length; i += CONCURRENCY) {
    const batch = typesToGenerate.slice(i, i + CONCURRENCY)
    const results = await Promise.allSettled(batch.map(t => generateOneTask(t)))

    results.forEach((res, idx) => {
      const type = batch[idx]
      if (res.status === 'fulfilled') {
        try {
          const row = res.value
          insert.run(
            crypto.randomUUID(),
            row.type,
            row.category,
            JSON.stringify(row.content),
            row.difficulty,
            new Date().toISOString()
          )
          totalAdded += 1
        } catch (e) {
          errors.push(`Insert failed for [${type}]: ${e instanceof Error ? e.message : String(e)}`)
        }
      } else {
        errors.push(`Generation failed for [${type}]: ${res.reason instanceof Error ? res.reason.message : String(res.reason)}`)
      }
    })
  }

  if (totalAdded === 0) {
    return NextResponse.json(
      { error: errors.join('\n') || 'すべてのタスクで生成に失敗しました' },
      { status: 500 }
    )
  }

  return NextResponse.json({
    added: totalAdded,
    warnings: errors.length > 0 ? errors : undefined,
  })
}

export { CURATED_VIDEOS }
