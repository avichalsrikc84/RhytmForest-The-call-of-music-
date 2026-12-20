import { create } from 'zustand'
import { clockRules } from './timeOfDay'

/**
 * Your settings, kept on this PC between sessions.
 * (Music volume is the player's own volume in useForestStore; it's saved by world/save.ts.)
 */
export interface Settings {
  /** Birds, wind, crickets, campfire, footsteps (0–1). */
  forestVolume: number
  /** The Challava's knocks, whispers, chase and chant (0–1). */
  nightVolume: number
  /** 0.3–2.5, 1 = normal. */
  mouseSens: number
  /** False = relaxed play: the Challava never comes by itself. */
  challava: boolean
  footsteps: boolean
  /** Night mode: night falls at once, and it stays night. */
  nightMode: boolean
  /** The weather: 'auto' follows your music; or always sunny, rain, a storm, or snow. */
  weather: WeatherMode
  /** How thick the fog and mist are: 0 = none, 1 = normal, 2 = very thick. */
  fog: number
  /** Graphics quality: 'auto' picks Low, Medium or High for this PC; or choose one. */
  graphics: GraphicsChoice
  /** Voice-over volume (0 = off). */
  voiceVolume: number
  /** Captions for speech and important sounds. */
  captions: boolean
}
export type WeatherMode = 'auto' | 'sunny' | 'rain' | 'storm' | 'snow'
export type GraphicsChoice = 'auto' | 'low' | 'medium' | 'high'

const KEY = 'rf.settings.v1'
const DEFAULTS: Settings = { forestVolume: 1, nightVolume: 1, mouseSens: 1, challava: true, footsteps: true, nightMode: false, weather: 'auto', fog: 1, graphics: 'auto', voiceVolume: 1, captions: true }

function load(): Settings {
  try { return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) || '{}') as Partial<Settings>) } }
  catch { return { ...DEFAULTS } }
}

interface SettingsStore extends Settings {
  open: boolean
  setOpen: (v: boolean) => void
  update: (p: Partial<Settings>) => void
  reset: () => void
}

export const useSettings = create<SettingsStore>((set, get) => ({
  ...load(),
  open: false,
  setOpen: (open) => set({ open }),
  update: (p) => {
    set(p)
    const { forestVolume, nightVolume, mouseSens, challava, footsteps, nightMode, weather, fog, graphics, voiceVolume, captions } = get()
    clockRules.alwaysNight = nightMode
    try { localStorage.setItem(KEY, JSON.stringify({ forestVolume, nightVolume, mouseSens, challava, footsteps, nightMode, weather, fog, graphics, voiceVolume, captions })) } catch { /* full */ }
  },
  reset: () => get().update({ ...DEFAULTS }),
}))
clockRules.alwaysNight = useSettings.getState().nightMode
