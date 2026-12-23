import { useEffect } from 'react'
import { useForestStore } from '../store/useForestStore'
import { SEATS } from '../world/layout'
import { useDoor } from '../world/door'
import { currentHour } from '../world/timeOfDay'
import styles from './SeatOverlay.module.css'

/**
 * "Press E to sit" near the campfire log, and the quiet seated view:
 * just the song title and a hint, with Space to pause/play.
 */
export default function SeatOverlay() {
  const seated       = useForestStore((s) => s.seated)
  const nearSeat     = useForestStore((s) => s.nearSeat)
  const birdPhase    = useForestStore((s) => s.birdPhase)
  const currentTrack = useForestStore((s) => s.currentTrack)
  const isPlaying    = useForestStore((s) => s.isPlaying)
  const lanternColor = useForestStore((s) => s.lanternColor)
  const seatId       = useForestStore((s) => s.seatId)
  const seat         = SEATS.find((x) => x.id === seatId) ?? SEATS[0]
  const door         = useDoor()

  // Space pauses/plays while seated (the player panel is hidden)
  useEffect(() => {
    if (!seated) return
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return
      // (Typing in your diary: a space is a space)
      const a = document.activeElement
      if (a instanceof HTMLTextAreaElement || a instanceof HTMLInputElement) return
      e.preventDefault()
      const s = useForestStore.getState()
      if (s.currentTrack) s.setIsPlaying(!s.isPlaying)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [seated])

  if (seated) {
    return (
      <div className={styles.seated} style={{ '--accent': lanternColor } as React.CSSProperties}>
        {currentTrack ? (
          <>
            <div className={styles.eq} data-playing={isPlaying}>
              <span /><span /><span /><span />
            </div>
            <div className={styles.song}>{currentTrack.name}</div>
            <div className={styles.artist}>{currentTrack.artist}</div>
          </>
        ) : (
          <div className={styles.artist}>{seat.idle}</div>
        )}
        <div className={styles.keys}>
          <span><kbd>Space</kbd> {isPlaying ? 'pause' : 'play'}</span>
          {seat.id === 'log' && <span><kbd>K</kbd> craft</span>}
          {seat.id === 'stool' && <span><kbd>Enter</kbd> write in your diary</span>}
          <span><kbd>E</kbd> stand up</span>
        </div>
      </div>
    )
  }

  if (door.near && birdPhase === 'idle') {
    return (
      <div className={styles.prompt}>
        {door.locked
          ? <><kbd>L</kbd> Unbolt the door</>
          : <><kbd>E</kbd> {door.open ? 'Close the door' : 'Open the door'}</>}
        {door.inside && !door.locked && <span style={{ marginLeft: '1.1em' }}><kbd>L</kbd> Bolt the door</span>}
      </div>
    )
  }

  if (door.bed && birdPhase === 'idle') {
    const h = currentHour()
    return (
      <div className={styles.prompt}>
        <kbd>E</kbd> {h >= 5 && h < 19.5 ? 'Sleep until evening' : 'Sleep until morning'}
      </div>
    )
  }

  if (nearSeat && birdPhase === 'idle') {
    return (
      <div className={styles.prompt}>
        <kbd>E</kbd> {seat.prompt}
      </div>
    )
  }

  return null
}
