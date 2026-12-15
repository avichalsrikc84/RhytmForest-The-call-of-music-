import { useForestStore } from '../store/useForestStore'
import { useSongTrees } from '../world/songTrees'
import { useAnimals, TRUST_COMPANION } from '../world/animals'
import seat from './SeatOverlay.module.css'
import styles from './SongTreeOverlay.module.css'

const FOOD_NAME = { apple: 'an apple', carrot: 'a carrot', acorn: 'an acorn' } as const

/** "F feed · G pet" next to an animal, with its trust shown as hearts. */
export default function AnimalOverlay() {
  const near      = useAnimals((s) => s.near)
  const seated    = useForestStore((s) => s.seated)
  const nearSeat  = useForestStore((s) => s.nearSeat)
  const birdPhase = useForestStore((s) => s.birdPhase)
  const nearTree  = useSongTrees((s) => s.nearId)

  if (!near || !near.food || seated || birdPhase !== 'idle') return null
  if (!near.status && (nearSeat || nearTree)) return null

  const filled = Math.min(TRUST_COMPANION, Math.floor(near.trust))
  const hearts = '♥'.repeat(filled) + '♡'.repeat(TRUST_COMPANION - filled)

  if (near.status) {
    return <div className={seat.prompt}>{near.status}</div>
  }
  return (
    <div className={seat.prompt}>
      <span style={{ color: '#ff7a92', letterSpacing: '0.15em' }} title="Trust">{hearts}</span>
      <span className={styles.sep}>·</span>
      <kbd>F</kbd> Feed {FOOD_NAME[near.food]}
      <span className={styles.sep}>·</span>
      <kbd>G</kbd> Pet {near.name}
    </div>
  )
}
