import { useEffect, useState } from 'react'
import { friendOf, chaptersFor, useGifts } from '../world/friends'
import { useSongTrees, treeGrowth, growthName, playSongTree } from '../world/songTrees'
import { useStreak, RARES, DAY_GOAL_MIN } from '../world/streaks'
import { seasonNow, SEASON_NAMES } from '../world/seasons'
import { moonNow, updateMoon } from '../world/moon'
import { useStory, PAGES, ENDINGS, RITUAL_PAGE, nextPage, canRelease } from '../world/story'
import styles from './Journal.module.css'

/**
 * Your forest journal (J): the animals you've befriended and their stories,
 * the gifts they've brought, your song grove, and your streak.
 */
type Tab = 'story' | 'friends' | 'gifts' | 'grove'

/** Everyone you've met: their trust is saved the first time you feed or pet them. */
function metAnimals(): { id: string; species: string; trust: number }[] {
  try {
    const t = JSON.parse(localStorage.getItem('rf.animalTrust.v1') || '{}') as Record<string, number>
    return Object.entries(t)
      .filter(([, v]) => v > 0)
      .map(([id, trust]) => ({ id, species: id.split('-')[0], trust }))
      .sort((a, b) => b.trust - a.trust)
  } catch { return [] }
}

export default function Journal() {
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<Tab>('story')
  const story = useStory()
  const [pick, setPick] = useState<string | null>(null)
  const gifts = useGifts((s) => s.items)
  const trees = useSongTrees((s) => s.trees)
  const streak = useStreak()


  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const a = document.activeElement
      if (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement) return
      if (e.code === 'KeyJ' && !e.repeat && !e.ctrlKey) {
        setOpen((o) => { if (!o) document.exitPointerLock?.(); return !o })
      } else if (e.code === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (!open) return null
  updateMoon()
  const met = metAnimals()
  const sel = met.find((m) => m.id === pick) ?? met[0]
  const counts = new Map<string, number>()
  for (const g of gifts) counts.set(g.gift, (counts.get(g.gift) ?? 0) + 1)
  const grove = [...trees].sort((a, b) => treeGrowth(b) - treeGrowth(a))

  return (
    <div className={styles.backdrop} onClick={() => setOpen(false)}>
      <div className={styles.book} onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Forest journal">
        <div className={styles.head}>
          <h2>Forest Journal</h2>
          <span className={styles.meta}>
            {SEASON_NAMES[seasonNow.season]} · {moonNow.name} · {streak.streak}-day streak (best {streak.best}) · {story.survived} night{story.survived === 1 ? '' : 's'} survived · {story.endings.length}/3 endings
          </span>
          <button className={styles.close} onClick={() => setOpen(false)} aria-label="Close">×</button>
        </div>
        <div className={styles.tabs}>
          {(['story', 'friends', 'gifts', 'grove'] as Tab[]).map((t) => (
            <button key={t} className={tab === t ? styles.tabOn : ''} onClick={() => setTab(t)}>
              {t === 'story' ? `Meera's diary (${story.found.length}/${PAGES.length})` : t === 'friends' ? 'Friends' : t === 'gifts' ? 'Gifts' : 'Song grove'}
            </button>
          ))}
        </div>

        {tab === 'story' && (() => {
          const next = nextPage()
          return (
            <div className={styles.split}>
              <ul className={styles.list}>
                {PAGES.map((p) => {
                  const have = story.found.includes(p.id)
                  return (
                    <li key={p.id} className={have ? '' : styles.locked} onClick={() => { if (have) { story.read(p.id); setOpen(false) } }}>
                      <b>{have ? p.title : '· · ·'}</b>
                      <span>page {p.id}</span>
                    </li>
                  )
                })}
              </ul>
              <div className={styles.page}>
                {story.ended ? (
                  <>
                    <h3>The story is over: {ENDINGS[story.ending ?? 'binding'].title}</h3>
                    <p>{story.ending === 'release'
                      ? 'You played Baba\'s flute at the roots, and the Chalawa remembered who it was. The nights are quiet now.'
                      : story.ending === 'taken'
                        ? 'You opened the door to Meera\'s voice. It wasn\'t Meera.'
                        : 'The tree answered you, and the Chalawa is bound. The nights are quiet now.'}</p>
                    <p>
                      <button className={styles.again} onClick={() => { story.tell(story.ending ?? 'binding'); setOpen(false) }}>Read the ending again</button>
                    </p>
                    <p><small>Click a page to read it again.</small></p>
                    <button className={styles.again} onClick={() => { if (confirm('Begin Meera\'s story again? Your pages and nights survived are cleared (animals, songs and your cabin stay).')) story.restart() }}>Begin the story again</button>
                  </>
                ) : story.found.length === 0 ? (
                  <>
                    <h3>Someone lived here before you</h3>
                    <p>There are papers hidden in this forest. {next ? next.hint : ''}</p>
                  </>
                ) : (
                  <>
                    <h3>Where to look next</h3>
                    <p>{next ? next.hint : story.found.includes(RITUAL_PAGE)
                      ? 'You have Dadi\'s words. When the moon turns red again, it will be the last night: go to the roots of the Mystic Tree.' +
                        (canRelease() ? ' Chant there (hold C), or play Baba\'s flute (hold F).' : '')
                      : 'Meera\'s next page will be left for you after you survive another night with the Chalawa (after midnight).'}</p>
                    <p><small>Click a page you've found to read it again. Nights survived: {story.survived}.</small></p>
                  </>
                )}
              </div>
            </div>
          )
        })()}

        {tab === 'friends' && (
          met.length === 0
            ? <p className={styles.empty}>Feed or pet an animal (F / G) to start a friendship. Their stories will be written here.</p>
            : (
              <div className={styles.split}>
                <ul className={styles.list}>
                  {met.map((m) => {
                    const f = friendOf(m.id, m.species)
                    return (
                      <li key={m.id} className={sel?.id === m.id ? styles.sel : ''} onClick={() => setPick(m.id)}>
                        <b>{f.name}</b>
                        <span>{m.species} · {'♥'.repeat(Math.min(5, Math.floor(m.trust)))}{'♡'.repeat(5 - Math.min(5, Math.floor(m.trust)))}</span>
                      </li>
                    )
                  })}
                </ul>
                {sel && (() => {
                  const f = friendOf(sel.id, sel.species)
                  const n = chaptersFor(sel.trust)
                  return (
                    <div className={styles.page}>
                      <h3>{f.name}</h3>
                      {f.story.map((line, i) => (
                        <p key={i} className={i < n ? '' : styles.locked}>
                          <span className={styles.ch}>{['I', 'II', 'III', 'IV', 'V'][i]}</span>
                          {i < n ? line : `Earn more trust to read this chapter (${i + 1} ♥).`}
                        </p>
                      ))}
                      {sel.trust >= 3 && <small>Brings you gifts.{sel.trust >= 4 ? ' Warns you when the Challava comes.' : ''}</small>}
                    </div>
                  )
                })()}
              </div>
            )
        )}

        {tab === 'gifts' && (
          gifts.length === 0
            ? <p className={styles.empty}>Animals who trust you a lot (3 ♥) leave you gifts. Nothing yet.</p>
            : (
              <>
                <div className={styles.chips}>
                  {[...counts.entries()].map(([g, c]) => <span key={g}>{g} <b>×{c}</b></span>)}
                </div>
                <ul className={styles.log}>
                  {[...gifts].reverse().slice(0, 30).map((g, i) => (
                    <li key={i}><b>{g.gift}</b> from {g.from} <em>{new Date(g.at).toLocaleDateString()}</em></li>
                  ))}
                </ul>
              </>
            )
        )}

        {tab === 'grove' && (
          grove.length === 0
            ? <p className={styles.empty}>Press P while a song plays to plant it as a tree. Trees grow over the weeks, and every time you play their song.</p>
            : (
              <ul className={styles.log}>
                {grove.map((t) => {
                  const g = treeGrowth(t)
                  return (
                    <li key={t.id} className={styles.tree}>
                      <span className={styles.dot} style={{ background: `hsl(${t.hue}, 75%, 55%)` }} />
                      <b>{t.name}</b> <em>{t.artist}</em>
                      <span className={styles.grow}>{growthName(g)} · played {t.plays ?? 0}× · planted {new Date(t.plantedAt).toLocaleDateString()}</span>
                      <button onClick={() => { playSongTree(t); setOpen(false) }}>Play</button>
                    </li>
                  )
                })}
              </ul>
            )
        )}

        <div className={styles.foot}>
          {RARES.map((r) => (
            <span key={r.id} className={streak.unlocked.includes(r.id) ? styles.rareOn : ''}>
              {streak.unlocked.includes(r.id) ? `✦ ${r.label}` : `${r.days} days: ${r.label}`}
            </span>
          ))}
          <span>A day counts after {DAY_GOAL_MIN} min of music · J to close</span>
        </div>
      </div>
    </div>
  )
}
