import { Task, SessionTaskSet, TaskCategory } from '@/types'

const WARMUP_TYPES = ['rapid_fire_qa', 'shadowing_drill', 'paraphrase_sprint']
const INPUT_TYPES = ['video_listening', 'tech_news_react', 'podcast_listening', 'quote_reaction']
const INTERACTIVE_TYPES = ['ai_conversation', 'devils_advocate', 'information_gap', 'news_discussion']
const EXPRESSION_TYPES = ['phrase_activation', 'collocation_builder', 'natural_expression', 'discourse_marker_drill', 'social_formula', 'instant_recall']
const OUTPUT_TYPES = ['impromptu_speak', 'situation_survival']

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)]
}

function pickDistinct<T extends { id: string }>(arr: T[], n: number, exclude: Set<string>): T[] {
  const pool = arr.filter(t => !exclude.has(t.id))
  const shuffled = [...pool].sort(() => Math.random() - 0.5)
  return shuffled.slice(0, n)
}

export async function buildSession(): Promise<SessionTaskSet> {
  const res = await fetch('/api/tasks', { cache: 'no-store' })
  if (!res.ok) {
    throw new Error('タスクの読み込みに失敗しました。')
  }
  const tasks = (await res.json()) as Task[]

  if (!tasks || tasks.length === 0) {
    throw new Error('タスクが見つかりません。ダッシュボードからタスクを生成してください。')
  }

  const byType = (types: string[]) => tasks.filter((t: Task) => types.includes(t.type))

  const warmupPool = byType(WARMUP_TYPES)
  const inputPool = byType(INPUT_TYPES)
  const interactivePool = byType(INTERACTIVE_TYPES)
  const expressionPool = byType(EXPRESSION_TYPES)
  const outputPool = byType(OUTPUT_TYPES)

  if (!warmupPool.length || !inputPool.length || !interactivePool.length || !expressionPool.length || !outputPool.length) {
    throw new Error('タスクが不足しています。ダッシュボードからタスクを生成してください。')
  }

  const warmup = pick(warmupPool)
  const input = pick(inputPool)
  const used = new Set([warmup.id, input.id])
  const [interactive] = pickDistinct(interactivePool, 1, used)
  used.add(interactive.id)
  const [expression] = pickDistinct(expressionPool, 1, used)
  used.add(expression.id)
  const [output] = pickDistinct(outputPool, 1, used)

  return { warmup, input, interactive, expression, output }
}

export async function getTaskCount(): Promise<number> {
  const res = await fetch('/api/tasks?mode=count', { cache: 'no-store' })
  if (!res.ok) return 0
  const data = (await res.json()) as { count?: number }
  return data.count ?? 0
}

export function getTaskLabel(type: string): string {
  const labels: Record<string, string> = {
    rapid_fire_qa: 'Rapid-Fire Q&A',
    shadowing_drill: 'Shadowing Drill',
    paraphrase_sprint: 'Paraphrase Sprint',
    video_listening: 'Video Listening',
    tech_news_react: 'Tech News React',
    podcast_listening: 'Podcast Listening',
    quote_reaction: 'Quote Reaction',
    ai_conversation: 'AI Conversation',
    devils_advocate: "Devil's Advocate",
    information_gap: 'Information Gap',
    news_discussion: 'News Discussion',
    phrase_activation: 'Phrase Activation',
    collocation_builder: 'Collocation Builder',
    natural_expression: 'Natural Expression',
    discourse_marker_drill: 'Discourse Marker Drill',
    social_formula: 'Social Formula',
    instant_recall: 'Instant Recall',
    impromptu_speak: 'Impromptu Speak',
    situation_survival: 'Situation Survival',
  }
  return labels[type] || type
}

export function getTaskEstimatedMinutes(type: string): number {
  const mins: Record<string, number> = {
    rapid_fire_qa: 2,
    shadowing_drill: 2,
    paraphrase_sprint: 2,
    video_listening: 4,
    tech_news_react: 3,
    podcast_listening: 4,
    quote_reaction: 2,
    ai_conversation: 3,
    devils_advocate: 3,
    information_gap: 3,
    news_discussion: 3,
    phrase_activation: 2,
    collocation_builder: 2,
    natural_expression: 2,
    discourse_marker_drill: 2,
    social_formula: 2,
    instant_recall: 2,
    impromptu_speak: 3,
    situation_survival: 3,
  }
  return mins[type] ?? 3
}

export function getCategoryLabel(category: TaskCategory): string {
  const labels: Record<TaskCategory, string> = {
    warmup: 'Warmup',
    input: 'Input',
    interactive: 'Interactive',
    expression: 'Expression',
    output: 'Output',
  }
  return labels[category]
}

export function getCategoryColor(category: TaskCategory): string {
  const colors: Record<TaskCategory, string> = {
    warmup: 'bg-amber-100 text-amber-800 border-amber-200',
    input: 'bg-blue-100 text-blue-800 border-blue-200',
    interactive: 'bg-purple-100 text-purple-800 border-purple-200',
    expression: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    output: 'bg-rose-100 text-rose-800 border-rose-200',
  }
  return colors[category]
}
