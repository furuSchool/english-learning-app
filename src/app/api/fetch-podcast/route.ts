import { NextResponse } from 'next/server'
import { callAgyJson } from '@/lib/agy'

const BBC_RSS = 'https://podcasts.files.bbci.co.uk/p02pc9zn.rss'

interface PodcastEpisode {
  title: string
  audio_url: string
  description: string
}

async function fetchLatestBBCEpisode(): Promise<PodcastEpisode | null> {
  const res = await fetch(BBC_RSS, { next: { revalidate: 3600 } })
  if (!res.ok) return null
  const xml = await res.text()

  const titleMatch = xml.match(/<item>[\s\S]*?<title><!\[CDATA\[(.*?)\]\]><\/title>/)
  const enclosureMatch = xml.match(/<enclosure[^>]+url="([^"]+)"/)
  const descMatch = xml.match(/<item>[\s\S]*?<description><!\[CDATA\[(.*?)\]\]><\/description>/)

  if (!enclosureMatch) return null

  return {
    title: titleMatch?.[1] ?? 'BBC Global News Podcast',
    audio_url: enclosureMatch[1],
    description: descMatch?.[1]?.replace(/<[^>]+>/g, '').slice(0, 500) ?? '',
  }
}

const PODCAST_SCHEMA = {
  type: 'object',
  properties: {
    questions: {
      type: 'array',
      items: { type: 'string' },
    },
  },
  required: ['questions'],
}

export async function GET() {
  try {
    const episode = await fetchLatestBBCEpisode()
    if (!episode) {
      return NextResponse.json({ error: 'Could not fetch podcast' }, { status: 404 })
    }

    const prompt = `Based on this BBC Global News Podcast episode description, generate 2 listening comprehension + opinion questions in English.

Episode: "${episode.title}"
Description: "${episode.description}"

Questions should:
1. Check basic comprehension (what happened / who was involved)
2. Ask for the listener's reaction or opinion

Return ONLY JSON: { "questions": ["...", "..."] }.`

    const { questions } = await callAgyJson<{ questions: string[] }>({
      prompt,
      jsonSchema: PODCAST_SCHEMA,
    })

    return NextResponse.json({
      episode_title: episode.title,
      audio_url: episode.audio_url,
      description: episode.description,
      questions: questions.slice(0, 2),
    })
  } catch (error) {
    console.error('fetch-podcast error:', error)
    return NextResponse.json({ error: 'Failed to fetch podcast' }, { status: 500 })
  }
}
