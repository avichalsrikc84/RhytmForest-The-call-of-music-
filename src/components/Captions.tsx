import { useCaptions } from '../world/voice'
import { useSettings } from '../world/settings'
import styles from './Captions.module.css'
/** Subtitles: the sentence being spoken, and the last important sound ("[Knocking at the door]"). */
export default function Captions() {
  const on = useSettings((s) => s.captions)
  const speech = useCaptions((s) => s.speech)
  const sound = useCaptions((s) => s.sound)
  if (!on || (!speech && !sound)) return null
  return (
    <div className={styles.wrap} aria-live="polite">
      {sound && <div key={sound.id} className={styles.sound}>{sound.text}</div>}
      {speech && <div key={speech.id} className={styles.speech}>{speech.text}</div>}
    </div>
  )
}
