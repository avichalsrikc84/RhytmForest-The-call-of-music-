import { useCaptions, VOICE_DUCK } from '../world/voice'
import { useEffect } from 'react'
import { useForestStore } from '../store/useForestStore'
import { useNight } from '../world/night'
import { songQueue } from '../world/songQueue'
import { playTrack } from './useMusicEngine'

declare global {
  interface Window {
    YT: any
    onYouTubeIframeAPIReady: () => void
  }
}

/**
 * ONE hidden YouTube player for the whole app.
 *
 * It lives at module level on purpose: when this hook ran in two components,
 * each made its own player, so every song played twice with a small delay
 * between them ("dual audio").
 */
let player: any = null
let container: HTMLDivElement | null = null
let tickId = 0
let mounted = 0

function loadYTScript() {
  if (document.getElementById('yt-iframe-api')) return
  const tag = document.createElement('script')
  tag.id  = 'yt-iframe-api'
  tag.src = 'https://www.youtube.com/iframe_api'
  document.head.appendChild(tag)
}

function stopTick() {
  if (tickId) cancelAnimationFrame(tickId)
  tickId = 0
}

/** Progress, duration and forest energy — updated ~4×/sec while playing. */
function startTick() {
  stopTick()
  let last = 0
  const tick = (now: number) => {
    if (!player) return
    if (now - last >= 250) {
      last = now
      try {
        const s = useForestStore.getState()
        const current  = player.getCurrentTime?.() ?? 0
        const duration = player.getDuration?.() ?? 0
        s.setTrackProgress(duration > 0 ? current / duration : 0)
        if (duration > 0 && s.trackDuration !== duration) s.setTrackDuration(duration)
        const trackEnergy = s.currentTrack?.energy ?? 0.4
        const noise = (Math.random() - 0.5) * 0.08
        s.setEnergy(Math.max(0.05, Math.min(1, trackEnergy + noise)))
      } catch { /* player not ready yet */ }
    }
    tickId = requestAnimationFrame(tick)
  }
  tickId = requestAnimationFrame(tick)
}

function destroyPlayer() {
  stopTick()
  clearTimeout(watchdog)
  ready = false
  if (player) {
    try { player.destroy() } catch { /* already gone */ }
    player = null
  }
}

let ready = false          // the player has finished loading and can take new songs
let watchdog = 0
let retriedId = ''         // a video already given one second chance

/**
 * A song that won't start within a while (stuck loading, blocked silently)
 * is treated like an error, so you're never left in silence.
 */
function armWatchdog(id: string) {
  clearTimeout(watchdog)
  watchdog = window.setTimeout(() => {
    const st = useForestStore.getState()
    if (st.youtubeId !== id) return
    const state = player?.getPlayerState?.()
    if (state === 1 || state === 2) return          // playing, or you paused it
    handleFailure(id, -1)
  }, 15000)
}

/** Something went wrong with this video: retry, try another upload, or explain. */
function handleFailure(id: string, code: number) {
  const st = useForestStore.getState()
  clearTimeout(watchdog)
  // A glitch in the player (5) or a stall: one fresh try of the same video
  if ((code === 5 || code === -1) && retriedId !== id) {
    retriedId = id
    destroyPlayer()
    createPlayer(id)
    return
  }
  songQueue.failStreak++
  // Another upload of the same song
  const alt = songQueue.fallbacks.shift()
  if (alt && songQueue.failStreak < 8) {
    st.setYoutubeId(null)
    setTimeout(() => useForestStore.getState().setYoutubeId(alt), 50)
    return
  }
  // From a zone's list: the next song in it
  const { tracks, currentTrack } = st
  if (tracks.length > 1 && currentTrack && tracks.some((t) => t.id === currentTrack.id) && songQueue.failStreak < Math.min(8, tracks.length)) {
    const i = tracks.findIndex((t) => t.id === currentTrack.id)
    playTrack(tracks[(i + 1) % tracks.length])
    return
  }
  st.setTrackError(
    code === 101 || code === 150 || code === 153 ? 'The uploader doesn\'t allow this song to play outside YouTube. Try another one.'
    : code === 100 ? 'This video has been removed from YouTube. Try another song.'
    : !navigator.onLine ? 'You\'re offline. Connect to the internet to play music.'
    : 'YouTube couldn\'t play this song right now. Try again, or pick another.')
  st.setIsPlaying(false)
}

function createPlayer(videoId: string) {
  // Reuse the player that's already loaded: much faster, and no stutter from
  // building a new YouTube frame for every song
  if (player && ready && player.loadVideoById) {
    useForestStore.getState().setTrackDuration(0)
    try {
      player.loadVideoById(videoId)
      armWatchdog(videoId)
      return
    } catch { /* fall through to a fresh player */ }
  }
  destroyPlayer()
  if (!container) return
  const el = document.createElement('div')
  container.innerHTML = ''
  container.appendChild(el)

  const s = useForestStore.getState()
  s.setTrackDuration(0)
  player = new window.YT.Player(el, {
    videoId,
    playerVars: {
      autoplay:       1,
      controls:       0,
      disablekb:      1,
      fs:             0,
      iv_load_policy: 3,
      modestbranding: 1,
      rel:            0,
      origin:         window.location.origin,
    },
    events: {
      onReady: (e: any) => {
        const st = useForestStore.getState()
        ready = true
        e.target.setVolume(Math.round(st.volume * useNight.getState().musicDuck * 100))
        e.target.playVideo()
        st.setPlayerReady(true)
        st.setTrackError(null)
      },
      onStateChange: (e: any) => {
        const st = useForestStore.getState()
        // 1 = playing, 2 = paused, 0 = ended
        if (e.data === 1) {
          // Picking up where you left off last time
          const sk = songQueue.seekTo
          if (sk) {
            songQueue.seekTo = null
            try { if (e.target.getVideoData?.()?.video_id === sk.id) e.target.seekTo(sk.at, true) } catch { /* not ready */ }
          }
          clearTimeout(watchdog)
          songQueue.failStreak = 0
          st.setTrackError(null)
          st.setIsPlaying(true); startTick()
        }
        else if (e.data === 2) { st.setIsPlaying(false); stopTick() }
        else if (e.data === 0) { st.setIsPlaying(false); st.setTrackProgress(1); stopTick() }
      },
      onError: (e: any) => handleFailure(useForestStore.getState().youtubeId ?? videoId, Number(e?.data) || 0),
    },
  })
  armWatchdog(videoId)
}

/** Jump to a point in the current song (0–1). */
export function seekTo(fraction: number) {
  const d = player?.getDuration?.() ?? 0
  if (d > 0) player.seekTo?.(d * fraction, true)
}

/**
 * Mount exactly once (in App). Creates the hidden player and keeps it in sync
 * with the store: song, play/pause, volume.
 */
export function useYouTubePlayer() {
  const youtubeId = useForestStore((s) => s.youtubeId)
  const isPlaying = useForestStore((s) => s.isPlaying)
  const volume    = useForestStore((s) => s.volume)

  // Hidden container + script
  useEffect(() => {
    mounted++
    if (mounted > 1 && import.meta.env.DEV) {
      console.warn('useYouTubePlayer is mounted more than once — songs would play twice.')
    }
    if (!container) {
      container = document.createElement('div')
      container.id = 'yt-player-container'
      container.style.cssText = 'position:fixed;bottom:-9999px;left:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;'
      document.body.appendChild(container)
    }
    loadYTScript()
    return () => {
      mounted--
      if (mounted === 0) {
        destroyPlayer()
        container?.remove()
        container = null
      }
    }
  }, [])

  // New song → load it (into the existing player when there is one)
  useEffect(() => {
    if (!youtubeId) return
    if (window.YT?.Player) { createPlayer(youtubeId); return }
    window.onYouTubeIframeAPIReady = () => {
      const id = useForestStore.getState().youtubeId
      if (id) createPlayer(id)
    }
    // YouTube's player script didn't arrive: try loading it again, then explain
    const t1 = setTimeout(() => {
      if (window.YT?.Player) return
      document.getElementById('yt-iframe-api')?.remove()
      loadYTScript()
    }, 8000)
    const t2 = setTimeout(() => {
      if (window.YT?.Player) return
      useForestStore.getState().setTrackError(navigator.onLine
        ? 'Couldn\'t reach YouTube. Check your internet connection and try again.'
        : 'You\'re offline. Connect to the internet to play music.')
    }, 20000)
    return () => { clearTimeout(t1); clearTimeout(t2) }
  }, [youtubeId])

  // Play / pause from the UI
  useEffect(() => {
    if (!player) return
    if (isPlaying) { player.playVideo?.(); startTick() }
    else           { player.pauseVideo?.(); stopTick() }
  }, [isPlaying])

  // Volume (turned right down while the Challava is around, so you hear it)
  // (and dipped a little under the voice-over)
  const duck = useNight((s) => s.musicDuck)
  const talking = useCaptions((s) => s.talking)
  useEffect(() => {
    player?.setVolume?.(Math.round(volume * duck * (talking ? VOICE_DUCK.music : 1) * 100))
  }, [volume, duck, talking])
}
