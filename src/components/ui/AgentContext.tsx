'use client'

import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'

export interface AgentViewContext {
  route: string
  taskId?: string
  taskType?: string
  taskContent?: unknown
  lastError?: string
  extra?: Record<string, unknown>
}

interface AgentContextValue {
  viewContext: AgentViewContext
  setTaskContext: (task: { taskId?: string; taskType?: string; taskContent?: unknown } | null) => void
  reportError: (error: string) => void
  clearError: () => void
  formatContextSummary: () => string
}

const AgentContext = createContext<AgentContextValue | null>(null)

export function AgentContextProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const [taskInfo, setTaskInfo] = useState<{ taskId?: string; taskType?: string; taskContent?: unknown }>({})
  const [lastError, setLastError] = useState<string | undefined>(undefined)

  useEffect(() => {
    const onError = (e: ErrorEvent) => {
      if (e.message) setLastError(e.message)
    }
    const onRejection = (e: PromiseRejectionEvent) => {
      const msg = e.reason instanceof Error ? e.reason.message : String(e.reason ?? '')
      if (msg) setLastError(msg)
    }
    window.addEventListener('error', onError)
    window.addEventListener('unhandledrejection', onRejection)
    return () => {
      window.removeEventListener('error', onError)
      window.removeEventListener('unhandledrejection', onRejection)
    }
  }, [])

  const setTaskContext = useCallback(
    (task: { taskId?: string; taskType?: string; taskContent?: unknown } | null) => {
      setTaskInfo(task ?? {})
    },
    []
  )

  const reportError = useCallback((error: string) => {
    setLastError(error)
  }, [])

  const clearError = useCallback(() => {
    setLastError(undefined)
  }, [])

  const viewContext: AgentViewContext = {
    route: pathname || '/',
    ...taskInfo,
    lastError,
  }

  const formatContextSummary = useCallback(() => {
    const lines = [`ページ: ${pathname || '/'}`]
    if (taskInfo.taskType) lines.push(`タスク種別: ${taskInfo.taskType}`)
    if (taskInfo.taskId) lines.push(`タスクID: ${taskInfo.taskId}`)
    if (taskInfo.taskContent) {
      const raw = JSON.stringify(taskInfo.taskContent)
      lines.push(`タスク内容: ${raw.length > 800 ? raw.slice(0, 800) + '…' : raw}`)
    }
    if (lastError) {
      lines.push(`直近のエラー: ${lastError}`)
    }
    return lines.join('\n')
  }, [pathname, taskInfo, lastError])

  return (
    <AgentContext.Provider
      value={{ viewContext, setTaskContext, reportError, clearError, formatContextSummary }}
    >
      {children}
    </AgentContext.Provider>
  )
}

export function useAgentContext() {
  return useContext(AgentContext)
}
