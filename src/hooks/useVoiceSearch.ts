import { useEffect, useRef, useCallback } from 'react'
import { useForestStore } from '../store/useForestStore'
import { findSong, YouTubeLimitError, YouTubeOfflineError, songBackups } from '../services/youtube'
import { setFallbacks } from '../world/songQueue'
import { parseYouTubeTitle } from '../services/spotify'

declare global {
  interface Window {
    SpeechRecognition: any
    webkitSpeechRecognition: any
  }
}

/**
 * Manages the full bird voice-search lifecycle:
 *   summonBird()  → bird flies to hand
 *   startListening() → mic opens, speech captured
 *   After result → bird flies to tree → sky reveal → music plays
 */
export function useVoiceSearch() {
  const recognitionRef = useRef<any>(null)

  const setBirdPhase      = useForestStore((s) => s.setBirdPhase)
  const setVoiceQuery     = useForestStore((s) => s.setVoiceQuery)
  const setVoiceListening = useForestStore((s) => s.setVoiceListening)
  const setVoiceSupported = useForestStore((s) => s.setVoiceSupported)
  const setBirdSongTitle  = useForestStore((s) => s.setBirdSongTitle)
  const setYoutubeId      = useForestStore((s) => s.setYoutubeId)
  const setCurrentTrack   = useForestStore((s) => s.setCurrentTrack)
  const setIsPlaying      = useForestStore((s) => s.setIsPlaying)
  const setTrackError     = useForestStore((s) => s.setTrackError)
  const setLoadingTracks  = useForestStore((s) => s.setLoadingTracks)

  // Detect speech recognition support
  useEffect(() => {
    const supported = !!(window.SpeechRecognition || window.webkitSpeechRecognition)
    setVoiceSupported(supported)
  }, [setVoiceSupported])

  /** Step 1 — user clicks the bird button, bird flies to hand */
  const summonBird = useCallback(() => {
    setBirdPhase('flying_to_hand')
    // After 2.2s flight animation, land on hand
    setTimeout(() => setBirdPhase('on_hand'), 3500)   // the ring of light opens (1.1 s), then the phoenix flies down (2.4 s)
  }, [setBirdPhase])

  /** Step 2 — open microphone */
  const startListening = useCallback(() => {
    setBirdPhase('listening')
    setVoiceListening(true)

    const SR = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!SR) {
      // Fallback: treat as text input mode
      return
    }

    const rec = new SR()
    recognitionRef.current = rec
    rec.lang = 'en-IN'   // understands Hindi/Indian song names as well as English
    rec.continuous = false
    rec.interimResults = true
    rec.maxAlternatives = 1

    rec.onresult = (e: any) => {
      const transcript = Array.from(e.results as any[])
        .map((r: any) => r[0].transcript)
        .join('')
      setVoiceQuery(transcript)
    }

    rec.onend = () => {
      setVoiceListening(false)
      const query = useForestStore.getState().voiceQuery
      if (query.trim()) {
        commitSearch(query.trim())
      } else {
        setBirdPhase('idle')
      }
    }

    rec.onerror = () => {
      setVoiceListening(false)
      setBirdPhase('on_hand') // back to on_hand so user can retry
    }

    rec.start()
  }, [setBirdPhase, setVoiceListening, setVoiceQuery])

  /** Stop listening early and commit what was heard */
  const stopListening = useCallback(() => {
    recognitionRef.current?.stop()
  }, [])

  /** Step 3 — submit typed query (fallback when no mic) */
  const submitTextSearch = useCallback((query: string) => {
    setVoiceQuery(query)
    commitSearch(query)
  }, [setVoiceQuery])

  /** Internal — kick off bird-flies-to-tree → sky reveal → play */
  async function commitSearch(query: string) {
    setTrackError(null)   // clear any message from a previous search
    setBirdPhase('flying_to_tree')
    setBirdSongTitle(query)

    // Bird flight to tree takes 2.8s
    await delay(2800)
    setBirdPhase('perched')

    // Brief perch, then sky descend
    await delay(800)
    setBirdPhase('song_descending')
    setLoadingTracks(true)

    try {
      const song = await findSong(query)
      if (!song) {
        setTrackError(`The forest couldn't find "${query}". Try adding the singer's name.`)
        setBirdPhase('idle')
        setLoadingTracks(false)
        return
      }

      const ytId = song.id
      // Other uploads of the same song, tried automatically if this one won't play
      setFallbacks(songBackups.forId === ytId ? songBackups.ids : [])
      const parsed = song.title ? parseYouTubeTitle(song.title, song.channel) : null
      const name = parsed?.name || toTitleCase(query)
      setBirdSongTitle(name)
      setCurrentTrack({
        id:         ytId,
        name,
        artist:     parsed?.artist || 'YouTube',
        album:      '',
        albumArt:   song.thumb,
        previewUrl: null,
        duration:   0,
        energy:     0.5,
        tempo:      100,
        valence:    0.5,
      })
      setYoutubeId(ytId)
      setIsPlaying(true)
      setLoadingTracks(false)

      // Notes finish descending, the bird rests on the tree for a moment,
      // then it's ready to be called again.
      await delay(1500)
      setBirdPhase('perched')
      await delay(3000)
      setBirdPhase('idle')
      setVoiceQuery('')
    } catch (err) {
      // Say what actually happened, so it's clear what to do
      setTrackError(err instanceof YouTubeLimitError || err instanceof YouTubeOfflineError ? (err as Error).message
        : (err as { response?: { status?: number } })?.response?.status === 403
          ? 'YouTube refused the search. The API key may be wrong or restricted.'
          : 'YouTube had a problem with that search. Please try again in a moment.')
      setBirdPhase('idle')
      setLoadingTracks(false)
    }
  }

  /** Cancel and reset */
  const dismissBird = useCallback(() => {
    recognitionRef.current?.abort()
    setVoiceListening(false)
    setVoiceQuery('')
    setBirdPhase('idle')
  }, [setBirdPhase, setVoiceListening, setVoiceQuery])

  return { summonBird, startListening, stopListening, submitTextSearch, dismissBird }
}

function delay(ms: number) {
  return new Promise<void>((r) => setTimeout(r, ms))
}

function toTitleCase(s: string) {
  return s.replace(/\w\S*/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
}
