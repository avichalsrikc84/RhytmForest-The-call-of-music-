import { create } from 'zustand'
import { gameClock } from './timeOfDay'
import { useCraft, MATERIAL_NAMES, type Material } from './crafting'
import { useStory, PAGES } from './story'
import { usePlaces, PLACE } from './places'
import { useSongTrees } from './songTrees'
/**
 * Your own diary, on the cabin table. Each day has a page: what happened that
 * day (noted down by itself as you play) and what you write about it.
 * Kept on this PC between sessions; a new game starts a fresh diary.
 */
export interface DiaryDay {
  /** What you wrote. */
  text: string
  /** Things that happened, in order ("Found Amma's pond"). */
  events: string[]
  /** What you gathered that day, by material. */
  gathered: Partial<Record<Material, number>>
}
const KEY = 'rf.mydiary.v1'
type Days = Record<number, DiaryDay>
function load(): Days {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') as Days } catch { return {} }
}
interface DiaryStore {
  days: Days
  open: boolean
  /** The day shown in the diary. */
  view: number
  setOpen: (v: boolean) => void
  setView: (d: number) => void
  write: (day: number, text: string) => void
  note: (text: string) => void
  gather: (m: Material, n: number) => void
  reset: () => void
}
const blank = (): DiaryDay => ({ text: '', events: [], gathered: {} })
export const useMyDiary = create<DiaryStore>((set, get) => {
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(get().days)) } catch { /* full */ } }
  const today = () => Math.max(1, gameClock.day)
  const edit = (day: number, f: (d: DiaryDay) => DiaryDay) => {
    const days = { ...get().days }
    days[day] = f({ ...blank(), ...days[day] })
    set({ days }); save()
  }
  return {
    days: load(), open: false, view: 1,
    setOpen: (open) => set(open ? { open, view: today() } : { open }),
    setView: (view) => set({ view }),
    write: (day, text) => edit(day, (d) => ({ ...d, text: text.slice(0, 4000) })),
    note: (text) => edit(today(), (d) => (d.events.includes(text) ? d : { ...d, events: [...d.events, text].slice(-40) })),
    gather: (m, n) => edit(today(), (d) => ({ ...d, gathered: { ...d.gathered, [m]: (d.gathered[m] ?? 0) + n } })),
    reset: () => { set({ days: {} }); save() },
  }
})
/** "5 firewood, 2 mushrooms and a feather" */
export function gatheredText(g: Partial<Record<Material, number>>) {
  const parts = (Object.entries(g) as [Material, number][]).filter(([, n]) => n > 0)
    .map(([m, n]) => (n === 1 ? `a ${MATERIAL_NAMES[m]}` : `${n} ${MATERIAL_NAMES[m]}${/s$|berries|herbs|wood/.test(MATERIAL_NAMES[m]) ? '' : 's'}`))
  return parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
}

let started = false
/** Starts noting down the day's events. */
export function startDiary() {
  if (started) return
  started = true
  const D = useMyDiary.getState
  useCraft.subscribe((s, p) => {
    for (const m of Object.keys(s.bag) as Material[]) {
      const add = (s.bag[m] ?? 0) - (p.bag[m] ?? 0)
      if (add > 0) D().gather(m, add)
    }
  })
  useStory.subscribe((s, p) => {
    for (const id of s.found) if (!p.found.includes(id)) {
      const pg = PAGES.find((x) => x.id === id)
      D().note(`Found page ${id} of Meera's diary${pg ? `: "${pg.title}"` : ''}`)
    }
    if (s.survived > p.survived) D().note('Survived a night with the Chalawa')
    if (s.ended && !p.ended) D().note('The story came to an end')
  })
  usePlaces.subscribe((s, p) => {
    for (const id of s.found) if (!p.found.includes(id)) D().note(`Found ${PLACE[id]?.name ?? 'a hidden place'}`)
  })
  // A few things worth remembering, from what the game tells you
  useSongTrees.subscribe((s, p) => {
    const t = s.toast
    if (!t || t === p.toast) return
    if (/has become your friend|brought you a|You land |Day \d+: all done|You harvest|Planted "/.test(t.text)) {
      D().note(t.text.replace(/\s*\(.*?\)\s*$/, '').replace(/\.$/, ''))
    }
  })
}
