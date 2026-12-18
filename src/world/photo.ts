import { create } from 'zustand'

/** Photo mode: hides the screen furniture so you can frame a picture, then saves it. */
export const usePhoto = create<{ on: boolean; shots: number; snap: number; toggle: () => void; take: () => void }>((set, get) => ({
  on: false,
  shots: 0,
  snap: 0,
  toggle: () => set({ on: !get().on }),
  take: () => { if (get().on) set({ snap: get().snap + 1 }) },
}))

if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__rfPhoto = usePhoto
