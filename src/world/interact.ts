import { create } from 'zustand'

/**
 * Things in the world you can do something with, by walking up to them and
 * pressing E: fill your flask at the pond, feed the cabin fire, search a
 * trunk, read carvings… Each spot says what E will do right now (or nothing,
 * if there's nothing to do there yet), and does it.
 */
export interface Spot {
  id: string
  x: number
  z: number
  /** How close you must be (m). */
  r: number
  /** The prompt ("Fill your flask"), or null when there's nothing to do here now. */
  label: () => string | null
  act: () => void
}

const spots = new Map<string, Spot>()
export function addSpot(s: Spot) { spots.set(s.id, s); return () => { if (spots.get(s.id) === s) spots.delete(s.id) } }
export function allSpots() { return spots.values() }

interface InteractStore {
  near: Spot | null
  label: string | null
  set: (near: Spot | null, label: string | null) => void
}
export const useInteract = create<InteractStore>((set) => ({
  near: null, label: null,
  set: (near, label) => set({ near, label }),
}))

/** The nearest spot in reach with something to do, checked a few times a second. */
export function findSpot(px: number, pz: number) {
  let best: Spot | null = null, bestD = Infinity, label: string | null = null
  for (const s of spots.values()) {
    const d = Math.hypot(px - s.x, pz - s.z)
    if (d > s.r || d >= bestD) continue
    const l = s.label()
    if (!l) continue
    best = s; bestD = d; label = l
  }
  return { spot: best, label }
}
