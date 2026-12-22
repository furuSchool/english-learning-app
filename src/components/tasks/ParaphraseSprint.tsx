'use client'

import { useState } from 'react'
import { ParaphraseSprintContent } from '@/types'
import VoiceRecorder from '@/components/ui/VoiceRecorder'
import FeedbackPanel, { FeedbackLoading, FeedbackError } from '@/components/ui/FeedbackPanel'
import { useFeedback } from '@/lib/useFeedback'
import { BookMarked, Eye, HelpCircle } from 'lucide-react'

interface Props {
  taskId: string
  content: ParaphraseSprintContent
  onComplete: (transcript: string) => void
}

export default function ParaphraseSprint({ taskId, content, onComplete }: Props) {
  const [index, setIndex] = useState(0)
  const [showNote, setShowNote] = useState(false)
  const [showExamples, setShowExamples] = useState(false)
  const [savedIndices, setSavedIndices] = useState<Set<number>>(new Set())
  const [currentAnswer, setCurrentAnswer] = useState('')
  const [allAnswers, setAllAnswers] = useState<string[]>([])
  const { feedback, loading, error, getFeedback, clearFeedback } = useFeedback()

  const total = content.items.length
  const item = content.items[index]
  const isLast = index + 1 >= total

  const saveExample = async (exIdx: number, phrase: string) => {
    if (savedIndices.has(exIdx)) return
    setSavedIndices(prev => new Set([...prev, exIdx]))
    await fetch('/api/save-phrase', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phrase,
        meaning_ja: `${item.formal_english} の口語言い換え`,
        task_type: 'paraphrase_sprint',
      }),
    }).catch(() => {})
  }

  const handleSubmit = () => {
    getFeedback('paraphrase_sprint', {
      formal_english: item.formal_english,
      user_paraphrase: currentAnswer.trim() || '(no answer)',
    }, taskId)
  }

  const handleNext = () => {
    const updated = [...allAnswers, currentAnswer.trim() || '(self-checked)']
    if (isLast) {
      const log = content.items
        .map((it, i) => `Formal: ${it.formal_english}\nCasual: ${updated[i]}`)
        .join('\n\n')
      onComplete(log)
      return
    }
    setAllAnswers(updated)
    setCurrentAnswer('')
    setShowNote(false)
    setShowExamples(false)
    setSavedIndices(new Set())
    clearFeedback()
    setIndex(i => i + 1)
  }

  return (
    <div className="space-y-5">
      <div className="text-xs text-gray-500 bg-gray-50 rounded-lg px-3 py-2">
        🎤 Warmup — 硬い英語を見て、会話でパッと出るシンプルな英語に言い換えてください
      </div>

      {/* Progress bar */}
      <div className="flex items-center gap-1.5">
        {content.items.map((_, i) => (
          <div
            key={i}
            className={`h-1.5 flex-1 rounded-full transition-colors ${
              i < index ? 'bg-emerald-500' : i === index ? 'bg-indigo-500' : 'bg-gray-200'
            }`}
          />
        ))}
      </div>

      <div className="bg-indigo-50 rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs text-indigo-500 font-semibold">Formal / Written English</span>
          <span className="text-xs text-indigo-500 font-semibold">{index + 1} / {total}</span>
        </div>

        <p className="text-gray-900 font-semibold text-base leading-relaxed">
          &ldquo;{item.formal_english}&rdquo;
        </p>

        {item.hard_word_note_ja && (
          <div>
            <button
              type="button"
              onClick={() => setShowNote(v => !v)}
              className="inline-flex items-center gap-1 text-xs text-indigo-600 hover:text-indigo-800"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              {showNote ? 'ヒントを隠す' : '意味・ヒントを見る'}
            </button>
            {showNote && (
              <p className="mt-1.5 text-xs text-gray-600 bg-white/80 rounded-lg px-3 py-2 border border-indigo-100">
                {item.hard_word_note_ja}
              </p>
            )}
          </div>
        )}
      </div>

      {showExamples && !feedback && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 space-y-2">
          <p className="text-xs font-semibold text-emerald-700">口語での言い換え例</p>
          {item.casual_examples.map((ex, i) => (
            <div key={i} className="flex items-center justify-between gap-2 bg-white rounded-lg px-3 py-2 border border-emerald-100">
              <p className="text-sm font-medium text-gray-800">&ldquo;{ex}&rdquo;</p>
              <button
                type="button"
                onClick={() => saveExample(i, ex)}
                disabled={savedIndices.has(i)}
                className={`p-1 rounded-lg shrink-0 ${savedIndices.has(i) ? 'text-emerald-600' : 'text-gray-300 hover:text-indigo-600'}`}
                title="フレーズに保存"
              >
                <BookMarked className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      {!feedback && !loading && (
        <>
          <VoiceRecorder key={index} onTranscript={text => setCurrentAnswer(text)} />

          <div className="flex flex-wrap gap-2">
            {!showExamples ? (
              <button
                type="button"
                onClick={() => setShowExamples(true)}
                className="flex-1 py-3 bg-white border border-gray-200 text-gray-700 rounded-xl font-medium text-sm hover:border-indigo-300 hover:text-indigo-700 transition-colors inline-flex items-center justify-center gap-1.5"
              >
                <Eye className="w-4 h-4" />
                言い換え例を見る
              </button>
            ) : (
              <button
                type="button"
                onClick={handleNext}
                className="flex-1 py-3 bg-indigo-600 text-white rounded-xl font-medium text-sm hover:bg-indigo-700 transition-colors"
              >
                {isLast ? '完了 →' : '次の問題へ →'}
              </button>
            )}

            {currentAnswer.trim() && (
              <button
                type="button"
                onClick={handleSubmit}
                className="flex-1 py-3 bg-emerald-600 text-white rounded-xl font-medium text-sm hover:bg-emerald-700 transition-colors"
              >
                添削してもらう
              </button>
            )}

            {!showExamples && (
              <button
                type="button"
                onClick={handleNext}
                className="px-4 py-3 text-sm text-gray-400 hover:text-gray-600 rounded-xl border border-gray-200 hover:border-gray-300 transition-colors"
              >
                スキップ
              </button>
            )}
          </div>
        </>
      )}

      {loading && <FeedbackLoading />}
      {error && <FeedbackError error={error} onSkip={handleNext} />}
      {feedback && (
        <FeedbackPanel
          feedback={feedback}
          taskType="paraphrase_sprint"
          onContinue={handleNext}
          continueLabel={isLast ? '完了 →' : '次の問題へ →'}
        />
      )}
    </div>
  )
}
