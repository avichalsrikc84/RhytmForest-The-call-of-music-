import { create } from 'zustand'

/**
 * How you're playing:
 *  story: survive six days, tasks each day, the Chalawa at night, dangerous
 *         animals, and the way out at the end.
 *  free:  a peaceful sandbox. No missions, no hunger or cold, no Chalawa, no
 *         dangerous animals. Just the forest, its animals, its music and
 *         everything in it to find and do.
 */
export type GameMode = 'story' | 'free'
const KEY = 'rf.mode.v1'

function load(): GameMode {
  try { return localStorage.getItem(KEY) === 'free' ? 'free' : 'story' } catch { return 'story' }
}
interface ModeStore { mode: GameMode; set: (m: GameMode) => void }
export const useMode = create<ModeStore>((set) => ({
  mode: load(),
  set: (mode) => { set({ mode }); try { localStorage.setItem(KEY, mode) } catch { /* full */ } },
}))
/** Free play? (cheap to call every frame) */
export const isFree = () => useMode.getState().mode === 'free'
