'use client'

import { useState, useEffect } from 'react'
import { LearnedExpression } from '@/types'
import { ChevronLeft, Trash2, RotateCw, Eye, RefreshCw, Check } from 'lucide-react'
import Link from 'next/link'

export default function StockPage() {
  const [phrases, setPhrases] = useState<LearnedExpression[]>([])
  const [loading, setLoading] = useState(true)
  const [reviewQueue, setReviewQueue] = useState<LearnedExpression[] | null>(null)
  const [reviewIndex, setReviewIndex] = useState(0)
  const [revealed, setRevealed] = useState(false)

  useEffect(() => {
    fetch('/api/phrases', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : []))
      .then((data: LearnedExpression[]) => {
        setPhrases(data ?? [])
        setLoading(false)
      })
      .catch(() => setLoading(false))
  }, [])

  const deletePhrase = async (id: string) => {
    await fetch(`/api/phrases?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
    setPhrases(prev => prev.filter(p => p.id !== id))
  }

  const startReview = () => {
    const shuffled = [...phrases].sort(() => Math.random() - 0.5).slice(0, 10)
    setReviewQueue(shuffled)
    setReviewIndex(0)
    setRevealed(false)
  }

  const advanceReview = (requeue: boolean) => {
    if (!reviewQueue) return
    const current = reviewQueue[reviewIndex]
    const nextQueue = requeue ? [...reviewQueue, current] : reviewQueue
    if (requeue) setReviewQueue(nextQueue)
    setRevealed(false)
    setReviewIndex(i => i + 1)
  }

  const grouped = phrases.reduce<Record<string, LearnedExpression[]>>((acc, p) => {
    const key = p.task_type ?? 'other'
    return { ...acc, [key]: [...(acc[key] ?? []), p] }
  }, {})

  const reviewDone = reviewQueue !== null && reviewIndex >= reviewQueue.length
  const currentCard = reviewQueue && !reviewDone ? reviewQueue[reviewIndex] : null

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b border-gray-100 sticky top-0 z-10">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center gap-3">
          {reviewQueue ? (
            <button
              type="button"
              onClick={() => setReviewQueue(null)}
              className="text-gray-400 hover:text-gray-600"
              title="一覧に戻る"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
          ) : (
            <Link href="/dashboard" className="text-gray-400 hover:text-gray-600">
              <ChevronLeft className="w-5 h-5" />
            </Link>
          )}
          <h1 className="font-bold text-gray-900">
            {reviewQueue ? 'フレーズ復習' : 'Saved Phrases'}
          </h1>
          <div className="ml-auto flex items-center gap-3">
            {!reviewQueue && phrases.length > 0 && (
              <button
                type="button"
                onClick={startReview}
                className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 transition-colors"
              >
                <RotateCw className="w-3.5 h-3.5" />
                復習する
              </button>
            )}
            <span className="text-xs text-gray-400">{phrases.length}件</span>
          </div>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 py-6">
        {loading ? (
          <div className="flex items-center justify-center py-20">
            <div className="w-6 h-6 border-2 border-indigo-400 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : reviewQueue ? (
          reviewDone ? (
            <div className="bg-white rounded-2xl border border-gray-100 p-8 text-center space-y-4">
              <p className="text-lg font-bold text-gray-900">このセットの復習完了</p>
              <p className="text-sm text-gray-500">少し時間を空けてからまたサッと回してみてください。</p>
              <div className="flex gap-2 justify-center pt-2">
                <button
                  type="button"
                  onClick={startReview}
                  className="px-4 py-2.5 bg-indigo-600 text-white rounded-xl text-sm font-medium hover:bg-indigo-700 transition-colors"
                >
                  もう1セット回す
                </button>
                <button
                  type="button"
                  onClick={() => setReviewQueue(null)}
                  className="px-4 py-2.5 bg-white border border-gray-200 text-gray-700 rounded-xl text-sm font-medium hover:bg-gray-50 transition-colors"
                >
                  一覧に戻る
                </button>
              </div>
            </div>
          ) : currentCard && (
            <div className="space-y-4">
              <div className="flex items-center justify-between text-xs text-gray-400 px-1">
                <span>{currentCard.task_type ? currentCard.task_type.replace(/_/g, ' ') : 'phrase'}</span>
                <span>{reviewIndex + 1} / {reviewQueue.length}</span>
              </div>

              <div className="bg-white rounded-2xl border border-gray-200 p-6 space-y-5">
                {currentCard.meaning_ja ? (
                  <div className="space-y-1.5">
                    <p className="text-xs text-indigo-500 font-semibold">英語で言ってみる</p>
                    <p className="text-lg font-semibold text-gray-900 leading-relaxed">{currentCard.meaning_ja}</p>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <p className="text-xs text-indigo-500 font-semibold">使って1文作ってみる</p>
                    <p className="text-lg font-semibold text-gray-900">{currentCard.phrase}</p>
                  </div>
                )}

                {revealed ? (
                  <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 space-y-1">
                    <p className="text-xs text-emerald-700 font-semibold">フレーズ</p>
                    <p className="text-lg font-bold text-gray-900">{currentCard.phrase}</p>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setRevealed(true)}
                    className="w-full py-3 bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-xl text-sm font-medium hover:bg-indigo-100 transition-colors inline-flex items-center justify-center gap-1.5"
                  >
                    <Eye className="w-4 h-4" />
                    答えを見る
                  </button>
                )}
              </div>

              {revealed && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => advanceReview(true)}
                    className="flex-1 py-3 bg-white border border-gray-200 text-gray-700 rounded-xl text-sm font-medium hover:border-amber-300 hover:text-amber-700 transition-colors inline-flex items-center justify-center gap-1.5"
                  >
                    <RefreshCw className="w-4 h-4" />
                    もう1回
                  </button>
                  <button
                    type="button"
                    onClick={() => advanceReview(false)}
                    className="flex-1 py-3 bg-emerald-600 text-white rounded-xl text-sm font-medium hover:bg-emerald-700 transition-colors inline-flex items-center justify-center gap-1.5"
                  >
                    <Check className="w-4 h-4" />
                    OK →
                  </button>
                </div>
              )}
            </div>
          )
        ) : phrases.length === 0 ? (
          <div className="text-center py-20 space-y-2">
            <p className="text-gray-400 text-sm">保存したフレーズはまだありません</p>
            <p className="text-gray-300 text-xs">タスク中にブックマークアイコンを押すと保存されます</p>
          </div>
        ) : (
          <div className="space-y-6">
            {Object.entries(grouped).map(([type, items]) => (
              <div key={type}>
                <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2 px-1">
                  {type.replace(/_/g, ' ')}
                </p>
                <div className="flex flex-wrap gap-2">
                  {items.map(p => (
                    <PhraseCard key={p.id} phrase={p} onDelete={() => deletePhrase(p.id)} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  )
}

function PhraseCard({ phrase, onDelete }: { phrase: LearnedExpression; onDelete: () => void }) {
  const [expanded, setExpanded] = useState(false)

  return (
    <div
      onClick={() => setExpanded(e => !e)}
      className="cursor-pointer bg-white border border-gray-100 rounded-xl px-3 py-2 hover:border-indigo-200 transition-all group relative"
    >
      <p className="text-sm font-medium text-gray-800 pr-5">{phrase.phrase}</p>
      {expanded && phrase.meaning_ja && (
        <p className="text-xs text-gray-500 mt-1">{phrase.meaning_ja}</p>
      )}
      <button
        onClick={e => { e.stopPropagation(); onDelete() }}
        className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 text-gray-300 hover:text-red-400 transition-all"
      >
        <Trash2 className="w-3 h-3" />
      </button>
    </div>
  )
}
