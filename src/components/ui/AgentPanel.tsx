'use client'

import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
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
  return typeof v === 'string' ? v.split('/').slice(-2).join('/').slice(0, 80) : ''
}

function renderInline(text: string): React.ReactNode {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g)
  return parts.map((p, i) => {
    if (p.startsWith('`') && p.endsWith('`') && p.length >= 2) {
      return <code key={i}>{p.slice(1, -1)}</code>
    }
    if (p.startsWith('**') && p.endsWith('**') && p.length >= 4) {
      return <strong key={i}>{p.slice(2, -2)}</strong>
    }
    return <Fragment key={i}>{p}</Fragment>
  })
}

function AgentMarkdown({ text }: { text: string }) {
  const blocks = text.split(/(```[\s\S]*?```)/g)
  return (
    <div className="pr-md">
      {blocks.map((block, bi) => {
        if (block.startsWith('```') && block.endsWith('```')) {
          const code = block.replace(/^```[^\n]*\n?/, '').replace(/\n?```$/, '')
          return (
            <pre key={bi}>
              <code>{code}</code>
            </pre>
          )
        }
        const lines = block.split('\n')
        const nodes: React.ReactNode[] = []
        let i = 0
        while (i < lines.length) {
          const line = lines[i]
          if (!line.trim()) {
            i++
            continue
          }
          const h = line.match(/^(#{1,3})\s+(.+)$/)
          if (h) {
            const lvl = h[1].length
            const content = renderInline(h[2])
            nodes.push(
              lvl === 1 ? <h1 key={i}>{content}</h1> : lvl === 2 ? <h2 key={i}>{content}</h2> : <h3 key={i}>{content}</h3>
            )
            i++
            continue
          }
          if (/^[-*]\s+/.test(line)) {
            const items: string[] = []
            while (i < lines.length && /^[-*]\s+/.test(lines[i])) {
              items.push(lines[i].replace(/^[-*]\s+/, ''))
              i++
            }
            nodes.push(
              <ul key={`ul-${i}`}>
                {items.map((it, idx) => (
                  <li key={idx}>{renderInline(it)}</li>
                ))}
              </ul>
            )
            continue
          }
          if (/^\d+\.\s+/.test(line)) {
            const items: string[] = []
            while (i < lines.length && /^\d+\.\s+/.test(lines[i])) {
              items.push(lines[i].replace(/^\d+\.\s+/, ''))
              i++
            }
            nodes.push(
              <ol key={`ol-${i}`}>
                {items.map((it, idx) => (
                  <li key={idx}>{renderInline(it)}</li>
                ))}
              </ol>
            )
            continue
          }
          const para: string[] = []
          while (
            i < lines.length &&
            lines[i].trim() &&
            !/^(#{1,3}|[-*]|\d+\.)\s+/.test(lines[i])
          ) {
            para.push(lines[i])
            i++
          }
          nodes.push(<p key={`p-${i}`}>{renderInline(para.join('\n'))}</p>)
        }
        return <Fragment key={bi}>{nodes}</Fragment>
      })}
    </div>
  )
}

function ItemRow({
  m,
  answer,
}: {
  m: ChatItem
  answer: (id: string, allow: boolean) => void
}) {
  if (m.kind === 'user') {
    return <div className="pr-msg-user">{m.display ?? m.text}</div>
  }
  if (m.kind === 'thinking') {
    return (
      <details className="pr-fold">
        <summary>思考</summary>
        <div className="pr-fold-body">{m.text}</div>
      </details>
    )
  }
  if (m.kind === 'tool') {
    return (
      <details className="pr-fold">
        <summary>
          {m.name} <span>{toolSummary(m.input)}</span>
        </summary>
        <pre className="pr-fold-body">{JSON.stringify(m.input, null, 2)}</pre>
      </details>
    )
  }
  if (m.kind === 'perm') {
    return (
      <div className="pr-perm">
        <div>
          <b>{m.tool}</b> を実行してよいですか
        </div>
        {m.input !== undefined && <pre>{JSON.stringify(m.input, null, 2)}</pre>}
        {m.done ? (
          <span className="pr-muted">{m.done}</span>
        ) : (
          <div className="pr-perm-actions">
            <button className="pr-btn pr-btn-primary" onClick={() => answer(m.id, true)}>
              許可
            </button>
            <button className="pr-btn" onClick={() => answer(m.id, false)}>
              拒否
            </button>
          </div>
        )}
      </div>
    )
  }
  if (m.kind === 'error') {
    return (
      <div className="pr-msg-ai">
        <AgentMarkdown text={`**エラー** ${m.message}`} />
      </div>
    )
  }
  return (
    <div className="pr-msg-ai">
      <AgentMarkdown text={m.text} />
    </div>
  )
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
    setTimeout(() => inputRef.current?.focus(), 50)
    return () => {
      alive = false
    }
  }, [open, attachEvents])

  useEffect(() => {
    if (stickRef.current) {
      bottomRef.current?.scrollIntoView()
    }
  }, [items])

  const send = async () => {
    const message = input.trim()
    if (!message || busy) return
    setInput('')
    if (inputRef.current) inputRef.current.style.height = 'auto'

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
    <aside className="pr-agent">
      {!items ? (
        <div className="pr-chat pr-muted">読み込み中…</div>
      ) : (
        <div
          ref={boxRef}
          onScroll={() => {
            const el = boxRef.current
            if (!el) return
            stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
          }}
          className="pr-chat"
        >
          {items.map((m, i) => (
            <ItemRow key={i} m={m} answer={answerPermission} />
          ))}
          {busy && <div className="pr-dots">…</div>}
          <div ref={bottomRef} />
        </div>
      )}

      <div className="pr-composer">
        <textarea
          ref={inputRef}
          rows={2}
          value={input}
          onChange={e => {
            setInput(e.target.value)
            e.target.style.height = 'auto'
            e.target.style.height = Math.min(e.target.scrollHeight, 180) + 'px'
          }}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
              e.preventDefault()
              send()
            }
          }}
          placeholder="質問する(Enter で送信、Shift+Enter で改行、/clear で新規)"
        />
        {busy && (
          <button
            className="pr-btn"
            onClick={() => fetch('/api/agent/interrupt', { method: 'POST' })}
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
          style={{ right: open ? 436 : 16 }}
          className={`fixed bottom-4 z-30 flex items-center gap-1.5 px-3 py-1 rounded text-xs font-medium border transition-colors ${
            open
              ? 'bg-[#fd7e14] text-white border-[#fd7e14]'
              : 'bg-white text-[#2b2b29] border-[#e5e5e2] hover:bg-[#f5f4ef]'
          }`}
        >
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
