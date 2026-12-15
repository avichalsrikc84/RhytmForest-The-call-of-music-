import { useEffect, useRef } from 'react'
import { useForestStore } from '../store/useForestStore'
import { getRecommendations } from '../services/spotify'
import type { Zone, SpotifyTrack } from '../services/spotify'
import { setFallbacks } from '../world/songQueue'
import { resume } from '../world/save'

/**
 * Mount exactly once (in App). When the zone changes:
 *   1. Fetch track list via YouTube discovery (genre search queries per zone)
 *   2. Store the list — track.id IS the YouTube video ID
 *   3. Auto-play the first track immediately (no second lookup needed)
 * Running it in more than one component would search YouTube twice per zone.
 */
export function useMusicEngine() {
  const currentZone     = useForestStore((s) => s.currentZone)
  const setTracks       = useForestStore((s) => s.setTracks)
  const setCurrentTrack = useForestStore((s) => s.setCurrentTrack)
  const setYoutubeId    = useForestStore((s) => s.setYoutubeId)
  const setLoadingTracks= useForestStore((s) => s.setLoadingTracks)
  const setTrackError   = useForestStore((s) => s.setTrackError)
  const setEnergy       = useForestStore((s) => s.setEnergy)
  const setLanternColor = useForestStore((s) => s.setLanternColor)
  const setIsPlaying    = useForestStore((s) => s.setIsPlaying)

  const prevZone = useRef<string>('')

  useEffect(() => {
    if (currentZone === prevZone.current) return
    prevZone.current = currentZone

    const run = async () => {
      setLoadingTracks(true)
      setTrackError(null)
      setTracks([])
      setCurrentTrack(null)
      setYoutubeId(null)
      setIsPlaying(false)

      try {
        const tracks = await getRecommendations(currentZone as Zone, 8)
        setTracks(tracks)

        if (!tracks.length) {
          // (The last song still plays from its video ID even if the list didn't load)
          if (!resume.used && resume.track) { resume.used = true; playTrack(resume.track); setLoadingTracks(false); return }
          setTrackError('No tracks found for this zone.')
          setLoadingTracks(false)
          return
        }

        // First start: pick up the song you were listening to last time
        if (!resume.used && resume.track) { resume.used = true; playTrack(resume.track); return }
        resume.used = true
        playTrack(tracks[0])
      } catch (err: any) {
        if (!resume.used && resume.track) { resume.used = true; playTrack(resume.track); return }
        setTrackError(
          err?.response?.data?.message
          ?? err?.message
          ?? 'Could not load music for this zone.'
        )
      } finally {
        setLoadingTracks(false)
      }
    }

    run()
  }, [currentZone])

  // ── Zone → lantern color + baseline energy ─────────────────────────────────
  useEffect(() => {
    const map: Record<string, { color: string; energy: number }> = {
      deep_woods:      { color: '#4ade80', energy: 0.2  },
      sunlit_clearing: { color: '#fbbf24', energy: 0.65 },
      storm_ridge:     { color: '#a78bfa', energy: 0.95 },
      misty_river:     { color: '#38bdf8', energy: 0.4  },
      ancient_grove:   { color: '#d97706', energy: 0.35 },
    }
    const v = map[currentZone]
    if (v) { setLanternColor(v.color); setEnergy(v.energy) }
  }, [currentZone])

}

/** Play a track — track.id is already the YouTube video ID. Safe to call from anywhere. */
export function playTrack(track: SpotifyTrack) {
  const { setCurrentTrack, setYoutubeId } = useForestStore.getState()
  setFallbacks([])            // a list song: if it fails, the next one in the list plays instead
  setCurrentTrack(track)
  setYoutubeId(null)          // reset so the player reloads even for the same video
  setTimeout(() => useForestStore.getState().setYoutubeId(track.id), 50)
}
