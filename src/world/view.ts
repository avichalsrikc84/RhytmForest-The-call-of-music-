import { create } from 'zustand'
/**
 * How you see yourself: first person (your own eyes; look down and you see
 * your body), or third person (the camera behind you, so you see your whole
 * character). T switches. Kept on this PC between sessions.
 */
const KEY = 'rf.view.v1'
interface ViewStore { third: boolean; toggle: () => void }
export const useView = create<ViewStore>((set, get) => ({
  third: (() => { try { return localStorage.getItem(KEY) === 'third' } catch { return false } })(),
  toggle: () => {
    const third = !get().third
    set({ third })
    try { localStorage.setItem(KEY, third ? 'third' : 'first') } catch { /* full */ }
  },
}))
/** Read every frame: is the camera behind you right now (third person, and not forced back into your eyes)? */
export const view = { behind: false }
