import { create } from 'zustand'

/** What the door prompt shows. Written by PlayerController when it changes. */
interface DoorUI {
  /** Close enough to the door for E (and L from inside). */
  near: boolean
  /** Standing by the day bed (E: sleep until evening / morning). */
  bed: boolean
  /** On the inside of the door (only there can you bolt it). */
  inside: boolean
  open: boolean
  locked: boolean
  set: (p: Partial<Omit<DoorUI, 'set'>>) => void
}

export const useDoor = create<DoorUI>((set) => ({
  near: false, bed: false, inside: true, open: false, locked: false,
  set: (p) => set(p),
}))

/** How close to the door's centre you must be to use it. */
export const DOOR_REACH = 1.5
