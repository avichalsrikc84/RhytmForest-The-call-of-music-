import { useEffect, useState } from 'react'
import { useForestStore } from '../store/useForestStore'
import { ANIMAL_URLS } from '../world/animals'
import styles from './ControlsHint.module.css'
import { useMap } from '../world/mapMarks'

/**
 * "Click to explore" prompt while the mouse is free, and a small crosshair
 * while exploring. Clicks pass straight through to the 3D canvas.
 */
export default function ControlsHint() {
  const [locked, setLocked] = useState(false)
  const birdPhase = useForestStore((s) => s.birdPhase)
  const mapOpen = useMap((s) => s.bigOpen)

  useEffect(() => {
    const onChange = () => setLocked(document.pointerLockElement instanceof HTMLCanvasElement)
    document.addEventListener('pointerlockchange', onChange)
    return () => document.removeEventListener('pointerlockchange', onChange)
  }, [])

  if (locked) return <div className={styles.crosshair} />
  if (birdPhase !== 'idle' || mapOpen) return null

  return (
    <div className={styles.hint}>
      <div className={styles.title}>Click to explore</div>
      <div className={styles.keys}>
        <span><kbd>W A S D</kbd> walk</span>
        <span><kbd>Shift</kbd> run</span>
        <span><kbd>B</kbd> call the bird</span>
        <span><kbd>P</kbd> plant the playing song</span>
        <span><kbd>M</kbd> minimise player · <kbd>N</kbd> minimap</span>
        {Object.keys(ANIMAL_URLS).length > 0 && <span><kbd>F</kbd> feed · <kbd>G</kbd> pet animals</span>}
        <span><kbd>E</kbd> use things nearby · <kbd>Q</kbd> eat · <kbd>R</kbd> drink</span>
        <span><kbd>V</kbd> flute, then <kbd>1</kbd>–<kbd>8</kbd> to play · <kbd>U</kbd> photo mode · <kbd>T</kbd> see yourself</span>
        <span><kbd>J</kbd> journal · <kbd>K</kbd> craft by a fire · <kbd>O</kbd> settings</span>
        <span><kbd>Tab</kbd> tasks · <kbd>F11</kbd> full screen</span>
        <span><kbd>Esc</kbd> free the mouse</span>
      </div>
      <div className={styles.sub}>Open the Forest Map to change the kind of music</div>
    </div>
  )
}
