import crypto from 'node:crypto'
import path from 'node:path'
import type { ChildProcess } from 'node:child_process'
import { DEFAULT_AGENT_MODEL, spawnAgyAcp } from '@/lib/agy'
import { getDb } from '@/lib/db'

export type AgentChatItem =
  | { kind: 'user'; text: string; display?: string }
  | { kind: 'text'; text: string }
  | { kind: 'thinking'; text: string }
  | { kind: 'tool'; id?: string; name: string; input?: unknown; output?: string; state?: string }
  | { kind: 'perm'; id: string; tool: string; input?: unknown; title?: string; done?: string }
  | { kind: 'error'; message: string }

export type AgentStreamEvent =
  | { type: 'user'; text: string; display?: string }
  | { type: 'text'; text: string }
  | { type: 'thinking'; text: string }
  | { type: 'tool'; id?: string; name: string; input?: unknown; output?: string; state?: string }
  | { type: 'permission'; id: string; tool: string; input?: unknown; title?: string }
  | { type: 'permission_done'; id: string; done: string }
  | { type: 'error'; message: string }

interface PermissionOption {
  optionId: string
  name: string
  kind: string
}

interface PendingPermission {
  jsonRpcId: string | number
  options: PermissionOption[]
  sessionId: string
}

const APP_ROOT = process.cwd()

const AGENT_SYSTEM_PREFIX = `あなたは英語学習アプリ「SpeakFlow」のローカル開発・デバッグ用エージェントです。作業ディレクトリは ${APP_ROOT} です。
技術構成:
- Next.js 16 (App Router, TypeScript, Tailwind CSS v4)
- DB: SQLite (${path.join(APP_ROOT, 'data', 'english-app.db')}) — src/lib/db.ts
- LLM: Antigravity CLI (agy) — src/lib/agy.ts (デフォルト軽量モデル gemini-helium-low)
- プロンプト: src/lib/prompts.ts
- タスクUI: src/components/tasks/*.tsx, src/components/ui/FeedbackPanel.tsx, src/components/ui/ChatInterface.tsx
- 画面: src/app/dashboard/page.tsx, src/app/session/page.tsx, src/app/stock/page.tsx, src/app/dev/page.tsx

ルール:
- ユーザーからバグ報告や違和感・改善要望を受けたら、まず添付コンテキストと該当コード/DBを確認し、原因特定と修正を最小限の変更で行うこと。
- TypeScript の変更後は可能な範囲で npx tsc --noEmit 等で確認すること。
- .env.local 等の秘密情報ファイルは書き換えないこと。
- 回答は日本語で簡潔に、変更したファイルと内容を報告すること。`

class AgentManager {
  busy = false
  events: AgentStreamEvent[] = []
  subscribers = new Set<(ev: AgentStreamEvent | null) => void>()

  private proc: ChildProcess | null = null
  private initialized = false
  private activeSessionId: string | null = null
  private nextRpcId = 1
  private rpcPending = new Map<
    number,
    { resolve: (result: unknown) => void; reject: (err: Error) => void }
  >()
  private pendingPermissions = new Map<string, PendingPermission>()
  private activeItems: AgentChatItem[] = []

  private loadState<T>(key: string, fallback: T): T {
    const db = getDb()
    const row = db.prepare('SELECT value FROM agent_state WHERE key = ?').get(key) as
      | { value: string }
      | undefined
    if (!row) return fallback
    try {
      return JSON.parse(row.value) as T
    } catch {
      return fallback
    }
  }

  private saveState(key: string, value: unknown): void {
    const db = getDb()
    db.prepare('INSERT OR REPLACE INTO agent_state (key, value) VALUES (?, ?)').run(
      key,
      JSON.stringify(value)
    )
  }

  getConversationId(): string | null {
    return this.loadState<string | null>('conversation_id', null)
  }

  getItems(): AgentChatItem[] {
    if (this.busy && this.activeItems.length > 0) {
      return this.activeItems
    }
    return this.loadState<AgentChatItem[]>('items', [])
  }

  clear(): void {
    if (this.busy) throw new Error('応答中はリセットできません')
    this.activeSessionId = null
    this.activeItems = []
    this.events = []
    const db = getDb()
    db.prepare("DELETE FROM agent_state WHERE key IN ('conversation_id', 'items')").run()
  }

  private sendRaw(payload: Record<string, unknown>): void {
    if (!this.proc?.stdin?.writable) {
      throw new Error('ACP process is not running')
    }
    this.proc.stdin.write(JSON.stringify(payload) + '\n')
  }

  private request(method: string, params: Record<string, unknown>): Promise<unknown> {
    const id = this.nextRpcId++
    return new Promise((resolve, reject) => {
      this.rpcPending.set(id, { resolve, reject })
      try {
        this.sendRaw({ jsonrpc: '2.0', id, method, params })
      } catch (e) {
        this.rpcPending.delete(id)
        reject(e instanceof Error ? e : new Error(String(e)))
      }
    })
  }

  private notify(method: string, params: Record<string, unknown>): void {
    this.sendRaw({ jsonrpc: '2.0', method, params })
  }

  private async ensureAcp(): Promise<void> {
    if (this.proc && !this.proc.killed && this.initialized) return

    const child = spawnAgyAcp(APP_ROOT)
    this.proc = child
    this.initialized = false

    let buf = ''
    child.stdout?.on('data', chunk => {
      buf += chunk.toString()
      let idx: number
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx).trim()
        buf = buf.slice(idx + 1)
        if (line) this.handleRpcLine(line)
      }
    })

    child.stderr?.on('data', chunk => {
      const msg = chunk.toString().trim()
      if (msg) console.error('[agy acp stderr]', msg)
    })

    child.on('close', () => {
      this.proc = null
      this.initialized = false
      this.activeSessionId = null
      for (const [, p] of this.rpcPending) {
        p.reject(new Error('ACP process exited'))
      }
      this.rpcPending.clear()
      this.pendingPermissions.clear()
      if (this.busy) {
        this.busy = false
        this.emit(null)
      }
    })

    await this.request('initialize', {
      protocolVersion: 1,
      clientCapabilities: {},
      clientInfo: { name: 'speakflow', version: '1.0' },
    })
    this.initialized = true
  }

  private handleRpcLine(line: string): void {
    if (!line.startsWith('{')) return
    let msg: {
      id?: number | string
      method?: string
      params?: Record<string, unknown>
      result?: unknown
      error?: { message?: string }
    }
    try {
      msg = JSON.parse(line)
    } catch {
      return
    }

    // Response to an outgoing RPC request
    if (msg.id !== undefined && !msg.method) {
      const numId = typeof msg.id === 'number' ? msg.id : Number(msg.id)
      const pending = this.rpcPending.get(numId)
      if (pending) {
        this.rpcPending.delete(numId)
        if (msg.error) {
          pending.reject(new Error(msg.error.message || 'ACP RPC error'))
        } else {
          pending.resolve(msg.result)
        }
      }
      return
    }

    // Incoming permission request from agy acp
    if (msg.method === 'session/request_permission' && msg.id !== undefined && msg.params) {
      const toolCall = (msg.params.toolCall ?? {}) as {
        name?: string
        title?: string
        args?: unknown
        rawInput?: unknown
      }
      const options = (msg.params.options ?? []) as PermissionOption[]
      const sessionId = String(msg.params.sessionId ?? this.activeSessionId ?? '')
      const permId = crypto.randomUUID()

      this.pendingPermissions.set(permId, {
        jsonRpcId: msg.id,
        options,
        sessionId,
      })

      const ev: AgentStreamEvent = {
        type: 'permission',
        id: permId,
        tool: toolCall.name || toolCall.title || 'tool',
        input: toolCall.args ?? toolCall.rawInput,
        title: toolCall.title,
      }
      this.appendItem(this.activeItems, ev)
      this.emit(ev)
      return
    }

    // Streaming updates
    if (msg.method === 'session/update' && msg.params) {
      const update = msg.params.update as
        | {
            sessionUpdate?: string
            content?: { type?: string; text?: string } | Array<{ type?: string; text?: string }>
            toolCallId?: string
            name?: string
            title?: string
            args?: unknown
            rawInput?: unknown
            rawOutput?: unknown
            status?: string
          }
        | undefined
      if (!update) return

      const kind = update.sessionUpdate
      if (kind === 'agent_message_chunk' || kind === 'agent_thought_chunk') {
        const text = Array.isArray(update.content)
          ? update.content.map(c => c.text ?? '').join('')
          : (update.content?.text ?? '')
        if (!text) return
        const ev: AgentStreamEvent = {
          type: kind === 'agent_thought_chunk' ? 'thinking' : 'text',
          text,
        }
        this.appendItem(this.activeItems, ev)
        this.emit(ev)
      } else if (kind === 'tool_call' || kind === 'tool_call_update') {
        const outStr =
          typeof update.rawOutput === 'string'
            ? update.rawOutput
            : update.rawOutput !== undefined
              ? JSON.stringify(update.rawOutput)
              : undefined
        const ev: AgentStreamEvent = {
          type: 'tool',
          id: update.toolCallId,
          name: update.name || update.title || 'tool',
          input: update.args ?? update.rawInput,
          output: outStr,
          state: update.status,
        }
        this.appendItem(this.activeItems, ev)
        this.emit(ev)
      }
    }
  }

  answerPermission(permId: string, allow: boolean): boolean {
    const pending = this.pendingPermissions.get(permId)
    if (!pending) return false
    this.pendingPermissions.delete(permId)

    const preferredKind = allow ? 'allow' : 'reject'
    const opt =
      pending.options.find(o => o.kind?.includes(preferredKind)) ??
      pending.options.find(o => o.optionId === (allow ? 'allow' : 'deny')) ??
      pending.options[0]

    this.sendRaw({
      jsonrpc: '2.0',
      id: pending.jsonRpcId,
      result: opt
        ? { outcome: { outcome: 'selected', optionId: opt.optionId } }
        : { outcome: { outcome: 'cancelled' } },
    })

    const doneLabel = allow ? '許可しました' : '拒否しました'
    const target = this.activeItems.find(x => x.kind === 'perm' && x.id === permId)
    if (target && target.kind === 'perm') {
      target.done = doneLabel
    }
    this.emit({ type: 'permission_done', id: permId, done: doneLabel })
    return true
  }

  interrupt(): boolean {
    if (!this.busy || !this.activeSessionId) return false
    for (const permId of [...this.pendingPermissions.keys()]) {
      this.answerPermission(permId, false)
    }
    try {
      this.notify('session/cancel', { sessionId: this.activeSessionId })
    } catch {
      this.proc?.kill('SIGTERM')
    }
    return true
  }

  private emit(ev: AgentStreamEvent | null): void {
    if (ev !== null) {
      this.events.push(ev)
    }
    for (const sub of this.subscribers) {
      sub(ev)
    }
  }

  private appendItem(items: AgentChatItem[], ev: AgentStreamEvent): void {
    if (ev.type === 'text' || ev.type === 'thinking') {
      const last = items[items.length - 1]
      if (last && last.kind === ev.type) {
        last.text += ev.text
      } else {
        items.push({ kind: ev.type, text: ev.text })
      }
      return
    }
    if (ev.type === 'tool') {
      const existing = ev.id
        ? items.findLast(i => i.kind === 'tool' && i.id === ev.id)
        : undefined
      if (existing && existing.kind === 'tool') {
        existing.name = ev.name || existing.name
        existing.input = ev.input ?? existing.input
        existing.output = ev.output ?? existing.output
        existing.state = ev.state ?? existing.state
      } else {
        items.push({
          kind: 'tool',
          id: ev.id,
          name: ev.name,
          input: ev.input,
          output: ev.output,
          state: ev.state,
        })
      }
      return
    }
    if (ev.type === 'permission') {
      items.push({
        kind: 'perm',
        id: ev.id,
        tool: ev.tool,
        input: ev.input,
        title: ev.title,
      })
      return
    }
    if (ev.type === 'error') {
      items.push({ kind: 'error', message: ev.message })
    }
  }

  startTurn({
    userDisplay,
    contextSummary,
    model = DEFAULT_AGENT_MODEL,
    mode = 'default',
  }: {
    userDisplay: string
    contextSummary?: string
    model?: string
    mode?: 'default' | 'auto'
  }): void {
    if (this.busy) {
      throw new Error('エージェントが応答中です')
    }

    const contextHeader = contextSummary ? `[現在の画面コンテキスト]\n${contextSummary}\n\n` : ''
    const promptText = `${contextHeader}ユーザー報告:\n${userDisplay}`

    this.activeItems = this.getItems()
    this.activeItems.push({ kind: 'user', text: promptText, display: userDisplay })
    this.saveState('items', this.activeItems)

    this.busy = true
    this.events = []

    void this.runTurn(promptText, model, mode)
  }

  private async runTurn(promptText: string, model: string, mode: 'default' | 'auto'): Promise<void> {
    try {
      await this.ensureAcp()

      let sessionId = this.activeSessionId
      if (!sessionId) {
        const savedId = this.getConversationId()
        if (savedId) {
          try {
            await this.request('session/resume', {
              sessionId: savedId,
              cwd: APP_ROOT,
              mcpServers: [],
            })
            sessionId = savedId
          } catch {
            sessionId = null
          }
        }
        if (!sessionId) {
          const created = (await this.request('session/new', {
            cwd: APP_ROOT,
            mcpServers: [],
            _meta: { antigravity: { systemPrompt: { append: AGENT_SYSTEM_PREFIX } } },
          })) as { sessionId: string }
          sessionId = created.sessionId
          this.saveState('conversation_id', sessionId)
        }
        this.activeSessionId = sessionId
      }

      await this.request('session/set_mode', { sessionId, modeId: mode })
      await this.request('session/set_model', { sessionId, modelId: model })
      await this.request('session/prompt', {
        sessionId,
        prompt: [{ type: 'text', text: promptText }],
      })
    } catch (e) {
      const ev: AgentStreamEvent = {
        type: 'error',
        message: e instanceof Error ? e.message : String(e),
      }
      this.appendItem(this.activeItems, ev)
      this.emit(ev)
    } finally {
      this.saveState('items', this.activeItems)
      this.busy = false
      this.emit(null)
    }
  }
}

const AGENT_MANAGER_VERSION = 3

declare global {
  var __englishAppAgent: AgentManager | undefined
  var __englishAppAgentVersion: number | undefined
}

export function getAgentManager(): AgentManager {
  if (!globalThis.__englishAppAgent || globalThis.__englishAppAgentVersion !== AGENT_MANAGER_VERSION) {
    globalThis.__englishAppAgent = new AgentManager()
    globalThis.__englishAppAgentVersion = AGENT_MANAGER_VERSION
  }
  return globalThis.__englishAppAgent
}
