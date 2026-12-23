import { useEffect, useRef } from 'react'
import { useMyDiary, gatheredText } from '../world/myDiary'
import { gameClock } from '../world/timeOfDay'
import styles from './MyDiary.module.css'
/**
 * Your diary, opened at the cabin table: a page for each day, with what happened
 * that day, and room to write about it. Esc (or Close) puts it down.
 */
export default function MyDiary() {
  const open = useMyDiary((s) => s.open)
  const days = useMyDiary((s) => s.days)
  const view = useMyDiary((s) => s.view)
  const { setOpen, setView, write } = useMyDiary.getState()
  const area = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (!open) return
    document.exitPointerLock?.()
    // Into the page, ready to write (and back again if something else takes the focus as it opens)
    const focus = () => { if (area.current && document.activeElement !== area.current) area.current.focus() }
    const t = window.setTimeout(focus, 60), t2 = window.setTimeout(focus, 450)
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); (document.activeElement as HTMLElement | null)?.blur?.(); setOpen(false) }
    }
    window.addEventListener('keydown', onKey, true)
    return () => { window.clearTimeout(t); window.clearTimeout(t2); window.removeEventListener('keydown', onKey, true) }
  }, [open, setOpen])

  if (!open) return null
  const today = Math.max(1, gameClock.day)
  const list = Array.from({ length: today }, (_, i) => today - i)
  const d = days[view] ?? { text: '', events: [], gathered: {} }
  const got = gatheredText(d.gathered)
  const happened = [...d.events, ...(got ? [`Gathered ${got}`] : [])]
  const close = () => { (document.activeElement as HTMLElement | null)?.blur?.(); setOpen(false) }

  return (
    <div className={styles.backdrop} onClick={close}>
      <div className={styles.book} onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Your diary">
        <ul className={styles.days}>
          {list.map((n) => (
            <li key={n} className={n === view ? styles.on : ''} onClick={() => setView(n)}>
              <b>Day {n}</b>
              <span>{n === today ? 'today' : days[n]?.text ? `${days[n].text.trim().split(/\s+/).length} words` : 'not written'}</span>
            </li>
          ))}
        </ul>
        <div className={styles.page}>
          <div className={styles.head}>
            <h2>Day {view}{view === today ? ', today' : ''}</h2>
            <button className={styles.close} onClick={close} aria-label="Close">×</button>
          </div>
          <div className={styles.what}>
            <h3>What happened</h3>
            {happened.length
              ? <ul>{happened.map((t, i) => <li key={i}>{t}</li>)}</ul>
              : <p>{view === today ? 'Nothing much yet. The day is still young.' : 'A quiet day.'}</p>}
          </div>
          <textarea ref={area} className={styles.write} value={d.text} spellCheck autoFocus
            placeholder={view === today ? 'Write about your day: what you saw, what you heard, how it felt…' : 'You didn\'t write anything this day.'}
            onChange={(e) => write(view, e.target.value)} />
          <div className={styles.foot}>Saved as you write · Esc to put the diary down</div>
        </div>
      </div>
    </div>
  )
}
