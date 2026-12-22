import { NextResponse } from 'next/server'
import { getDb, rowToTask } from '@/lib/db'
import { CURATED_VIDEOS } from '@/lib/ted-talks'

/**
 * DELETE /api/admin/clean-videos
 * Removes all video_listening tasks whose youtube_id is NOT in the curated list.
 */
export async function DELETE() {
  try {
    const db = getDb()
    const validIds = new Set(CURATED_VIDEOS.map(v => v.youtube_id))
    const rows = db.prepare("SELECT * FROM tasks WHERE type = 'video_listening'").all()

    const badIds = rows
      .map(rowToTask)
      .filter(t => {
        const content = t.content as { youtube_id?: string }
        return !content?.youtube_id || !validIds.has(content.youtube_id)
      })
      .map(t => t.id)

    if (badIds.length === 0) {
      return NextResponse.json({ deleted: 0, message: 'No invalid video tasks found.' })
    }

    const del = db.prepare('DELETE FROM tasks WHERE id = ?')
    for (const id of badIds) {
      del.run(id)
    }

    return NextResponse.json({
      deleted: badIds.length,
      message: `Deleted ${badIds.length} video_listening tasks with unverified YouTube IDs.`,
    })
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
