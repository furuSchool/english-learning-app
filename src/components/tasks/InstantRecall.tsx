'use client'

import { useState } from 'react'
import { InstantRecallContent } from '@/types'
import VoiceRecorder from '@/components/ui/VoiceRecorder'
import FeedbackPanel, { FeedbackLoading, FeedbackError } from '@/components/ui/FeedbackPanel'
import { useFeedback } from '@/lib/useFeedback'
import { BookMarked, Eye, HelpCircle } from 'lucide-react'

interface Props {
  taskId: string
  content: InstantRecallContent
  onComplete: (transcript: string) => void
}

export default function InstantRecall({ taskId, content, onComplete }: Props) {
  const [index, setIndex] = useState(0)
  const [showHint, setShowHint] = useState(false)
  const [showSample, setShowSample] = useState(false)
  const [saved, setSaved] = useState(false)
  const [currentAnswer, setCurrentAnswer] = useState('')
  const [allAnswers, setAllAnswers] = useState<string[]>([])
  const { feedback, loading, error, getFeedback, clearFeedback } = useFeedback()

  const total = content.items.length
  const item = content.items[index]
  const isLast = index + 1 >= total

  const saveSample = async () => {
    if (saved) return
    setSaved(true)
    await fetch('/api/save-phrase', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phrase: item.sample_english,
        meaning_ja: item.japanese,
        task_type: 'instant_recall',
      }),
    }).catch(() => {})
  }

  const handleSubmit = () => {
    getFeedback('instant_recall', {
      japanese: item.japanese,
      grammar_focus: item.grammar_focus,
      sample_english: item.sample_english,
      user_answer: currentAnswer.trim() || '(no answer)',
    }, taskId)
  }

  const handleNext = () => {
    const updated = [...allAnswers, currentAnswer.trim() || '(self-checked)']
    if (isLast) {
      const log = content.items
        .map((it, i) => `[${it.grammar_focus}] ${it.japanese}\nMy answer: ${updated[i]}\nSample: ${it.sample_english}`)
        .join('\n\n')
      onComplete(log)
      return
    }
    setAllAnswers(updated)
    setCurrentAnswer('')
    setShowHint(false)
    setShowSample(false)
    setSaved(false)
    clearFeedback()
    setIndex(i => i + 1)
  }

  return (
    <div className="space-y-5">
      <div className="text-xs text-gray-500 bg-gray-50 rounded-lg px-3 py-2">
        🎤 Expression — 日本語を見て、受験文法の型を思い出しながらすぐ声に出してください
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

      {/* Prompt card */}
      <div className="bg-indigo-50 rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-white text-indigo-700 border border-indigo-200">
            {item.grammar_focus}
          </span>
          <span className="text-xs text-indigo-500 font-semibold">
            {index + 1} / {total}
          </span>
        </div>

        <p className="text-gray-900 font-semibold text-base leading-relaxed">{item.japanese}</p>

        {item.hint_words?.length > 0 && (
          <div>
            <button
              type="button"
              onClick={() => setShowHint(v => !v)}
              className="inline-flex items-center gap-1 text-xs text-indigo-600 hover:text-indigo-800"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              {showHint ? 'ヒントを隠す' : '単語ヒントを見る'}
            </button>
            {showHint && (
              <p className="mt-1.5 text-xs text-gray-600 bg-white/80 rounded-lg px-3 py-2 border border-indigo-100">
                キーワード: {item.hint_words.join(' / ')}
              </p>
            )}
          </div>
        )}
      </div>

      {showSample && !feedback && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-emerald-700">解答例</span>
            <button
              type="button"
              onClick={saveSample}
              disabled={saved}
              className={`p-1 rounded-lg transition-colors ${saved ? 'text-emerald-600' : 'text-gray-400 hover:text-indigo-600'}`}
              title="フレーズに保存"
            >
              <BookMarked className="w-4 h-4" />
            </button>
          </div>
          <p className="text-base font-medium text-gray-900">{item.sample_english}</p>
        </div>
      )}

      {!feedback && !loading && (
        <>
          <VoiceRecorder key={index} onTranscript={text => setCurrentAnswer(text)} />

          <div className="flex flex-wrap gap-2">
            {!showSample ? (
              <button
                type="button"
                onClick={() => setShowSample(true)}
                className="flex-1 py-3 bg-white border border-gray-200 text-gray-700 rounded-xl font-medium text-sm hover:border-indigo-300 hover:text-indigo-700 transition-colors inline-flex items-center justify-center gap-1.5"
              >
                <Eye className="w-4 h-4" />
                解答例を見る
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

            {!showSample && (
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
        <>
          <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3">
            <p className="text-xs text-emerald-700 font-semibold mb-0.5">基準となる解答例</p>
            <p className="text-sm text-gray-800">{item.sample_english}</p>
          </div>
          <FeedbackPanel
            feedback={feedback}
            taskType="instant_recall"
            onContinue={handleNext}
            continueLabel={isLast ? '完了 →' : '次の問題へ →'}
          />
        </>
      )}
    </div>
  )
}
