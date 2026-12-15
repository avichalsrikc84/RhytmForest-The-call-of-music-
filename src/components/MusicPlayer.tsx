import React, { useCallback, useEffect, useState } from 'react'
import { useForestStore } from '../store/useForestStore'
import { playTrack } from '../hooks/useMusicEngine'
import { seekTo } from '../hooks/useYouTubePlayer'
import styles from './MusicPlayer.module.css'

const MIN_KEY = 'rf.playerMinimized'

function formatSec(sec: number) {
  if (!sec || !isFinite(sec)) return '0:00'
  const s = Math.floor(sec)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

function PlayIcon({ playing, size = 20 }: { playing: boolean; size?: number }) {
  return playing
    ? <svg width={size} height={size} viewBox="0 0 24 24" fill="#0a1a0f"><path d="M6 19h4V5H6zm8-14v14h4V5z"/></svg>
    : <svg width={size} height={size} viewBox="0 0 24 24" fill="#0a1a0f"><path d="M8 5v14l11-7z"/></svg>
}

const PrevIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M6 6h2v12H6zm3.5 6 8.5 6V6z"/></svg>
)
const NextIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M6 18l8.5-6L6 6v12zm2.5-6 6-4.3v8.5L8.5 12zM16 6h2v12h-2z"/></svg>
)

export default function MusicPlayer() {
  const tracks         = useForestStore((s) => s.tracks)
  const currentTrack   = useForestStore((s) => s.currentTrack)
  const isPlaying      = useForestStore((s) => s.isPlaying)
  const isLoading      = useForestStore((s) => s.isLoadingTracks)
  const trackProgress  = useForestStore((s) => s.trackProgress)
  const trackDuration  = useForestStore((s) => s.trackDuration)
  const volume         = useForestStore((s) => s.volume)
  const trackError     = useForestStore((s) => s.trackError)
  const lanternColor   = useForestStore((s) => s.lanternColor)
  const energy         = useForestStore((s) => s.energy)

  const setIsPlaying   = useForestStore((s) => s.setIsPlaying)
  const setVolume      = useForestStore((s) => s.setVolume)

  const [minimized, setMinimized] = useState(() => {
    try { return localStorage.getItem(MIN_KEY) === '1' } catch { return false }
  })
  useEffect(() => {
    try { localStorage.setItem(MIN_KEY, minimized ? '1' : '0') } catch { /* storage unavailable */ }
  }, [minimized])

  // M toggles the player — works while exploring with the mouse captured
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'KeyM' || e.repeat) return
      const a = document.activeElement
      if (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement) return
      setMinimized((m) => !m)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const handleSeek = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    seekTo(Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)))
  }, [])

  const step = (dir: 1 | -1) => {
    if (!currentTrack || !tracks.length) return
    const idx = tracks.findIndex((t) => t.id === currentTrack.id)
    const next = tracks[(idx + dir + tracks.length) % tracks.length]
    if (next) playTrack(next)
  }

  if (!currentTrack && !isLoading && !trackError) return null

  const accent = { '--accent': lanternColor } as React.CSSProperties

  // ── Minimised: a small pill with art, title and play/pause ─────────────────
  if (minimized) {
    return (
      <div className={styles.mini} style={accent}>
        <div className={styles.miniArt} style={{ boxShadow: `0 0 14px ${lanternColor}55` }}>
          {currentTrack?.albumArt
            ? <img src={currentTrack.albumArt} alt="" />
            : <span>♪</span>}
          {isPlaying && <div className={styles.miniRing} style={{ borderColor: lanternColor }} />}
        </div>
        <div className={styles.miniInfo}>
          <div className={styles.miniTitle}>
            {isLoading ? 'Listening to the forest…' : currentTrack?.name ?? (trackError ? 'No song playing' : '')}
          </div>
          <div className={styles.miniBar}>
            <div style={{ width: `${trackProgress * 100}%`, background: lanternColor }} />
          </div>
        </div>
        {currentTrack && (
          <>
            <button className={styles.miniPlay} style={{ background: lanternColor }}
              onClick={() => setIsPlaying(!isPlaying)} title={isPlaying ? 'Pause' : 'Play'}>
              <PlayIcon playing={isPlaying} size={16} />
            </button>
            <button className={styles.controlBtn} onClick={() => step(1)} title="Next song">
              <NextIcon />
            </button>
          </>
        )}
        <button className={styles.sizeBtn} onClick={() => setMinimized(false)} title="Expand player (M)">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M6 15l6-6 6 6"/></svg>
        </button>
      </div>
    )
  }

  // ── Full player ────────────────────────────────────────────────────────────
  return (
    <div className={styles.player} style={accent}>
      <div className={styles.campfireGlow} style={{
        background: `radial-gradient(ellipse at 50% 100%, ${lanternColor}18 0%, transparent 70%)`,
      }} />

      <button className={`${styles.sizeBtn} ${styles.sizeBtnCorner}`} onClick={() => setMinimized(true)} title="Minimise player (M)">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6"/></svg>
      </button>

      {isLoading && (
        <div className={styles.loadingState}>
          <div className={styles.loadingDots}><span /><span /><span /></div>
          <span>Listening to the forest…</span>
        </div>
      )}

      {trackError && !isLoading && (
        <div className={styles.errorState}>
          <span className={styles.errorIcon}>⚠️</span>
          <span>{trackError}</span>
        </div>
      )}

      {currentTrack && !isLoading && (
        <>
          <div className={styles.nowPlaying}>
            <div className={styles.artWrapper} style={{ boxShadow: `0 0 24px ${lanternColor}55` }}>
              {currentTrack.albumArt
                ? <img src={currentTrack.albumArt} alt={currentTrack.album} className={styles.albumArt} />
                : <div className={styles.artPlaceholder}>♪</div>}
              {isPlaying && <div className={styles.artRing} style={{ borderColor: lanternColor }} />}
              <div
                className={styles.energyRing}
                style={{ borderColor: lanternColor, transform: `scale(${1 + energy * 0.25})`, opacity: energy * 0.6 }}
              />
            </div>
            <div className={styles.trackInfo}>
              <div className={styles.trackName}>{currentTrack.name}</div>
              <div className={styles.artistName}>{currentTrack.artist}</div>
              <div className={styles.albumName}>{currentTrack.album}</div>
            </div>
          </div>

          <div className={styles.progressSection}>
            <span className={styles.timeLabel}>{formatSec(trackProgress * trackDuration)}</span>
            <div className={styles.progressTrack} onClick={handleSeek}>
              <div className={styles.progressFill} style={{ width: `${trackProgress * 100}%`, background: lanternColor }} />
              <div className={styles.progressDot}
                style={{ left: `${trackProgress * 100}%`, background: lanternColor, boxShadow: `0 0 8px ${lanternColor}` }} />
            </div>
            <span className={styles.timeLabel}>{formatSec(trackDuration)}</span>
          </div>

          <div className={styles.controls}>
            <button className={styles.controlBtn} onClick={() => step(-1)} title="Previous song"><PrevIcon /></button>
            <button className={styles.playBtn} style={{ background: lanternColor }} onClick={() => setIsPlaying(!isPlaying)}>
              <PlayIcon playing={isPlaying} />
            </button>
            <button className={styles.controlBtn} onClick={() => step(1)} title="Next song"><NextIcon /></button>
          </div>

          <div className={styles.volumeRow}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" opacity="0.5">
              <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02z"/>
            </svg>
            <input
              type="range" min="0" max="1" step="0.01"
              value={volume}
              className={styles.volumeSlider}
              style={accent}
              onChange={(e) => setVolume(parseFloat(e.target.value))}
            />
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" opacity="0.5">
              <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/>
            </svg>
          </div>
        </>
      )}

      {tracks.length > 1 && !isLoading && (
        <div className={styles.queue}>
          <div className={styles.queueTitle}>Up in the forest</div>
          <div className={styles.queueList}>
            {tracks.map((t) => (
              <button
                key={t.id}
                className={`${styles.queueItem} ${t.id === currentTrack?.id ? styles.queueActive : ''}`}
                style={t.id === currentTrack?.id ? { borderColor: lanternColor, color: lanternColor } : {}}
                onClick={() => playTrack(t)}
              >
                {t.id === currentTrack?.id && isPlaying && (
                  <span className={styles.queueEqualizer}><span /><span /><span /></span>
                )}
                <span className={styles.queueName}>{t.name}</span>
                <span className={styles.queueArtist}>{t.artist}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
