import { create } from 'zustand'

/** A waypoint you set on the map (like GTA): shown on the minimap with its distance. */
export interface Waypoint { x: number; z: number; label: string }

interface MapStore {
  waypoint: Waypoint | null
  setWaypoint: (w: Waypoint | null) => void
  /** The big map is open in the Forest Map panel. */
  bigOpen: boolean
  setBigOpen: (v: boolean) => void
  /** The small round map in the corner. */
  mini: boolean
  toggleMini: () => void
}

const KEY = 'rf.map.v1'
function load(): { mini: boolean } {
  try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && typeof s.mini === 'boolean') return s } catch { /* fresh */ }
  return { mini: true }
}

export const useMap = create<MapStore>((set, get) => ({
  waypoint: null,
  setWaypoint: (waypoint) => set({ waypoint }),
  bigOpen: false,
  setBigOpen: (bigOpen) => set({ bigOpen }),
  mini: load().mini,
  toggleMini: () => {
    const mini = !get().mini
    set({ mini })
    try { localStorage.setItem(KEY, JSON.stringify({ mini })) } catch { /* full */ }
  },
}))
