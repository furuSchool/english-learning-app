'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Square, Turtle, Volume2 } from 'lucide-react'

interface SelectionState {
  text: string
  x: number
  y: number
  placement: 'above' | 'below'
}

const POPOVER_HALF_WIDTH = 96
const POPOVER_MARGIN = 10

function pickEnglishVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null
  const voices = window.speechSynthesis.getVoices()
  if (voices.length === 0) return null

  const preferred = [
    (v: SpeechSynthesisVoice) => v.lang === 'en-US' && /natural|google|samantha|alex|ava|allison/i.test(v.name),
    (v: SpeechSynthesisVoice) => v.lang === 'en-US' && v.localService,
    (v: SpeechSynthesisVoice) => v.lang === 'en-US',
    (v: SpeechSynthesisVoice) => v.lang.startsWith('en-'),
  ]

  for (const matcher of preferred) {
    const match = voices.find(matcher)
    if (match) return match
  }
  return null
}

function getSelectionRect(selection: Selection): DOMRect | null {
  if (selection.rangeCount === 0) return null
  const range = selection.getRangeAt(0)
  const rect = range.getBoundingClientRect()
  if (rect.width === 0 && rect.height === 0) return null
  return rect
}

export function SelectionTTS() {
  const [selectionState, setSelectionState] = useState<SelectionState | null>(null)
  const [speakingRate, setSpeakingRate] = useState<number | null>(null)
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null)
  const popoverRef = useRef<HTMLDivElement>(null)

  const stopSpeaking = useCallback(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return
    window.speechSynthesis.cancel()
    setSpeakingRate(null)
  }, [])

  const hidePopover = useCallback(() => {
    setSelectionState(null)
  }, [])

  const updateFromSelection = useCallback(() => {
    const selection = window.getSelection()
    const rawText = selection?.toString() ?? ''
    const text = rawText.trim().replace(/\s+/g, ' ')

    // 英字を含むテキストのみ対象
    if (!text || !/[a-zA-Z]/.test(text) || text.length > 1000) {
      hidePopover()
      return
    }

    const rect = selection ? getSelectionRect(selection) : null
    const pointer = lastPointerRef.current

    let anchorX: number
    let anchorTop: number
    let anchorBottom: number

    if (rect) {
      anchorX = rect.left + rect.width / 2
      anchorTop = rect.top
      anchorBottom = rect.bottom
    } else if (pointer) {
      // input / textarea 内の選択用フォールバック
      anchorX = pointer.x
      anchorTop = pointer.y - 18
      anchorBottom = pointer.y + 8
    } else {
      return
    }

    const vw = window.innerWidth
    const x = Math.min(Math.max(anchorX, POPOVER_HALF_WIDTH + 8), vw - POPOVER_HALF_WIDTH - 8)
    const placement: 'above' | 'below' = anchorTop > 56 ? 'above' : 'below'
    const y = placement === 'above' ? anchorTop - POPOVER_MARGIN : anchorBottom + POPOVER_MARGIN

    setSelectionState({ text, x, y, placement })
  }, [hidePopover])

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return

    const handleMouseUp = (e: MouseEvent) => {
      if (popoverRef.current?.contains(e.target as Node)) return
      lastPointerRef.current = { x: e.clientX, y: e.clientY }
      // 選択解除のクリック後などブラウザが selection を更新するのを少し待つ
      requestAnimationFrame(() => updateFromSelection())
    }

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        stopSpeaking()
        hidePopover()
        return
      }
      if (e.shiftKey || e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        requestAnimationFrame(() => updateFromSelection())
      }
    }

    const handleSelectionChange = () => {
      const text = window.getSelection()?.toString().trim() ?? ''
      if (!text) {
        hidePopover()
      }
    }

    const handleScroll = () => {
      hidePopover()
    }

    const handleResize = () => {
      hidePopover()
    }

    // Chrome では voiceschanged 後にボイス一覧が読み込まれることがある
    const synth = window.speechSynthesis
    const handleVoicesChanged = () => {
      pickEnglishVoice()
    }
    synth.addEventListener?.('voiceschanged', handleVoicesChanged)

    document.addEventListener('mouseup', handleMouseUp)
    document.addEventListener('keyup', handleKeyUp)
    document.addEventListener('selectionchange', handleSelectionChange)
    window.addEventListener('scroll', handleScroll, true)
    window.addEventListener('resize', handleResize)

    return () => {
      synth.removeEventListener?.('voiceschanged', handleVoicesChanged)
      document.removeEventListener('mouseup', handleMouseUp)
      document.removeEventListener('keyup', handleKeyUp)
      document.removeEventListener('selectionchange', handleSelectionChange)
      window.removeEventListener('scroll', handleScroll, true)
      window.removeEventListener('resize', handleResize)
    }
  }, [updateFromSelection, hidePopover, stopSpeaking])

  const speak = useCallback(
    (rate: number) => {
      if (!selectionState || typeof window === 'undefined' || !('speechSynthesis' in window)) return

      // 同じ速度で再生中なら停止トグル
      if (speakingRate === rate && window.speechSynthesis.speaking) {
        stopSpeaking()
        return
      }

      window.speechSynthesis.cancel()

      const utterance = new SpeechSynthesisUtterance(selectionState.text)
      utterance.lang = 'en-US'
      utterance.rate = rate
      const voice = pickEnglishVoice()
      if (voice) {
        utterance.voice = voice
      }

      utterance.onstart = () => setSpeakingRate(rate)
      utterance.onend = () => setSpeakingRate(null)
      utterance.onerror = () => setSpeakingRate(null)

      setSpeakingRate(rate)
      window.speechSynthesis.speak(utterance)
    },
    [selectionState, speakingRate, stopSpeaking]
  )

  if (!selectionState) return null

  const isNormalSpeaking = speakingRate === 1
  const isSlowSpeaking = speakingRate === 0.7

  return (
    <div
      ref={popoverRef}
      data-tts-popover
      role="toolbar"
      aria-label="音声読み上げ"
      style={{
        left: `${selectionState.x}px`,
        top: `${selectionState.y}px`,
        transform: selectionState.placement === 'above' ? 'translate(-50%, -100%)' : 'translate(-50%, 0)',
      }}
      onMouseDown={(e) => {
        // クリックでテキスト選択が解除されないようにする
        e.preventDefault()
      }}
      className="fixed z-50 flex items-center gap-0.5 rounded-full bg-gray-900/95 px-1.5 py-1 text-white shadow-lg ring-1 ring-white/10 backdrop-blur-sm"
    >
      <button
        type="button"
        onClick={() => speak(1)}
        title={isNormalSpeaking ? '停止' : '通常速度で読み上げ'}
        className="flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-colors hover:bg-white/15 active:bg-white/25 cursor-pointer"
      >
        {isNormalSpeaking ? (
          <Square className="h-3.5 w-3.5 fill-current text-rose-400" />
        ) : (
          <Volume2 className="h-3.5 w-3.5 text-sky-300" />
        )}
        <span>{isNormalSpeaking ? '停止' : '読む'}</span>
      </button>
      <div className="h-3.5 w-px bg-white/20" />
      <button
        type="button"
        onClick={() => speak(0.7)}
        title={isSlowSpeaking ? '停止' : 'ゆっくり読み上げ (0.7x)'}
        className="flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition-colors hover:bg-white/15 active:bg-white/25 cursor-pointer"
      >
        {isSlowSpeaking ? (
          <Square className="h-3.5 w-3.5 fill-current text-rose-400" />
        ) : (
          <Turtle className="h-3.5 w-3.5 text-emerald-300" />
        )}
        <span>{isSlowSpeaking ? '停止' : 'ゆっくり'}</span>
      </button>
    </div>
  )
}
