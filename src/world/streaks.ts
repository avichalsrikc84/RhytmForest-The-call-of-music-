import { create } from 'zustand'
import { useForestStore } from '../store/useForestStore'
import { useSongTrees } from './songTrees'

/**
 * Listening streaks: a day counts once you've listened to music in the forest
 * for 10 minutes. Days in a row unlock rare animals that start to visit.
 */
export const DAY_GOAL_MIN = 10

export interface Rare {
  id: 'spirit_deer' | 'silver_fox' | 'golden_elk'
  /** The model it uses. */
  file: string
  label: string
  /** Days in a row needed. */
  days: number
  tint: string
  glow: string
}
export const RARES: Rare[] = [
  { id: 'spirit_deer', file: 'deer', label: 'spirit deer', days: 3, tint: '#f4f1ea', glow: '#9fd8ff' },
  { id: 'silver_fox', file: 'fox', label: 'silver fox', days: 5, tint: '#d8dde2', glow: '#c8e4ff' },
  { id: 'golden_elk', file: 'elk', label: 'golden elk', days: 7, tint: '#ffd77a', glow: '#ffb640' },
]

const KEY = 'rf.streak.v1'
interface Saved { days: Record<string, number>; best: number }

const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

function load(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null') as Saved | null
    return s && s.days ? s : { days: {}, best: 0 }
  } catch { return { days: {}, best: 0 } }
}

/** Days in a row up to today (today counts once it reaches the goal; yesterday keeps it alive). */
function countStreak(days: Record<string, number>) {
  const goal = DAY_GOAL_MIN * 60
  const d = new Date()
  let n = 0
  if ((days[dayKey(d)] ?? 0) < goal) d.setDate(d.getDate() - 1)    // today not done yet: count from yesterday
  while ((days[dayKey(d)] ?? 0) >= goal) { n++; d.setDate(d.getDate() - 1) }
  return n
}

interface StreakStore {
  /** Seconds listened today. */
  today: number
  streak: number
  best: number
  unlocked: Rare['id'][]
}

const saved = load()
const initialStreak = countStreak(saved.days)

export const useStreak = create<StreakStore>(() => ({
  today: saved.days[dayKey()] ?? 0,
  streak: initialStreak,
  best: Math.max(saved.best, initialStreak),
  unlocked: RARES.filter((r) => Math.max(saved.best, initialStreak) >= r.days).map((r) => r.id),
}))

const playing = { id: '', secs: 0, counted: false }

let started = false
/** Counts listening time while a song plays. Call once. */
export function startStreaks() {
  if (started) return
  started = true
  const data = load()
  let lastSave = 0
  window.setInterval(() => {
    const { isPlaying, currentTrack } = useForestStore.getState()
    if (!isPlaying || document.visibilityState === 'hidden') return
    // A planted song counts as played (and its tree grows) after 30 s of it
    const id = currentTrack?.id ?? ''
    if (id !== playing.id) { playing.id = id; playing.secs = 0; playing.counted = false }
    playing.secs += 5
    if (!playing.counted && playing.secs >= 30 && id) { playing.counted = true; useSongTrees.getState().played(id) }
    const k = dayKey()
    const before = data.days[k] ?? 0
    data.days[k] = before + 5
    // Keep the last 60 days only
    const keys = Object.keys(data.days).sort()
    while (keys.length > 60) delete data.days[keys.shift()!]
    const goal = DAY_GOAL_MIN * 60
    const st = useStreak.getState()
    const streak = countStreak(data.days)
    const best = Math.max(data.best, streak)
    data.best = best
    const unlocked = RARES.filter((r) => best >= r.days).map((r) => r.id)
    useStreak.setState({ today: data.days[k], streak, best, unlocked })
    const toast = useSongTrees.getState().showToast
    if (before < goal && data.days[k] >= goal) {
      const next = RARES.find((r) => !st.unlocked.includes(r.id) && !unlocked.includes(r.id))
      toast(`Day ${streak} of your listening streak!` + (next ? ` ${next.days - streak} more day${next.days - streak === 1 ? '' : 's'} until a ${next.label} visits.` : ''))
    }
    for (const r of RARES) {
      if (unlocked.includes(r.id) && !st.unlocked.includes(r.id)) toast(`${r.days} days in a row! A ${r.label} has heard your music. Watch for it in the clearing.`)
    }
    const now = Date.now()
    if (now - lastSave > 20000) { lastSave = now; try { localStorage.setItem(KEY, JSON.stringify(data)) } catch { /* full */ } }
  }, 5000)
  window.addEventListener('beforeunload', () => { try { localStorage.setItem(KEY, JSON.stringify(data)) } catch { /* full */ } })
}
