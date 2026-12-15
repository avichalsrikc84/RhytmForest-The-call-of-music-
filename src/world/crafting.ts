import { create } from 'zustand'

/**
 * Gathering, crafting and the cabin's decorations.
 * Things you pick up in the forest (and the gifts animals bring) go in your
 * bag; by the campfire (K) you turn them into treats, fire bundles and
 * furniture for the cabin.
 */

export type Material = 'wood' | 'stone' | 'mushroom' | 'berries' | 'herbs' | 'pinecone' | 'feather' | 'acorn' | 'antler' | 'glowshroom'

export const MATERIAL_NAMES: Record<Material, string> = {
  wood: 'firewood', stone: 'river stone', mushroom: 'mushroom', berries: 'wild berries', herbs: 'herbs',
  pinecone: 'pinecone', feather: 'feather', acorn: 'acorn', antler: 'shed antler', glowshroom: 'glowing mushroom',
}

/** Gifts from animals go into the bag too. */
export const GIFT_MATERIAL: Record<string, Material> = {
  feather: 'feather', pinecone: 'pinecone', 'river stone': 'stone', 'wild berries': 'berries',
  acorn: 'acorn', 'shed antler': 'antler', 'glowing mushroom': 'glowshroom',
}

// ── Decorations ──────────────────────────────────────────────────────────────
export type SlotId = 'table' | 'mantel' | 'corner' | 'fireside' | 'window' | 'wall'

/** Places in the cabin where something can go (clear of windows and the walkways). */
export const SLOTS: Record<SlotId, { label: string; x: number; y: number; z: number; rotY: number; collide?: number }> = {
  table:    { label: 'On the table',          x: -5.02, y: 1.23,  z: 1.24, rotY: Math.PI / 2 },
  mantel:   { label: 'On the mantel',         x: -6.14, y: 1.915, z: 0.88, rotY: 0 },
  corner:   { label: 'Corner by the door',    x: -4.95, y: 0.47,  z: 4.56, rotY: Math.PI, collide: 0.35 },
  fireside: { label: 'By the fireplace',      x: -6.35, y: 0.47,  z: 1.88, rotY: Math.PI, collide: 0.45 },
  window:   { label: 'Under the south window', x: -5.9,  y: 0.47,  z: 4.52, rotY: Math.PI, collide: 0.4 },
  wall:     { label: 'Above the day bed',     x: -7.42, y: 1.85,  z: 3.75, rotY: Math.PI / 2 },
}

export interface Decor {
  id: string
  name: string
  url: string
  slots: SlotId[]
  cost: Partial<Record<Material, number>>
  /** A warm light at night (lamps and candles). */
  light?: { y: number; strength: number }
}

const M = (id: string) => `/models/${id}/${id}.gltf`
export const DECOR: Decor[] = [
  { id: 'vintage_oil_lamp', name: 'Oil lamp', url: M('vintage_oil_lamp'), slots: ['table', 'mantel'], cost: { stone: 2, wood: 1, glowshroom: 1 }, light: { y: 0.42, strength: 1.4 } },
  { id: 'wooden_candlestick', name: 'Candlestick', url: M('wooden_candlestick'), slots: ['mantel', 'table'], cost: { wood: 2, herbs: 1 }, light: { y: 0.24, strength: 0.7 } },
  { id: 'antique_ceramic_vase_01', name: 'Ceramic vase', url: M('antique_ceramic_vase_01'), slots: ['table', 'mantel'], cost: { stone: 3, herbs: 2 } },
  { id: 'tea_set_01', name: 'Tea set', url: M('tea_set_01'), slots: ['table'], cost: { stone: 3, herbs: 2, berries: 2 } },
  { id: 'mantel_clock_01', name: 'Mantel clock', url: M('mantel_clock_01'), slots: ['mantel'], cost: { wood: 3, stone: 1, acorn: 2 } },
  { id: 'potted_plant_01', name: 'Potted plant', url: M('potted_plant_01'), slots: ['corner', 'window'], cost: { stone: 2, herbs: 3 } },
  { id: 'vintage_grandfather_clock_01', name: 'Grandfather clock', url: M('vintage_grandfather_clock_01'), slots: ['corner'], cost: { wood: 8, stone: 2, antler: 1 } },
  { id: 'ArmChair_01', name: 'Armchair', url: M('ArmChair_01'), slots: ['fireside'], cost: { wood: 6, feather: 3 } },
  { id: 'treasure_chest', name: 'Old chest', url: M('treasure_chest'), slots: ['window'], cost: { wood: 6, stone: 2 } },
  { id: 'wicker_basket_01', name: 'Wicker basket', url: M('wicker_basket_01'), slots: ['window', 'table'], cost: { wood: 2, herbs: 2 } },
  { id: 'hanging_picture_frame_01', name: 'Picture frame', url: M('hanging_picture_frame_01'), slots: ['wall'], cost: { wood: 3, berries: 2, feather: 1 } },
]

// ── Things to craft that you use up ──────────────────────────────────────────
export type Consumable = 'treat' | 'bundle'
export const CONSUMABLES: { id: Consumable; name: string; what: string; cost: Partial<Record<Material, number>> }[] = [
  { id: 'treat', name: 'Animal treat', what: 'The next animal you feed trusts you twice as much', cost: { berries: 2, herbs: 1 } },
  { id: 'bundle', name: 'Fire bundle', what: 'The campfire blazes for 5 minutes, and an animal comes to see', cost: { wood: 4, pinecone: 1 } },
]

// ── Protection for the night ─────────────────────────────────────────────────
/**
 * Made during the day, laid out when the Chalawa comes, and used up by
 * morning. Each one stops one of its tricks (Meera's diary explains them).
 */
export type Ward = 'salt' | 'iron' | 'sage' | 'charm'
export const WARDS: { id: Ward; name: string; what: string; cost: Partial<Record<Material, number>> }[] = [
  { id: 'salt', name: 'Salt line', what: 'Laid across the doorway: it can\'t try the handle or push the door open', cost: { stone: 2, herbs: 2 } },
  { id: 'iron', name: 'Iron over the door', what: 'It can\'t knock: the iron burns it', cost: { stone: 3, antler: 1 } },
  { id: 'sage', name: 'Burning sage', what: 'Smoke at the windows: its whispers and false owl calls fade away', cost: { herbs: 3, feather: 1 } },
  { id: 'charm', name: 'Woodcutter\'s charm', what: 'Worn round your neck: your chant works twice as fast', cost: { antler: 1, glowshroom: 1, feather: 2 } },
]

// ── Store ────────────────────────────────────────────────────────────────────
const KEY = 'rf.craft.v1'
interface Saved {
  bag: Partial<Record<Material, number>>
  owned: string[]                                // decorations you've made
  placed: Partial<Record<SlotId, string>>        // what stands where
  treats: number
  bundles: number
  /** Protections made and ready for the next night. */
  wards: Partial<Record<Ward, number>>
}

function load(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null') as Saved | null
    if (s && s.bag) return { bag: s.bag, treats: s.treats ?? 0, bundles: s.bundles ?? 0, owned: s.owned ?? [], placed: s.placed ?? {}, wards: s.wards ?? {} }
  } catch { /* fresh */ }
  return { bag: {}, owned: [], placed: {}, treats: 0, bundles: 0, wards: {} }
}

interface CraftStore extends Saved {
  open: boolean
  /** Fire bundle burning until this time (ms). */
  blazeUntil: number
  setOpen: (v: boolean) => void
  add: (m: Material, n?: number) => void
  canAfford: (cost: Partial<Record<Material, number>>) => boolean
  craftDecor: (id: string) => boolean
  craftConsumable: (id: Consumable) => boolean
  place: (slot: SlotId, id: string | null) => void
  useTreat: () => boolean
  useBundle: () => boolean
  craftWard: (id: Ward) => boolean
  /** Lays out one of each protection you've made for tonight; returns which. */
  layWards: () => Ward[]
}

export const useCraft = create<CraftStore>((set, get) => {
  const persist = () => {
    const { bag, owned, placed, treats, bundles, wards } = get()
    try { localStorage.setItem(KEY, JSON.stringify({ bag, owned, placed, treats, bundles, wards })) } catch { /* full */ }
  }
  const pay = (cost: Partial<Record<Material, number>>) => {
    const bag = { ...get().bag }
    for (const [m, n] of Object.entries(cost) as [Material, number][]) bag[m] = (bag[m] ?? 0) - n
    set({ bag })
  }
  return {
    ...load(),
    open: false,
    blazeUntil: 0,
    setOpen: (open) => set({ open }),
    add: (m, n = 1) => { set({ bag: { ...get().bag, [m]: (get().bag[m] ?? 0) + n } }); persist() },
    canAfford: (cost) => (Object.entries(cost) as [Material, number][]).every(([m, n]) => (get().bag[m] ?? 0) >= n),
    craftDecor: (id) => {
      const d = DECOR.find((x) => x.id === id)
      if (!d || get().owned.includes(id) || !get().canAfford(d.cost)) return false
      pay(d.cost)
      const owned = [...get().owned, id]
      // Goes straight into its first free place
      const placed = { ...get().placed }
      const free = d.slots.find((s) => !placed[s])
      if (free) placed[free] = id
      set({ owned, placed })
      persist()
      return true
    },
    craftConsumable: (id) => {
      const c = CONSUMABLES.find((x) => x.id === id)
      if (!c || !get().canAfford(c.cost)) return false
      pay(c.cost)
      if (id === 'treat') set({ treats: get().treats + 1 })
      else set({ bundles: get().bundles + 1 })
      persist()
      return true
    },
    place: (slot, id) => {
      const placed = { ...get().placed }
      // An item stands in one place at a time
      if (id) for (const s of Object.keys(placed) as SlotId[]) if (placed[s] === id) delete placed[s]
      if (id) placed[slot] = id
      else delete placed[slot]
      set({ placed })
      persist()
    },
    useTreat: () => {
      if (get().treats <= 0) return false
      set({ treats: get().treats - 1 }); persist(); return true
    },
    useBundle: () => {
      if (get().bundles <= 0) return false
      set({ bundles: get().bundles - 1, blazeUntil: Date.now() + 5 * 60 * 1000 }); persist(); return true
    },
    craftWard: (id) => {
      const w = WARDS.find((x) => x.id === id)
      if (!w || !get().canAfford(w.cost)) return false
      pay(w.cost)
      set({ wards: { ...get().wards, [id]: (get().wards[id] ?? 0) + 1 } })
      persist()
      return true
    },
    layWards: () => {
      const wards = { ...get().wards }
      const laid: Ward[] = []
      for (const w of WARDS) if ((wards[w.id] ?? 0) > 0) { wards[w.id] = wards[w.id]! - 1; laid.push(w.id) }
      set({ wards })
      persist()
      return laid
    },
  }
})

/** Floor decorations you'd bump into (read by the player's collisions). */
export function decorColliders(): { x: number; z: number; r: number }[] {
  const { placed } = useCraft.getState()
  const out: { x: number; z: number; r: number }[] = []
  for (const [slot, id] of Object.entries(placed) as [SlotId, string][]) {
    const s = SLOTS[slot]
    if (id && s.collide) out.push({ x: s.x, z: s.z, r: s.collide })
  }
  return out
}

export const costText = (cost: Partial<Record<Material, number>>) =>
  (Object.entries(cost) as [Material, number][]).map(([m, n]) => `${n} ${MATERIAL_NAMES[m]}`).join(' · ')
