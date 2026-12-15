import { useEffect, useState } from 'react'
import { useForestStore } from '../store/useForestStore'
import { useSongTrees } from '../world/songTrees'
import seat from './SeatOverlay.module.css'
import styles from './SongTreeOverlay.module.css'

const TOAST_MS = 2800

/** "E play · X remove" next to a song tree, and short messages like "Planted …". */
export default function SongTreeOverlay() {
  const nearId    = useSongTrees((s) => s.nearId)
  const trees     = useSongTrees((s) => s.trees)
  const toast     = useSongTrees((s) => s.toast)
  const seated    = useForestStore((s) => s.seated)
  const nearSeat  = useForestStore((s) => s.nearSeat)
  const birdPhase = useForestStore((s) => s.birdPhase)
  const [showToast, setShowToast] = useState(false)

  useEffect(() => {
    if (!toast) return
    setShowToast(true)
    const t = setTimeout(() => setShowToast(false), TOAST_MS)
    return () => clearTimeout(t)
  }, [toast])

  const tree = nearId ? trees.find((t) => t.id === nearId) : null
  const showPrompt = tree && !seated && !nearSeat && birdPhase === 'idle'

  return (
    <>
      {showPrompt && (
        <div className={seat.prompt} style={{ borderColor: `hsla(${tree.hue}, 80%, 60%, 0.45)` }}>
          <kbd>E</kbd> Play <span className={styles.name}>{tree.name}</span>
          <span className={styles.sep}>·</span>
          <kbd>X</kbd> Remove
        </div>
      )}
      {showToast && toast && (
        <div key={toast.at} className={styles.toast}>{toast.text}</div>
      )}
    </>
  )
}
