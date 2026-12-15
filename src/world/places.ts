import { create } from 'zustand'

/**
 * Places in the deep forest, past the old forest that rings the clearing.
 * Stone cairns lead to each one from the edge of the clearing, so you can
 * find your way there (and back) through the endless trees.
 */
export type PlaceId = 'pond' | 'shed' | 'den' | 'stones' | 'camp' | 'hollow'

export interface Place {
  id: PlaceId
  name: string
  x: number
  z: number
  /** No trees within this radius. */
  clear: number
  /** Said when you first find it. */
  found: string
}

export const PLACES: Place[] = [
  { id: 'shed', name: 'Baba\'s workshop', x: -118, z: 30, clear: 11, found: 'You found the ruins of a workshop, deep in the west woods.' },
  { id: 'pond', name: 'Amma\'s pond', x: -78, z: -112, clear: 20, found: 'A pond hidden among mossy boulders, deep in the forest. Swans glide on the water, and koi move under it.' },
  { id: 'den', name: 'The foxes\' den', x: 96, z: 58, clear: 10, found: 'A den under the roots of a fallen giant. Something small is sleeping inside.' },
  { id: 'stones', name: 'Dadi\'s circle', x: 36, z: -150, clear: 13, found: 'A ring of old standing stones, far to the south. The air feels different here.' },
  { id: 'camp', name: 'The ranger camp', x: -25, z: 139, clear: 12, found: 'An abandoned camp, far to the north: a torn tent, a cold fire pit, crates. Someone left in a hurry. Wolf tracks everywhere.' },
  { id: 'hollow', name: 'The Hollow', x: 141, z: -55, clear: 11, found: 'A sunken hollow far to the east, around one dead tree. The bark is covered in marks. A bear has been here; the ground is torn up.' },
]

export const PLACE = Object.fromEntries(PLACES.map((p) => [p.id, p])) as Record<PlaceId, Place>

/** Is (x, z) inside a place's clearing (grown by pad)? Trees aren't put there. */
export function inPlaceClearing(x: number, z: number, pad = 0) {
  for (const p of PLACES) if (Math.hypot(x - p.x, z - p.z) < p.clear + pad) return p
  return null
}

/** The trail of cairns from the edge of the clearing to each place. */
export function cairns(): { x: number; z: number; place: PlaceId }[] {
  const out: { x: number; z: number; place: PlaceId }[] = []
  for (const p of PLACES) {
    const d = Math.hypot(p.x, p.z + 4)
    const ax = p.x / d, az = (p.z + 4) / d
    for (let r = 28; r < d - p.clear + 2; r += 13) {
      // A gentle wander, so it feels like a trail rather than a ruler line
      const w = Math.sin(r * 0.09 + p.x) * 3
      out.push({ x: ax * r - az * w, z: -4 + az * r + ax * w, place: p.id })
    }
  }
  return out
}

/** Places you've found (saved with the game). */
const KEY = 'rf.places.v1'
interface PlacesStore {
  found: PlaceId[]
  discover: (id: PlaceId) => boolean
}
function load(): PlaceId[] {
  try { const s = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(s) ? s : [] } catch { return [] }
}
export const usePlaces = create<PlacesStore>((set, get) => ({
  found: load(),
  discover: (id) => {
    if (get().found.includes(id)) return false
    const found = [...get().found, id]
    set({ found })
    try { localStorage.setItem(KEY, JSON.stringify(found)) } catch { /* full */ }
    return true
  },
}))
