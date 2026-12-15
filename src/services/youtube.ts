import axios from 'axios'

const YT_KEY = import.meta.env.VITE_YOUTUBE_API_KEY as string

export interface YtVideo {
  id:      string
  title:   string
  channel: string
  thumb:   string
}

/** Thrown when YouTube refuses requests for this API key (rate or daily limit). */
export class YouTubeLimitError extends Error {
  constructor() {
    super(
      'YouTube is limiting searches on this API key right now. Try again in a few minutes. ' +
      'If it keeps happening, the daily limit is used up and resets at 1:30 PM IST.'
    )
    this.name = 'YouTubeLimitError'
  }
}

// ── Cache: memory + localStorage, so a repeat search costs no API allowance ──
const CACHE_PREFIX = 'rf.yt.v1:'
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000
const memCache = new Map<string, YtVideo[]>()

function cacheGet(key: string): YtVideo[] | null {
  if (memCache.has(key)) return memCache.get(key)!
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key)
    if (!raw) return null
    const { at, items } = JSON.parse(raw) as { at: number; items: YtVideo[] }
    if (Date.now() - at > CACHE_TTL_MS) return null
    memCache.set(key, items)
    return items
  } catch {
    return null
  }
}

function cacheSet(key: string, items: YtVideo[]) {
  memCache.set(key, items)
  try { localStorage.setItem(CACHE_PREFIX + key, JSON.stringify({ at: Date.now(), items })) } catch { /* storage full */ }
}

function decodeEntities(s: string) {
  return s
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
}

/**
 * One YouTube search (costs 100 units of the 10,000/day allowance unless cached).
 * Only returns videos that are allowed to play inside the app's embedded player
 * and are viewable in India.
 */
export async function searchVideos(query: string, max = 6): Promise<YtVideo[]> {
  const key = `${query.trim().toLowerCase()}|${max}`
  const cached = cacheGet(key)
  if (cached) return cached

  try {
    // A dropped connection or a brief YouTube hiccup is retried (twice, with a
    // short wait) instead of failing the whole request
    let res: any
    for (let attempt = 0; ; attempt++) {
      try {
        res = await axios.get('https://www.googleapis.com/youtube/v3/search', {
          timeout: 12000,
          params: {
            key:             YT_KEY,
            q:               query,
            part:            'snippet',
            type:            'video',
            maxResults:      max,
            videoEmbeddable: 'true',   // skip videos that refuse to play in an embed
            videoSyndicated: 'true',   // …or that only play on youtube.com
            regionCode:      'IN',
          },
        })
        break
      } catch (e: any) {
        const st = e?.response?.status
        const transient = !st || st >= 500 || st === 408
        if (!transient || attempt >= 2) throw e
        await new Promise((r) => setTimeout(r, 900 * (attempt + 1)))
      }
    }
    const items: YtVideo[] = (res.data.items ?? []).map((v: any) => ({
      id:      v.id.videoId,
      title:   decodeEntities(v.snippet.title ?? ''),
      channel: decodeEntities(v.snippet.channelTitle ?? ''),
      thumb:   v.snippet.thumbnails?.medium?.url ?? v.snippet.thumbnails?.default?.url ?? '',
    }))
    cacheSet(key, items)
    return items
  } catch (err: any) {
    const status = err?.response?.status
    const reason = err?.response?.data?.error?.errors?.[0]?.reason ?? ''
    console.warn('YouTube search failed', status, reason || err?.message)
    if (status === 429 || /quota|rateLimit|dailyLimit/i.test(reason)) throw new YouTubeLimitError()
    if (!status) throw new YouTubeOfflineError()
    throw err
  }
}

/** Thrown when YouTube can't be reached at all (no internet, or it timed out). */
export class YouTubeOfflineError extends Error {
  constructor() {
    super('The forest can\'t reach YouTube right now. Check your internet connection and try again.')
    this.name = 'YouTubeOfflineError'
  }
}

/** Other playable versions of the song being played (used if it fails to play). */
export const songBackups = { forId: '', ids: [] as string[] }

/** Accepts youtube.com/watch?v=, youtu.be/, /shorts/, /embed/ links or a bare 11-char ID. */
export function parseYouTubeId(text: string): string | null {
  const t = text.trim()
  const m = t.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/))([\w-]{11})/i)
  if (m) return m[1]
  return /^[\w-]{11}$/.test(t) && /\d|[A-Z]/.test(t) && /[a-z]/.test(t) ? t : null
}

const GOOD = /official|audio|lyric|full song|video song|music video/i
const BAD_WORDS = ['reaction', 'karaoke', 'cover', 'status', 'shorts', 'instrumental', '8d', 'slowed', 'reverb', 'lofi', 'ringtone', 'teaser', 'trailer', 'remix']

/** Pick the most likely real song upload for what the user asked for. */
function pickBest(items: YtVideo[], query: string): YtVideo | null {
  const q = query.toLowerCase()
  let best: YtVideo | null = null
  let bestScore = -Infinity
  items.forEach((v, i) => {
    const title = v.title.toLowerCase()
    let score = -i * 0.5                       // keep YouTube's ranking as a tie-breaker
    if (GOOD.test(title)) score += 2
    for (const w of BAD_WORDS) {
      // Only penalise "lofi", "remix" etc. if the user didn't ask for it
      if (new RegExp(`\\b${w}\\b`).test(title) && !q.includes(w)) score -= 3
    }
    if (score > bestScore) { bestScore = score; best = v }
  })
  return best
}

/**
 * Find a playable song for a free-text request in any language
 * ("kesariya", "tum hi ho arijit", "blinding lights") or a pasted YouTube link.
 */
export async function findSong(query: string): Promise<YtVideo | null> {
  const id = parseYouTubeId(query)
  if (id) return { id, title: '', channel: '', thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` }

  const q = /\bsong\b/i.test(query) ? query : `${query} song`
  const items = await searchVideos(q, 6)
  const best = pickBest(items, query)
  // Keep the other results as backups, in case this upload won't play
  if (best) { songBackups.forId = best.id; songBackups.ids = items.filter((v) => v.id !== best.id).map((v) => v.id) }
  return best
}

/** Kept for older callers: video ID for a track name + artist. */
export async function findYouTubeId(trackName: string, artist: string): Promise<string | null> {
  return (await findSong(`${trackName} ${artist}`))?.id ?? null
}

/** Kept for older callers: video ID for a raw query. */
export async function searchYouTubeByQuery(query: string): Promise<string | null> {
  return (await findSong(query))?.id ?? null
}
