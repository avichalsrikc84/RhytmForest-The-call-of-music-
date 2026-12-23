import { useCutscene } from '../world/cutscene'
import styles from './CutsceneOverlay.module.css'
/** The film look over a cutscene: black bars, the title, the narrator's line, and the fade to black. */
export default function CutsceneOverlay() {
  const playing = useCutscene((s) => s.playing)
  const title = useCutscene((s) => s.title)
  const sub = useCutscene((s) => s.sub)
  const line = useCutscene((s) => s.line)
  const black = useCutscene((s) => s.black)
  return (
    <>
      <div className={`${styles.black} ${black ? styles.on : ''}`} />
      <div className={`${styles.bar} ${styles.top} ${playing ? styles.in : ''}`} />
      <div className={`${styles.bar} ${styles.bottom} ${playing ? styles.in : ''}`} />
      {playing && (
        <>
          <div key={playing} className={styles.title}>
            {sub && <small>{sub}</small>}
            <h1>{title}</h1>
          </div>
          {line && <p key={line} className={styles.line}>{line}</p>}
          <div className={styles.skip}><kbd>Space</kbd> skip</div>
        </>
      )}
    </>
  )
}
