/**
 * Music discovery via YouTube Data API.
 * Replaces Spotify recommendations (Spotify restricted new apps to Premium-only).
 * Each zone has curated search queries; YouTube returns real tracks that play immediately.
 */
import { searchVideos, YouTubeLimitError } from './youtube'
import { musicPeriod, type MusicPeriod } from '../world/timeOfDay'

export type Zone = 'deep_woods' | 'sunlit_clearing' | 'storm_ridge' | 'misty_river' | 'ancient_grove'

export interface SpotifyTrack {
  id:         string
  name:       string
  artist:     string
  album:      string
  albumArt:   string
  previewUrl: string | null
  duration:   number
  energy:     number
  tempo:      number
  valence:    number
}

// ── Zone → search queries (two per time of day) + energy hints ───────────────
type ZoneConfig = {
  queries: Record<MusicPeriod, [string, string]>
  energy: number
  tempo: number
  valence: number
}

const ZONE_QUERIES: Record<Zone, ZoneConfig> = {
  deep_woods: {
    queries: {
      morning: ['peaceful ambient instrumental music', 'calm piano morning music'],
      day:     ['lo-fi study music forest', 'ambient forest music relaxing'],
      evening: ['cinematic orchestral ambient nature', 'mysterious forest soundscape music'],
      night:   ['ethereal ambient music sleep', 'deep ambient meditation music'],
    },
    energy: 0.2, tempo: 72, valence: 0.3,
  },
  sunlit_clearing: {
    queries: {
      morning: ['sunny indie folk acoustic', 'uplifting acoustic guitar music'],
      day:     ['happy indie pop upbeat music', 'feel good pop songs playlist'],
      evening: ['fun summer indie pop', 'cheerful indie music playlist'],
      night:   ['chill indie pop night', 'mellow acoustic singer songwriter'],
    },
    energy: 0.72, tempo: 120, valence: 0.85,
  },
  storm_ridge: {
    queries: {
      morning: ['powerful cinematic metal music', 'dramatic orchestral metal hybrid'],
      day:     ['epic dark metal instrumental', 'heavy cinematic music epic'],
      evening: ['dark fantasy battle music', 'intense dark electronic music'],
      night:   ['dark ambient atmospheric metal', 'dark synthwave night drive'],
    },
    energy: 0.95, tempo: 160, valence: 0.2,
  },
  misty_river: {
    queries: {
      morning: ['morning coffee jazz', 'bossa nova cafe music'],
      day:     ['smooth jazz saxophone music', 'neo soul RnB chill music'],
      evening: ['soulful RnB ballad', 'soul music classics playlist'],
      night:   ['late night jazz soul playlist', 'jazz piano night music'],
    },
    energy: 0.45, tempo: 90, valence: 0.55,
  },
  ancient_grove: {
    queries: {
      morning: ['Celtic folk acoustic guitar', 'folk acoustic singer songwriter'],
      day:     ['world music acoustic instrumental', 'indie folk acoustic playlist'],
      evening: ['acoustic folk music storytelling', 'tribal world music percussion'],
      night:   ['ancient world music meditation', 'medieval folk music instrumental'],
    },
    energy: 0.38, tempo: 95, valence: 0.6,
  },
}

// ── YouTube search → track list ───────────────────────────────────────────────
/**
 * Two searches per zone, picked by the time of day (brighter in the morning,
 * calmer at night). Each search is cached for 7 days, so every one of the 40
 * phrases is searched at most once a week.
 */
export async function getRecommendations(zone: Zone, limit = 8): Promise<SpotifyTrack[]> {
  const cfg  = ZONE_QUERIES[zone]
  const pair = cfg.queries[musicPeriod()]

  const results = await Promise.allSettled(pair.map((q) => searchVideos(q, 6)))

  const videos = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
  if (!videos.length) {
    const limitHit = results.find((r) => r.status === 'rejected' && r.reason instanceof YouTubeLimitError)
    if (limitHit) throw (limitHit as PromiseRejectedResult).reason
  }

  return videos
    // Two searches can return the same video — keep each one once
    .filter((v, i, all) => all.findIndex((o) => o.id === v.id) === i)
    .slice(0, limit)
    .map((v) => {
      const { name, artist } = parseYouTubeTitle(v.title, v.channel)
      return {
        id:         v.id,
        name,
        artist,
        album:      '',
        albumArt:   v.thumb,
        previewUrl: null,
        duration:   0,        // YouTube search results don't include duration
        energy:     cfg.energy,
        tempo:      cfg.tempo,
        valence:    cfg.valence,
      }
    })
}

export function parseYouTubeTitle(title: string, channel: string): { name: string; artist: string } {
  // Strip common suffixes: (Official Video), [Official Audio], (Lyrics), etc.
  const clean = title
    .replace(/\(official\s*(music\s*)?video\)/gi, '')
    .replace(/\[official\s*(music\s*)?video\]/gi, '')
    .replace(/\(official\s*audio\)/gi, '')
    .replace(/\[official\s*audio\]/gi, '')
    .replace(/\(lyrics?\)/gi, '')
    .replace(/\[lyrics?\]/gi, '')
    .replace(/\(ft\..*?\)/gi, '')
    .replace(/\(feat\..*?\)/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim()

  // Try "Artist - Song" or "Artist – Song"
  const sep = clean.match(/^(.+?)\s[–\-]\s(.+)$/)
  if (sep) {
    return { artist: sep[1].trim(), name: sep[2].trim() }
  }

  // Fallback — full title as name, channel as artist
  return { name: clean, artist: channel.replace(/\s*(VEVO|Music|Official|Records)$/i, '').trim() }
}

// Keep this export so the rest of the codebase compiles unchanged
export async function getSpotifyToken(): Promise<string> {
  return 'youtube-mode'
}
