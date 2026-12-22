'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Bot } from 'lucide-react'
import { AgentContextProvider, useAgentContext } from './AgentContext'

type ChatItem =
  | { kind: 'user'; text: string; display?: string }
  | { kind: 'text'; text: string }
  | { kind: 'thinking'; text: string }
  | { kind: 'tool'; id?: string; name: string; input?: unknown; output?: string; state?: string }
  | { kind: 'perm'; id: string; tool: string; input?: unknown; title?: string; done?: string }
  | { kind: 'error'; message: string }

function toolSummary(input: unknown): string {
  if (!input || typeof input !== 'object') return ''
  const v = Object.values(input as Record<string, unknown>).find(x => typeof x === 'string')
  return typeof v === 'string' ? v.split('/').slice(-2).join('/').slice(0, 60) : ''
}

function AgentDrawer({ open }: { open: boolean }) {
  const ctx = useAgentContext()
  const [items, setItems] = useState<ChatItem[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [input, setInput] = useState('')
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
            display?: string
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
          } else if (ev.type === 'permission_done' && ev.id) {
            setItems(prev =>
              (prev ?? []).map(x =>
                x.kind === 'perm' && x.id === ev.id ? { ...x, done: ev.done ?? '処理済み' } : x
              )
            )
          } else if (ev.type === 'user' && ev.text) {
            const userText = ev.text
            setItems(prev => [...(prev ?? []), { kind: 'user', text: userText, display: ev.display }])
          } else if (ev.type === 'error' && ev.message) {
            const errMsg = ev.message
            setItems(prev => [...(prev ?? []), { kind: 'error', message: errMsg }])
          }
        }
      }
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => {
    if (!open) return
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
    setTimeout(() => inputRef.current?.focus(), 60)
    return () => {
      alive = false
    }
  }, [open, attachEvents])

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
      await fetch('/api/agent', { method: 'DELETE' })
      setItems([])
      return
    }

    stickRef.current = true
    setItems(prev => [...(prev ?? []), { kind: 'user', text: message, display: message }])

    const contextSummary = ctx?.formatContextSummary()
    const res = await fetch('/api/agent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, context: contextSummary }),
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

  if (!open) return null

  return (
    <aside className="fixed inset-y-0 right-0 z-40 w-full sm:w-[420px] lg:sticky lg:top-0 lg:h-screen bg-white border-l border-gray-200 flex flex-col">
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
              return (
                <details key={i} className="text-xs border border-gray-200 rounded-lg bg-gray-50">
                  <summary className="px-2.5 py-1.5 cursor-pointer text-gray-600 select-none flex items-center gap-1.5">
                    <span className="font-mono font-medium">{m.name}</span>
                    <span className="text-gray-400 truncate">{toolSummary(m.input)}</span>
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
                  <div>
                    <b className="font-mono">{m.tool}</b> を実行してよいですか
                  </div>
                  {m.input !== undefined && (
                    <pre className="bg-white/80 border border-amber-100 rounded-lg p-2 text-[11px] text-gray-700 overflow-x-auto max-h-40">
                      {JSON.stringify(m.input, null, 2)}
                    </pre>
                  )}
                  {m.done ? (
                    <span className="text-gray-500">{m.done}</span>
                  ) : (
                    <div className="flex gap-2">
                      <button
                        onClick={() => answerPermission(m.id, true)}
                        className="px-3 py-1 bg-indigo-600 text-white rounded-md font-medium hover:bg-indigo-700"
                      >
                        許可
                      </button>
                      <button
                        onClick={() => answerPermission(m.id, false)}
                        className="px-3 py-1 bg-white border border-gray-300 text-gray-700 rounded-md font-medium hover:bg-gray-50"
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
                <div key={i} className="text-xs text-red-600 whitespace-pre-wrap">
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
        {busy && <div className="text-xs text-gray-400">…</div>}
        <div ref={bottomRef} />
      </div>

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
          placeholder="指示を入力 (Enter で送信、Shift+Enter で改行、/clear で新規)"
          className="flex-1 text-sm border border-gray-200 rounded-xl px-3 py-2 resize-none focus:outline-none focus:ring-2 focus:ring-indigo-400"
        />
        {busy && (
          <button
            onClick={() => fetch('/api/agent/interrupt', { method: 'POST' })}
            className="px-3 py-2 text-xs bg-white border border-gray-200 text-gray-700 rounded-lg hover:bg-gray-50 shrink-0"
          >
            停止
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

        <button
          onClick={() => setOpen(prev => !prev)}
          title="Option+A"
          className={`fixed bottom-4 right-4 z-30 flex items-center gap-1.5 px-3 py-1.5 rounded-full border shadow-sm text-xs font-medium transition-colors ${
            open
              ? 'bg-indigo-600 text-white border-indigo-600'
              : 'bg-white/95 border-gray-200 text-gray-700 hover:border-indigo-400'
          }`}
        >
          <Bot className={`w-3.5 h-3.5 ${open ? 'text-white' : 'text-indigo-600'}`} />
          <span>エージェント</span>
          {hasError && <span className="w-2 h-2 rounded-full bg-red-500" />}
        </button>
      </div>

      <AgentDrawer open={open} />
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
