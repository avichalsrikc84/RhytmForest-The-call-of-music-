import { useEffect, useState } from 'react'
import { useSurvival, KIT } from '../world/survival'
import { todaysPlan, isDone, planDay } from '../world/objectives'
import { useInteract } from '../world/interact'
import { useNarration } from '../world/narration'
import { useThreat } from '../world/threats'
import { useNight, night } from '../world/night'
import { useMode } from '../world/mode'
import { useRef } from 'react'
import { useEscape } from './three/Escape'
import { gameClock, clockText } from '../world/timeOfDay'
import styles from './SurvivalHUD.module.css'

/**
 * What you need to know to stay alive, without cluttering the forest:
 * your needs (small bars), today's tasks (Tab hides them), what E does here,
 * stories told a line at a time, danger warnings, and a red flash when hurt.
 */
function Bar({ label, v, color, icon }: { label: string; v: number; color: string; icon: string }) {
  const low = v < 25
  return (
    <div className={`${styles.need} ${low ? styles.low : ''}`} title={`${label}: ${Math.round(v)}%`}>
      <span className={styles.icon}>{icon}</span>
      <div className={styles.track}><div className={styles.fill} style={{ width: `${v}%`, background: color }} /></div>
    </div>
  )
}

const PANEL_KEY = 'rf.ui.tasks'
/** Today's tasks and your needs (top left, under the clock). */
export function ObjectivesPanel() {
  const free = useMode((m) => m.mode === 'free')
  if (free) return <div className={styles.panel}><div className={styles.freePill}>🌲 Free Play · no missions</div></div>
  return <StoryPanel />
}
function StoryPanel() {
  const s = useSurvival()
  // Shown or hidden (the button, or Tab), remembered between games
  const [open, setOpenRaw] = useState(() => { try { return localStorage.getItem(PANEL_KEY) !== 'hidden' } catch { return true } })
  const setOpen = (f: (o: boolean) => boolean) => setOpenRaw((o) => {
    const n = f(o)
    try { localStorage.setItem(PANEL_KEY, n ? 'shown' : 'hidden') } catch { /* fine */ }
    return n
  })
  const [, tick] = useState(0)
  // Progress lives in several stores; a gentle refresh keeps the list honest
  useEffect(() => { const i = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(i) }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Tab' || e.ctrlKey || e.altKey) return
      e.preventDefault()
      setOpen((o) => !o)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const { today, leftover } = todaysPlan()
  const d = planDay()
  if (!open) {
    // Hidden: one slim line with your needs, and a button to bring it back
    return (
      <div className={styles.panel}>
        <button className={styles.pill} onClick={() => setOpen(() => true)} title="Show tasks (Tab)">
          <span>📋 Tasks</span>
          <span className={s.health < 25 ? styles.warnTxt : ''}>❤ {Math.round(s.health)}</span>
          <span className={s.food < 25 ? styles.warnTxt : ''}>🍖 {Math.round(s.food)}</span>
          <span className={s.water < 25 ? styles.warnTxt : ''}>💧 {Math.round(s.water)}</span>
          <span className={s.warmth < 25 ? styles.warnTxt : ''}>🔥 {Math.round(s.warmth)}</span>
          <span className={styles.pillHint}>Show ▸</span>
        </button>
      </div>
    )
  }
  return (
    <div className={styles.panel}>
      <button className={styles.hideBtn} onClick={() => setOpen(() => false)} title="Hide (Tab)">Hide ✕</button>
      <div className={styles.needs}>
        <Bar label="Health" v={s.health} color="linear-gradient(90deg,#c83a3a,#f06a5a)" icon="❤" />
        <Bar label="Food" v={s.food} color="linear-gradient(90deg,#c98a2e,#f0b85a)" icon="🍖" />
        <Bar label="Water" v={s.water} color="linear-gradient(90deg,#2e7fc9,#5ab4f0)" icon="💧" />
        <Bar label="Warmth" v={s.warmth} color="linear-gradient(90deg,#c9542e,#f0a05a)" icon="🔥" />
        <div className={styles.flask} title="Sips in your flask (R to drink)">Flask {s.flask}/3 · Q eat · R drink</div>
      </div>
      {open && (
        <div className={styles.tasks}>
          <div className={styles.day}>Day {Math.min(gameClock.day, 99)} of 6 · {today.title}{gameClock.day > 6 ? ' (still here…)' : ''}</div>
          {today.tasks.map((t) => {
            const done = isDone(t)
            const p = Math.min(t.goal, Math.floor(t.progress()))
            return (
              <div key={t.id} className={`${styles.task} ${done ? styles.done : ''}`}>
                <span className={styles.box}>{done ? '✓' : '○'}</span>
                <span>{t.text}{t.goal > 1 && !done ? ` (${p}/${t.goal})` : ''}
                  {!done && t.hint ? <em className={styles.hint}>{t.hint}</em> : null}</span>
              </div>
            )
          })}
          {leftover.length > 0 && <div className={styles.carry}>Still to do from earlier:</div>}
          {leftover.slice(0, 4).map(({ t, from }) => (
            <div key={t.id} className={styles.task}><span className={styles.box}>○</span><span>{t.text} <em className={styles.from}>day {from}</em></span></div>
          ))}
          <div className={styles.kit}>
            {KIT.map((k) => <span key={k.id} className={s.kit.includes(k.id) ? styles.have : styles.missing} title={k.where}>{s.kit.includes(k.id) ? '✓' : '·'} {k.name}</span>)}
          </div>
          <div className={styles.foot}>Tab or Hide ✕ hides this · {clockText(gameClock.hour)}{d === 6 ? ' · the lights come after 6 PM' : ''}</div>
        </div>
      )}
    </div>
  )
}

/** "E · Fill your flask" when there's something to do right here. */
export function InteractPrompt() {
  const label = useInteract((s) => s.label)
  const awake = useNight((s) => s.awake)
  const escaping = useEscape((s) => s.stage === 'walk' || s.stage === 'road')
  if (!label || !awake || escaping) return null
  return <div className={styles.prompt}><kbd>E</kbd> {label}</div>
}

/** A story told a line at a time (E, Space or a click for the next line). */
export function Narration() {
  const now = useNarration((s) => s.now)
  const line = useNarration((s) => s.line)
  const next = useNarration((s) => s.next)
  const close = useNarration((s) => s.close)
  useEffect(() => {
    if (!now) return
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'KeyE' || e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); next() }
      else if (e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close() }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [now, next, close])
  if (!now) return null
  const last = line >= now.lines.length - 1
  return (
    <div className={`${styles.narr} ${now.tone === 'day' ? styles.narrDay : ''}`} onClick={next}>
      <div className={styles.narrTitle}>{now.title}</div>
      {now.lines.slice(0, line + 1).map((l, i) => <p key={i} className={i === line ? styles.fresh : ''}>{l}</p>)}
      {last && now.kicker && <div className={styles.kicker}>{now.kicker}</div>}
      <div className={styles.narrHint}>{last ? 'E to close' : 'E for more'}</div>
    </div>
  )
}

/** Danger nearby: what it is, how close, what to do. */
export function ThreatWarning() {
  const w = useThreat((s) => s.warning)
  const [shown, setShown] = useState(w)
  // Lingers a moment after the danger has passed, then fades
  useEffect(() => {
    if (w) { setShown(w); return }
    const t = setTimeout(() => setShown(null), 1800)
    return () => clearTimeout(t)
  }, [w])
  if (!shown) return null
  return (
    <div className={`${styles.threat} ${styles['lv' + shown.level]} ${w ? '' : styles.fading}`}>
      <div className={styles.threatTitle}>{shown.title}</div>
      <div className={styles.threatBody}>{shown.body}</div>
    </div>
  )
}

/** A red flash at the edges when something hurts you; a slow pulse when you're badly hurt. */
export function HurtFlash() {
  const hurtAt = useSurvival((s) => s.hurtAt)
  const health = useSurvival((s) => s.health)
  const [flash, setFlash] = useState(false)
  useEffect(() => {
    if (!hurtAt) return
    setFlash(true)
    const t = setTimeout(() => setFlash(false), 450)
    return () => clearTimeout(t)
  }, [hurtAt])
  return (
    <>
      <div className={`${styles.hurt} ${flash ? styles.hurtOn : ''}`} />
      {health < 30 && <div className={styles.lowHealth} style={{ opacity: (30 - health) / 30 }} />}
    </>
  )
}

/** Black bars and fades for the escape. */
export function EscapeOverlay() {
  const bars = useEscape((s) => s.bars)
  const fade = useEscape((s) => s.fade)
  const caption = useEscape((s) => s.caption)
  if (!bars && !fade && !caption) return null
  return (
    <div className={styles.cine}>
      <div className={styles.barTop} style={{ height: `${bars * 11}vh` }} />
      <div className={styles.barBottom} style={{ height: `${bars * 11}vh` }} />
      {caption && <div className={styles.caption}>{caption}</div>}
      <div className={styles.fade} style={{ opacity: fade }} />
    </div>
  )
}

/** The edges of your sight darken as the Chalawa gets close (no words needed). */
export function ChalawaNear() {
  const el = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let raf = 0
    const loop = () => {
      raf = requestAnimationFrame(loop)
      const d = el.current
      if (!d) return
      const n = night.near
      const beat = 0.85 + 0.15 * Math.sin(performance.now() * 0.009 * (1 + n))
      d.style.opacity = String(Math.min(1, n * beat))
    }
    loop()
    return () => cancelAnimationFrame(raf)
  }, [])
  return <div ref={el} className={styles.near} />
}