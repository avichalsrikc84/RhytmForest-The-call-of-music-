import { useEffect } from 'react'
import { useStory, PAGES, ENDINGS, LAST_PAGE, RITUAL_PAGE, nextPage } from '../world/story'
import styles from './StoryPage.module.css'

/**
 * A page of Meera's diary, opened when you pick it up (or from the journal),
 * and the ending you reached, told when the story is over.
 */
export default function StoryPage() {
  const reading = useStory((s) => s.reading)
  const telling = useStory((s) => s.telling)
  const found = useStory((s) => s.found)
  const ending = useStory((s) => s.ending)
  const endings = useStory((s) => s.endings)
  const read = useStory((s) => s.read)
  const tell = useStory((s) => s.tell)

  // Closing Meera's last page (straight after the Binding) tells the ending
  const close = () => {
    const wasLast = reading === LAST_PAGE
    read(null)
    if (telling) tell(null)
    else if (wasLast && ending === 'binding' && !useStory.getState().telling && justEnded.current) { justEnded.current = false; tell('binding') }
  }
  const open = reading != null || telling != null

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape' || e.code === 'KeyE' || e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); close() }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  if (telling) {
    const e = ENDINGS[telling]
    return (
      <div className={`${styles.backdrop} ${styles.ending}`} onClick={close}>
        <h1 className={styles.theEnd}>{e.title}</h1>
        <article className={styles.page} onClick={(ev) => ev.stopPropagation()}>
          <header>
            <span className={styles.num}>Ending · {endings.length} of 4 found</span>
            <h2>{e.title}</h2>
          </header>
          {e.text.map((t, i) => <p key={i}>{t}</p>)}
          <footer>
            <span>{endings.length < 4
              ? 'There are other endings. Begin Meera\'s story again from your journal (J) to find them.'
              : 'You found every ending. Thank you for playing.'}</span>
            <button onClick={close}>Close (E)</button>
          </footer>
        </article>
      </div>
    )
  }

  if (reading == null) return null
  const page = PAGES.find((p) => p.id === reading)
  if (!page) return null
  const last = page.id === LAST_PAGE
  const next = nextPage()
  const total = PAGES.length

  return (
    <div className={`${styles.backdrop} ${last ? styles.ending : ''}`} onClick={close}>
      {last && <h1 className={styles.theEnd}>The tree answered</h1>}
      <article className={styles.page} onClick={(e) => e.stopPropagation()}>
        <header>
          <span className={styles.num}>Page {page.id} of {total}</span>
          <h2>{page.title}</h2>
        </header>
        {page.text.map((t, i) => <p key={i} className={i === page.text.length - 1 && last ? styles.sign : ''}>{t}</p>)}
        <footer>
          {last
            ? <span>The Chalawa is bound. The forest is yours now.</span>
            : next
              ? <span>Next: {next.hint}</span>
              : found.includes(RITUAL_PAGE)
                ? <span>When the moon turns red again, it will be the last night.</span>
                : <span>Survive another night with the Chalawa, and Meera's next page will be waiting.</span>}
          <button onClick={close}>Close (E)</button>
        </footer>
      </article>
    </div>
  )
}

/** Set when the Binding has just happened, so its ending is told once after page 16. */
const justEnded = { current: false }
useStory.subscribe((s, prev) => { if (s.ending === 'binding' && !prev.ended && s.ended) justEnded.current = true })
