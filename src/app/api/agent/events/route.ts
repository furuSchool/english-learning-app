import { getAgentManager, type AgentStreamEvent } from '@/lib/agent-session'

export const dynamic = 'force-dynamic'

export async function GET() {
  const manager = getAgentManager()
  const encoder = new TextEncoder()

  let cleanup: (() => void) | undefined

  const stream = new ReadableStream({
    start(controller) {
      const send = (ev: AgentStreamEvent) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(ev)}\n\n`))
      }

      // Replay events emitted since the turn began
      for (const ev of manager.events) {
        send(ev)
      }

      if (!manager.busy) {
        controller.close()
        return
      }

      const listener = (ev: AgentStreamEvent | null) => {
        if (ev === null) {
          manager.subscribers.delete(listener)
          try {
            controller.close()
          } catch {}
          return
        }
        try {
          send(ev)
        } catch {
          manager.subscribers.delete(listener)
        }
      }

      manager.subscribers.add(listener)
      cleanup = () => manager.subscribers.delete(listener)
    },
    cancel() {
      cleanup?.()
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  })
}
