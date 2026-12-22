import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, type ChildProcess } from 'node:child_process'

export const DEFAULT_LIGHT_MODEL = process.env.AGY_LIGHT_MODEL || 'gemini-helium-low'
export const DEFAULT_AGENT_MODEL = process.env.AGY_AGENT_MODEL || 'gemini-helium-medium'

export function resolveAgyBin(): string {
  const candidates = [
    process.env.AGY_PATH,
    path.join(os.homedir(), '.local', 'bin', 'agy'),
    '/opt/homebrew/bin/agy',
    '/usr/local/bin/agy',
  ].filter((p): p is string => Boolean(p))

  for (const p of candidates) {
    if (fs.existsSync(p)) return p
  }
  return 'agy'
}

export function buildAgyEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env }
  // Ensure local subscription auth is used rather than any API key env override
  delete env.GEMINI_API_KEY
  delete env.GOOGLE_API_KEY
  delete env.ANTHROPIC_API_KEY

  const extraBins = [
    path.join(os.homedir(), '.local', 'bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
  ]
  const currentPath = env.PATH || ''
  env.PATH = [...extraBins, currentPath].filter(Boolean).join(':')
  return env
}

interface AgyPrintResult {
  conversation_id?: string
  status?: string
  response?: string
  error?: string
  structured_output?: unknown
}

export async function runAgyPrint({
  prompt,
  model = DEFAULT_LIGHT_MODEL,
  jsonSchema,
  cwd = os.tmpdir(),
  timeoutMs = 90_000,
}: {
  prompt: string
  model?: string
  jsonSchema?: Record<string, unknown>
  cwd?: string
  timeoutMs?: number
}): Promise<AgyPrintResult> {
  const bin = resolveAgyBin()
  const args = [
    '-p',
    prompt,
    '--model',
    model,
    '--output-format',
    'json',
    '--disable-slash-commands',
  ]
  if (jsonSchema) {
    args.push('--json-schema', JSON.stringify(jsonSchema))
  }

  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      cwd,
      env: buildAgyEnv(),
      stdio: ['ignore', 'pipe', 'pipe'],
    })

    let stdout = ''
    let stderr = ''
    let settled = false

    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      child.kill('SIGTERM')
      reject(new Error(`agy timed out after ${timeoutMs}ms`))
    }, timeoutMs)

    child.stdout.on('data', chunk => {
      stdout += chunk.toString()
    })
    child.stderr.on('data', chunk => {
      stderr += chunk.toString()
    })
    child.on('error', err => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(err)
    })
    child.on('close', code => {
      if (settled) return
      settled = true
      clearTimeout(timer)

      const trimmed = stdout.trim()
      // agy may emit non-JSON lines before the final JSON line if any warnings occur; take the last JSON line
      const lines = trimmed.split('\n').map(l => l.trim()).filter(Boolean)
      const jsonLine = [...lines].reverse().find(l => l.startsWith('{'))

      if (!jsonLine) {
        reject(new Error(`agy exited (${code}): ${stderr.trim() || trimmed || 'no output'}`))
        return
      }

      try {
        const parsed = JSON.parse(jsonLine) as AgyPrintResult
        if (parsed.status === 'ERROR' || (code !== 0 && !parsed.response && !parsed.structured_output)) {
          reject(new Error(parsed.error || stderr.trim() || `agy error (exit ${code})`))
          return
        }
        resolve(parsed)
      } catch (e) {
        reject(new Error(`Failed to parse agy JSON output: ${e instanceof Error ? e.message : String(e)}`))
      }
    })
  })
}

export async function callAgyText({
  prompt,
  model = DEFAULT_LIGHT_MODEL,
  timeoutMs = 90_000,
}: {
  prompt: string
  model?: string
  timeoutMs?: number
}): Promise<string> {
  const fullPrompt = `Answer directly in plain text without calling any tools.\n\n${prompt}`
  const res = await runAgyPrint({ prompt: fullPrompt, model, timeoutMs })
  return (res.response ?? '').trim()
}

export async function callAgyJson<T>({
  prompt,
  jsonSchema,
  model = DEFAULT_LIGHT_MODEL,
  timeoutMs = 90_000,
}: {
  prompt: string
  jsonSchema?: Record<string, unknown>
  model?: string
  timeoutMs?: number
}): Promise<T> {
  const fullPrompt = `Respond directly without calling any tools.\n\n${prompt}`
  const res = await runAgyPrint({ prompt: fullPrompt, model, jsonSchema, timeoutMs })

  if (res.structured_output !== undefined && res.structured_output !== null) {
    return res.structured_output as T
  }

  const text = (res.response ?? '').trim()
  const cleaned = text.replace(/^```(?:json)?\s*/m, '').replace(/\s*```$/m, '').trim()
  const match = cleaned.match(/(\{[\s\S]*\}|\[[\s\S]*\])/)
  if (!match) {
    throw new Error(`No JSON found in agy response: ${text.slice(0, 200)}`)
  }
  return JSON.parse(match[0]) as T
}

export function spawnAgyAcp(cwd: string): ChildProcess {
  const bin = resolveAgyBin()
  return spawn(bin, ['acp'], {
    cwd,
    env: buildAgyEnv(),
    stdio: ['pipe', 'pipe', 'pipe'],
  })
}
