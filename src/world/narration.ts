import { create } from 'zustand'

/**
 * A story told on screen, a line at a time: Dadi's story at the stones,
 * the ranger's logbook, a new day beginning, the ending at the road.
 */
export interface Telling { title: string; lines: string[]; kicker?: string; tone?: 'story' | 'day' | 'ending'; onDone?: () => void }

interface NarrationStore {
  now: Telling | null
  line: number
  tell: (t: Telling) => void
  next: () => void
  close: () => void
}
export const useNarration = create<NarrationStore>((set, get) => ({
  now: null, line: 0,
  tell: (now) => set({ now, line: 0 }),
  next: () => {
    const { now, line } = get()
    if (!now) return
    if (line + 1 < now.lines.length) set({ line: line + 1 })
    else get().close()
  },
  close: () => {
    const done = get().now?.onDone
    set({ now: null, line: 0 })
    done?.()
  },
}))
