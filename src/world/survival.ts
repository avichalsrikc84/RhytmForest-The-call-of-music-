import { create } from 'zustand'
import { isFree } from './mode'

/**
 * Staying alive in the forest: health, food, water and warmth, the cabin
 * fire, the things you'll need to get out (the escape kit), the clues you've
 * found, and everything the day's tasks count (firewood gathered, water
 * collected…). Saved with the game.
 *
 * All four needs run 0–100. Food and water drop slowly through the day;
 * warmth drops outside at night and comes back by a fire. When food or water
 * is gone, or you're freezing, your health starts to fall; if it runs out you
 * collapse, and wake up in the cabin, weak and missing some of what you carried.
 */
export type Need = 'health' | 'food' | 'water' | 'warmth'

/** What you need to leave the forest. */
export type KitItem = 'compass' | 'map' | 'rope' | 'lantern'
export const KIT: { id: KitItem; name: string; where: string }[] = [
  { id: 'compass', name: 'Baba\'s compass', where: 'In Baba\'s old trunk at the workshop' },
  { id: 'map', name: 'Dadi\'s map', where: 'On the altar in Dadi\'s circle' },
  { id: 'rope', name: 'The ranger\'s rope', where: 'In the abandoned ranger camp' },
  { id: 'lantern', name: 'A storm lantern', where: 'In the abandoned ranger camp' },
]

export type ClueId = 'locket' | 'compass' | 'dadi' | 'logbook' | 'carvings' | 'spirits'
export const CLUES: Record<ClueId, { title: string; text: string[] }> = {
  locket: {
    title: 'Amma\'s locket',
    text: [
      'A little silver locket, caught in the reeds where the water is shallow. Inside: a photograph of a woman and a girl, laughing on the bench by this pond.',
      'Scratched on the back, in tiny letters: "The forest keeps those who give up. It lets go of those who last six nights."',
      'Six nights. Someone counted.',
    ],
  },
  compass: {
    title: 'Baba\'s compass',
    text: [
      'Under a moth-eaten blanket in the trunk: a brass compass, and a note in Baba\'s square hand.',
      '"It doesn\'t point north here. It never has. It points at the lights, the nights the lights walk. Dadi says they are the ones the forest let go, come back to show the way."',
      '"Meera must never follow them alone. When we go, we go together. When the sixth night is behind us."',
    ],
  },
  dadi: {
    title: 'Dadi\'s story',
    text: [
      'The circle is older than the cabin, older than the valley\'s name. Dadi came here to listen, and the stones told her.',
      'The Chalawa is not born. It is made, from someone grief walked into the trees at night. It keeps their hunger and forgets their name.',
      'But the forest is fair, in its old way. Anyone who lasts six nights under its trees, and does not open the door, has paid what it asks.',
      'On the sixth evening the lost ones come out between the trees, little lights, and walk you to the edge of the world.',
      'Follow them, and do not look back at the voices.',
    ],
  },
  logbook: {
    title: 'The ranger\'s logbook',
    text: [
      'Forest Service. Search for the missing family, Baba Rao and daughter. Day 1: cabin found, empty. Boots on the porch.',
      'Day 3: something knocks at night. Four times. I do not answer.',
      'Day 5: radio dead. Wolves round the camp every night now. Something bigger keeps them back.',
      'Day 6: the lights came, between the trees. They aren\'t afraid of me. I\'m going to follow them. If anyone finds this: the road is out there. It\'s real. Keep the lantern lit.',
    ],
  },
  carvings: {
    title: 'The carvings in the hollow',
    text: [
      'The dead tree is covered in marks, cut deep with a knife. Groups of tally marks: one, two, three, four, five. Then nothing.',
      'Under the fifth, smaller: "it learned my voice." Under that, scratched over and over, the marks of long fingers.',
      'Whoever carved these stopped one night short. The bark around the last mark is still pale.',
    ],
  },
  spirits: {
    title: 'The lights',
    text: [
      'They came out of the trees as the sun went down on the sixth day: small soft lights, moving like people walk.',
      'They don\'t come close. They wait at the edge of the clearing, by Dadi\'s tree, the way someone waits by a door.',
    ],
  },
}

interface Saved {
  health: number; food: number; water: number; warmth: number
  /** Sips of water in your flask (fill it at the pond). */
  flask: number
  /** Game hours of fuel left in the cabin fireplace. */
  fuel: number
  kit: KitItem[]
  clues: ClueId[]
  /** One-off things done (tasks latched done, places searched…). */
  flags: Record<string, boolean>
  /** Things counted for tasks (wood gathered, seconds watching the pond…). */
  counts: Record<string, number>
}

const KEY = 'rf.survival.v1'
const FRESH: Saved = { health: 100, food: 85, water: 85, warmth: 90, flask: 0, fuel: 0, kit: [], clues: [], flags: {}, counts: {} }

function load(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null') as Partial<Saved> | null
    if (s && typeof s === 'object') {
      const n = (v: unknown, d: number) => (typeof v === 'number' && isFinite(v) ? Math.min(100, Math.max(0, v)) : d)
      return {
        health: n(s.health, 100), food: n(s.food, 85), water: n(s.water, 85), warmth: n(s.warmth, 90),
        flask: typeof s.flask === 'number' ? Math.min(3, Math.max(0, s.flask)) : 0,
        fuel: typeof s.fuel === 'number' ? Math.max(0, s.fuel) : 0,
        kit: Array.isArray(s.kit) ? s.kit.filter((k) => KIT.some((x) => x.id === k)) as KitItem[] : [],
        clues: Array.isArray(s.clues) ? s.clues.filter((c) => c in CLUES) as ClueId[] : [],
        flags: s.flags && typeof s.flags === 'object' ? s.flags : {},
        counts: s.counts && typeof s.counts === 'object' ? s.counts : {},
      }
    }
  } catch { /* fresh */ }
  return { ...FRESH, flags: {}, counts: {} }
}

interface SurvivalStore extends Saved {
  /** Last time you were hurt (ms), and by what: drives the red flash. */
  hurtAt: number
  hurtBy: string
  /** You collapsed (shown on the wake-up screen). */
  collapsed: boolean
  change: (n: Partial<Record<Need, number>>) => void
  hurt: (amount: number, by: string) => void
  setFlask: (n: number) => void
  addFuel: (hours: number) => void
  burnFuel: (hours: number) => void
  give: (item: KitItem) => boolean
  addClue: (c: ClueId) => boolean
  flag: (f: string) => boolean
  count: (c: string, n?: number) => void
  reset: () => void
}

let saveT = 0
export const useSurvival = create<SurvivalStore>((set, get) => {
  /** Saves a moment later (needs change a little every second; no need to write each time). */
  const persist = (now = false) => {
    const write = () => {
      const { health, food, water, warmth, flask, fuel, kit, clues, flags, counts } = get()
      try { localStorage.setItem(KEY, JSON.stringify({ health, food, water, warmth, flask, fuel, kit, clues, flags, counts })) } catch { /* full */ }
    }
    clearTimeout(saveT)
    if (now) write(); else saveT = window.setTimeout(write, 1500)
  }
  const clamp = (v: number) => Math.min(100, Math.max(0, v))
  return {
    ...load(),
    hurtAt: 0, hurtBy: '', collapsed: false,
    change: (n) => {
      if (isFree()) return
      const s = get()
      const next: Partial<Saved> = {}
      for (const k of Object.keys(n) as Need[]) next[k] = clamp(s[k] + (n[k] ?? 0))
      set(next)
      persist()
    },
    hurt: (amount, by) => {
      if (isFree()) return
      set({ health: clamp(get().health - amount), hurtAt: performance.now(), hurtBy: by })
      persist()
    },
    setFlask: (flask) => { set({ flask: Math.min(3, Math.max(0, flask)) }); persist(true) },
    addFuel: (h) => { set({ fuel: Math.min(24, get().fuel + h) }); persist(true) },
    burnFuel: (h) => { if (get().fuel > 0) { set({ fuel: Math.max(0, get().fuel - h) }); persist() } },
    give: (item) => {
      if (get().kit.includes(item)) return false
      set({ kit: [...get().kit, item] }); persist(true); return true
    },
    addClue: (c) => {
      if (get().clues.includes(c)) return false
      set({ clues: [...get().clues, c] }); persist(true); return true
    },
    flag: (f) => {
      if (get().flags[f]) return false
      set({ flags: { ...get().flags, [f]: true } }); persist(true); return true
    },
    count: (c, n = 1) => { set({ counts: { ...get().counts, [c]: (get().counts[c] ?? 0) + n } }); persist() },
    reset: () => {
      set({ ...FRESH, flags: {}, counts: {}, hurtAt: 0, hurtBy: '', collapsed: false })
      try { localStorage.removeItem(KEY) } catch { /* fine */ }
    },
  }
})

export const hasKit = (s = useSurvival.getState()) => KIT.every((k) => s.kit.includes(k.id))
export const SURVIVAL_KEY = KEY
