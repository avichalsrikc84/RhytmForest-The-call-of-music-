import { useEffect, useState } from 'react'
import { useNight, START_TEXT } from '../world/night'
import styles from './NightOverlay.module.css'

const BANNER_MS = 8000

/**
 * The wake-up screen on the day bed, the sudden Challava warning, what's
 * happening outside, the chant meter (hold C), and the blackout when it gets you.
 */
export default function NightOverlay() {
  const awake = useNight((s) => s.awake)
  const waking = useNight((s) => s.waking)
  const wakeText = useNight((s) => s.wakeText)
  const wakeUp = useNight((s) => s.wakeUp)
  const phase = useNight((s) => s.phase)
  const status = useNight((s) => s.status)
  const banner = useNight((s) => s.banner)
  const chanting = useNight((s) => s.chanting)
  const chant = useNight((s) => s.chant)
  const fluting = useNight((s) => s.fluting)
  const canFlute = useNight((s) => s.canFlute)

  // Banners go away by themselves
  const [shownAt, setShownAt] = useState(0)
  useEffect(() => {
    if (!banner) return
    setShownAt(banner.at)
    const t = setTimeout(() => setShownAt(0), BANNER_MS)
    return () => clearTimeout(t)
  }, [banner])
  const showBanner = banner && shownAt === banner.at

  const hunted = phase === 'hunt' || phase === 'chase' || phase === 'pounce' || phase === 'drag'
  const active = phase !== 'none'

  return (
    <>
      {/* Lying on the day bed */}
      {!awake && (
        <div className={`${styles.bed} ${waking ? styles.bedGone : ''}`}>
          <div className={styles.bedCard}>
            <p className={styles.bedText}>{wakeText}</p>
            {wakeText === START_TEXT && <p className={styles.bedSub}>The fire crackles. Outside, the forest is waiting.</p>}
            <button className={styles.wake} onClick={wakeUp} disabled={waking}>Wake up</button>
            <span className={styles.bedKey}>or press E</span>
          </div>
        </div>
      )}

      {/* "Challava is nearby" — and later, "it's gone" */}
      {showBanner && (
        <div className={`${styles.banner} ${banner.tone === 'danger' ? styles.danger : styles.safe}`} key={banner.at}>
          <h2>{banner.title}</h2>
          {banner.body.split('\n').map((l, i) => <p key={i}>{l}</p>)}
        </div>
      )}

      {/* What's happening right now */}
      {active && awake && status && !showBanner && (
        <div className={`${styles.status} ${hunted ? styles.statusHot : ''}`}>{status}</div>
      )}
      {active && awake && status && !chanting && !fluting && phase !== 'caught' && phase !== 'banished' && phase !== 'leaving' && phase !== 'drag' && (
        <div className={styles.chantHint}>Hold <b>C</b> to chant{canFlute && <> · hold <b>F</b> at the roots to play the flute</>}</div>
      )}

      {/* Chanting: keep holding C (or F, playing the flute) */}
      {(chanting || fluting) && (
        <div className={styles.chant}>
          <svg viewBox="0 0 100 100" className={styles.ring}>
            <circle cx="50" cy="50" r="44" className={styles.ringBg} />
            <circle cx="50" cy="50" r="44" className={styles.ringFg}
              style={{ strokeDashoffset: `${(1 - chant) * 276.5}` }} />
          </svg>
          <span>{fluting ? 'Playing Baba\'s flute… keep holding F' : 'Chanting… keep holding C'}</span>
        </div>
      )}

      {/* It got you: it feeds */}
      {phase === 'caught' && (
        <div className={styles.caught}>
          <div className={styles.blood} />
          <div className={`${styles.claw} ${styles.claw1}`}><span /><span /><span /></div>
          <div className={`${styles.claw} ${styles.claw2}`}><span /><span /><span /></div>
          <div className={`${styles.claw} ${styles.claw3}`}><span /><span /><span /></div>
          <div className={styles.dark} />
          <p className={styles.fed}>The Chalawa fed.</p>
        </div>
      )}

      {/* A red edge to the world while it hunts you */}
      {hunted && <div className={styles.vignette} />}
      {/* Being dragged: your nails scraping the floorboards, the world going red at the edges */}
      {phase === 'drag' && <div className={styles.drag} />}
    </>
  )
}
