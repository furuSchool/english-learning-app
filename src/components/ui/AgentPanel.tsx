'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Bot, RotateCcw, Send, ShieldAlert, Square, Trash2, X } from 'lucide-react'
import { AgentContextProvider, useAgentContext } from './AgentContext'

type ChatItem =
  | { kind: 'user'; text: string; display?: string }
  | { kind: 'text'; text: string }
  | { kind: 'thinking'; text: string }
  | { kind: 'tool'; id?: string; name: string; input?: unknown; output?: string; state?: string }
  | { kind: 'perm'; id: string; tool: string; input?: unknown; title?: string; done?: string }
  | { kind: 'error'; message: string }

const MODEL_OPTIONS = [
  { id: 'gemini-helium-medium', label: 'Helium (Medium)' },
  { id: 'gemini-helium-low', label: 'Helium (Low)' },
  { id: 'gemini-helium-high', label: 'Helium (High)' },
  { id: 'gemini-4-hydrogen-high', label: 'Hydrogen (High)' },
]

function toolSummary(input: unknown): string {
  if (!input || typeof input !== 'object') return ''
  const v = Object.values(input as Record<string, unknown>).find(x => typeof x === 'string')
  return typeof v === 'string' ? v.split('/').slice(-2).join('/').slice(0, 60) : ''
}

function AgentDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ctx = useAgentContext()
  const [items, setItems] = useState<ChatItem[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [input, setInput] = useState('')
  const [model, setModel] = useState('gemini-helium-medium')
  const [mode, setMode] = useState<'default' | 'auto'>('default')
  const [restarting, setRestarting] = useState(false)
  const boxRef = useRef<HTMLDivElement>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const stickRef = useRef(true)

  const pushChunk = (kind: 'text' | 'thinking', text: string) => {
    setItems(prev => {
      const list = prev ?? []
      const last = list[list.length - 1]
      if (last && last.kind === kind) {
        return [...list.slice(0, -1), { ...last, text: last.text + text }]
      }
      return [...list, { kind, text }]
    })
  }

  const attachEvents = useCallback(async () => {
    setBusy(true)
    try {
      const res = await fetch('/api/agent/events')
      if (!res.body) return
      const reader = res.body.getReader()
      const dec = new TextDecoder()
      let buf = ''

      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buf += dec.decode(value, { stream: true })
        let idx: number
        while ((idx = buf.indexOf('\n\n')) >= 0) {
          const raw = buf.slice(0, idx)
          buf = buf.slice(idx + 2)
          if (!raw.startsWith('data: ')) continue
          const ev = JSON.parse(raw.slice(6)) as {
            type: string
            id?: string
            text?: string
            name?: string
            tool?: string
            title?: string
            input?: unknown
            output?: string
            state?: string
            done?: string
            message?: string
          }
          if (ev.type === 'text' && ev.text) {
            pushChunk('text', ev.text)
          } else if (ev.type === 'thinking' && ev.text) {
            pushChunk('thinking', ev.text)
          } else if (ev.type === 'tool' && ev.name) {
            const toolName = ev.name
            setItems(prev => {
              const list = prev ?? []
              const existingIdx = ev.id
                ? list.findLastIndex(x => x.kind === 'tool' && x.id === ev.id)
                : -1
              if (existingIdx >= 0) {
                const existing = list[existingIdx] as Extract<ChatItem, { kind: 'tool' }>
                const updated: ChatItem = {
                  kind: 'tool',
                  id: ev.id,
                  name: toolName || existing.name,
                  input: ev.input ?? existing.input,
                  output: ev.output ?? existing.output,
                  state: ev.state ?? existing.state,
                }
                return [...list.slice(0, existingIdx), updated, ...list.slice(existingIdx + 1)]
              }
              return [
                ...list,
                { kind: 'tool', id: ev.id, name: toolName, input: ev.input, output: ev.output, state: ev.state },
              ]
            })
          } else if (ev.type === 'permission' && ev.id && ev.tool) {
            const permId = ev.id
            const permTool = ev.tool
            setItems(prev => {
              const list = prev ?? []
              if (list.some(x => x.kind === 'perm' && x.id === permId)) return list
              return [
                ...list,
                { kind: 'perm', id: permId, tool: permTool, input: ev.input, title: ev.title },
              ]
            })
          } else if (ev.type === 'permission_done' && ev.id && ev.done) {
            setItems(prev =>
              (prev ?? []).map(x => (x.kind === 'perm' && x.id === ev.id ? { ...x, done: ev.done } : x))
            )
          } else if (ev.type === 'error' && ev.message) {
            setItems(prev => [...(prev ?? []), { kind: 'error', message: ev.message! }])
          }
        }
      }
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => {
    let alive = true
    fetch('/api/agent', { cache: 'no-store' })
      .then(r => r.json())
      .then((data: { items?: ChatItem[]; busy?: boolean }) => {
        if (!alive) return
        setItems(data.items ?? [])
        if (data.busy) attachEvents()
      })
      .catch(() => {
        if (alive) setItems([])
      })
    return () => {
      alive = false
    }
  }, [attachEvents])

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 50)
    }
  }, [open])

  useEffect(() => {
    if (stickRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
    }
  }, [items])

  const send = async () => {
    const message = input.trim()
    if (!message || busy) return
    setInput('')

    if (message === '/clear') {
      await clearChat()
      return
    }

    stickRef.current = true
    setItems(prev => [...(prev ?? []), { kind: 'user', text: message, display: message }])

    const contextSummary = ctx?.formatContextSummary()
    const res = await fetch('/api/agent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, context: contextSummary, model, mode }),
    })

    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: '送信に失敗しました' }))
      setItems(prev => [...(prev ?? []), { kind: 'error', message: err.error || '送信失敗' }])
      return
    }

    ctx?.clearError()
    attachEvents()
  }

  const answerPermission = async (id: string, allow: boolean) => {
    await fetch('/api/agent/permission', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, allow }),
    })
    setItems(prev =>
      (prev ?? []).map(x =>
        x.kind === 'perm' && x.id === id ? { ...x, done: allow ? '許可しました' : '拒否しました' } : x
      )
    )
  }

  const clearChat = async () => {
    if (busy) return
    await fetch('/api/agent', { method: 'DELETE' })
    setItems([])
  }

  const interrupt = async () => {
    await fetch('/api/agent/interrupt', { method: 'POST' })
  }

  const restartServer = async () => {
    setRestarting(true)
    try {
      await fetch('/api/restart', { method: 'POST' })
    } catch {}
    await new Promise(r => setTimeout(r, 1200))
    for (let i = 0; i < 30; i++) {
      const ok = await fetch('/api/tasks?mode=count').then(r => r.ok, () => false)
      if (ok) break
      await new Promise(r => setTimeout(r, 500))
    }
    window.location.reload()
  }

  if (!open) return null

  return (
    <aside className="fixed inset-y-0 right-0 z-40 w-full sm:w-[440px] lg:sticky lg:top-0 lg:h-screen bg-white border-l border-gray-200 flex flex-col shadow-xl lg:shadow-none">
      {/* Header */}
      <div className="px-4 py-3 border-b border-gray-100 flex items-center gap-2 shrink-0">
        <Bot className="w-4 h-4 text-indigo-600 shrink-0" />
        <span className="font-semibold text-sm text-gray-800">エージェント</span>
        <select
          value={model}
          onChange={e => setModel(e.target.value)}
          disabled={busy}
          className="ml-1 text-xs border border-gray-200 rounded-md px-1.5 py-1 text-gray-600 bg-gray-50"
          title="使用モデル"
        >
          {MODEL_OPTIONS.map(m => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
        <select
          value={mode}
          onChange={e => setMode(e.target.value as 'default' | 'auto')}
          disabled={busy}
          className="text-xs border border-gray-200 rounded-md px-1.5 py-1 text-gray-600 bg-gray-50"
          title="権限モード"
        >
          <option value="default">確認あり</option>
          <option value="auto">Auto</option>
        </select>
        <div className="ml-auto flex items-center gap-1">
          <button
            onClick={restartServer}
            disabled={restarting}
            title="ローカルサーバーを再起動"
            className="flex items-center gap-1 text-xs px-2 py-1 rounded-md border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-50"
          >
            <RotateCcw className={`w-3 h-3 ${restarting ? 'animate-spin' : ''}`} />
            <span>再起動</span>
          </button>
          <button
            onClick={clearChat}
            disabled={busy}
            title="会話をリセット (/clear)"
            className="p-1.5 rounded-md text-gray-400 hover:text-gray-600 hover:bg-gray-50 disabled:opacity-40"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onClose}
            title="閉じる (Option+A)"
            className="p-1.5 rounded-md text-gray-400 hover:text-gray-600 hover:bg-gray-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Auto context indicator */}
      {ctx && (
        <div className="px-4 py-2 bg-gray-50 border-b border-gray-100 text-[11px] text-gray-500 flex flex-wrap items-center gap-2 shrink-0">
          <span className="font-mono bg-white border border-gray-200 px-1.5 py-0.5 rounded">
            {ctx.viewContext.route}
          </span>
          {ctx.viewContext.taskType && (
            <span className="font-mono bg-indigo-50 text-indigo-700 border border-indigo-200 px-1.5 py-0.5 rounded">
              {ctx.viewContext.taskType}
            </span>
          )}
          {ctx.viewContext.lastError && (
            <span className="text-red-600 truncate max-w-[240px]" title={ctx.viewContext.lastError}>
              エラー検出あり
            </span>
          )}
        </div>
      )}

      {/* Messages */}
      <div
        ref={boxRef}
        onScroll={() => {
          const el = boxRef.current
          if (!el) return
          stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
        }}
        className="flex-1 overflow-y-auto p-4 space-y-3 text-sm"
      >
        {!items ? (
          <p className="text-gray-400 text-xs">読み込み中…</p>
        ) : items.length === 0 ? (
          <div className="text-xs text-gray-400 space-y-1.5 py-6">
            <p className="font-medium text-gray-500">バグ報告・プロンプト調整・機能追加をそのまま指示できます。</p>
            <p>編集やコマンド実行時はこの画面上で許可/拒否を確認します。</p>
          </div>
        ) : (
          items.map((m, i) => {
            if (m.kind === 'user') {
              return (
                <div key={i} className="flex justify-end">
                  <div className="max-w-[88%] bg-indigo-600 text-white rounded-2xl rounded-br-sm px-3.5 py-2 whitespace-pre-wrap leading-relaxed">
                    {m.display ?? m.text}
                  </div>
                </div>
              )
            }
            if (m.kind === 'thinking') {
              return (
                <details key={i} className="text-xs border border-gray-200 rounded-lg bg-gray-50">
                  <summary className="px-2.5 py-1.5 cursor-pointer text-gray-500 select-none">思考</summary>
                  <div className="px-2.5 pb-2 text-gray-600 whitespace-pre-wrap">{m.text}</div>
                </details>
              )
            }
            if (m.kind === 'tool') {
              const running = m.state === 'in_progress' || m.state === 'pending'
              return (
                <details key={i} className="text-xs border border-gray-200 rounded-lg bg-gray-50">
                  <summary className="px-2.5 py-1.5 cursor-pointer text-gray-600 select-none flex items-center gap-1.5">
                    <span className="font-mono font-medium">{m.name}</span>
                    <span className="text-gray-400 truncate">{toolSummary(m.input)}</span>
                    {running && <span className="ml-auto text-indigo-500">実行中</span>}
                  </summary>
                  <pre className="px-2.5 pb-2 text-[11px] text-gray-600 overflow-x-auto">
                    {JSON.stringify({ input: m.input, output: m.output }, null, 2)}
                  </pre>
                </details>
              )
            }
            if (m.kind === 'perm') {
              return (
                <div key={i} className="border border-amber-200 bg-amber-50 rounded-xl p-3 space-y-2 text-xs">
                  <div className="flex items-center gap-1.5 font-medium text-amber-900">
                    <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>
                      <code className="font-mono">{m.tool}</code> を実行してよいですか？
                    </span>
                  </div>
                  {m.input !== undefined && (
                    <pre className="bg-white/80 border border-amber-100 rounded-lg p-2 text-[11px] text-gray-700 overflow-x-auto max-h-40">
                      {JSON.stringify(m.input, null, 2)}
                    </pre>
                  )}
                  {m.done ? (
                    <p className="text-gray-500">{m.done}</p>
                  ) : (
                    <div className="flex gap-2">
                      <button
                        onClick={() => answerPermission(m.id, true)}
                        className="px-3 py-1.5 bg-indigo-600 text-white rounded-lg font-medium hover:bg-indigo-700"
                      >
                        許可
                      </button>
                      <button
                        onClick={() => answerPermission(m.id, false)}
                        className="px-3 py-1.5 bg-white border border-gray-300 text-gray-700 rounded-lg font-medium hover:bg-gray-50"
                      >
                        拒否
                      </button>
                    </div>
                  )}
                </div>
              )
            }
            if (m.kind === 'error') {
              return (
                <div key={i} className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-3 py-2 text-xs whitespace-pre-wrap">
                  エラー: {m.message}
                </div>
              )
            }
            return (
              <div key={i} className="bg-gray-100 text-gray-800 rounded-2xl rounded-bl-sm px-3.5 py-2.5 whitespace-pre-wrap leading-relaxed">
                {m.text}
              </div>
            )
          })
        )}
        {busy && <div className="text-xs text-gray-400 animate-pulse">応答中…</div>}
        <div ref={bottomRef} />
      </div>

      {/* Composer */}
      <div className="p-3 border-t border-gray-100 flex gap-2 items-end shrink-0">
        <textarea
          ref={inputRef}
          rows={2}
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
              e.preventDefault()
              send()
            }
          }}
          placeholder="おかしい点や修正したい内容を入力 (Enter で送信、/clear で新規)"
          className="flex-1 text-sm border border-gray-200 rounded-xl px-3 py-2 resize-none focus:outline-none focus:ring-2 focus:ring-indigo-400"
        />
        {busy ? (
          <button
            onClick={interrupt}
            title="停止"
            className="p-2.5 bg-red-50 text-red-600 border border-red-200 rounded-xl hover:bg-red-100 shrink-0"
          >
            <Square className="w-4 h-4" />
          </button>
        ) : (
          <button
            onClick={send}
            disabled={!input.trim()}
            title="送信"
            className="p-2.5 bg-indigo-600 text-white rounded-xl hover:bg-indigo-700 disabled:opacity-40 shrink-0"
          >
            <Send className="w-4 h-4" />
          </button>
        )}
      </div>
    </aside>
  )
}

function AgentShellInner({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const ctx = useAgentContext()
  const hasError = Boolean(ctx?.viewContext.lastError)

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.code === 'KeyA') {
        e.preventDefault()
        setOpen(prev => !prev)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <div className="min-h-screen flex">
      <div className="flex-1 min-w-0 relative">
        {children}

        {!open && (
          <button
            onClick={() => setOpen(true)}
            title="開発エージェントを開く (Option+A)"
            className="fixed bottom-4 right-4 z-30 flex items-center gap-2 px-3.5 py-2 rounded-full bg-white/95 border border-gray-200 shadow-md text-xs font-medium text-gray-700 hover:border-indigo-400 hover:text-indigo-700 transition-colors"
          >
            <Bot className="w-4 h-4 text-indigo-600" />
            <span>エージェント</span>
            <kbd className="text-[10px] text-gray-400 bg-gray-100 px-1.5 py-0.5 rounded">⌥A</kbd>
            {hasError && <span className="w-2 h-2 rounded-full bg-red-500" />}
          </button>
        )}
      </div>

      <AgentDrawer open={open} onClose={() => setOpen(false)} />
    </div>
  )
}

export function AgentShell({ children }: { children: React.ReactNode }) {
  return (
    <AgentContextProvider>
      <AgentShellInner>{children}</AgentShellInner>
    </AgentContextProvider>
  )
}
