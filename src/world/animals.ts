import { create } from 'zustand'

/**
 * Animals: which models are installed, the animal you're standing next to,
 * what your hand is doing (feeding / petting), and how much each animal trusts you.
 */

// Every .glb / .gltf dropped into src/assets/animals/, found at build time
const FILES = import.meta.glob('../assets/animals/*.{glb,gltf}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>
export const ANIMAL_URLS: Record<string, string> = {}
for (const [path, url] of Object.entries(FILES)) {
  ANIMAL_URLS[path.split('/').pop()!.replace(/\.(glb|gltf)$/i, '').toLowerCase()] = url
}

export type Food = 'apple' | 'carrot' | 'acorn'
/** feed = food held out on the palm · place = setting food on the ground · pet = stroking */
export type HandMode = 'none' | 'feed' | 'place' | 'pet'

export interface NearAnimal {
  id:     string
  label:  string        // "deer", "rabbit" …
  name:   string        // "Willow", "the Spirit Deer" …
  food:   Food | null   // null → can't be fed (owl)
  trust:  number        // 0 shy … 5
  status: string | null // "Feeding the deer…" while busy
}

interface AnimalStore {
  near:    NearAnimal | null
  hand:    HandMode
  food:    Food
  setNear: (n: NearAnimal | null) => void
  setHand: (hand: HandMode, food?: Food) => void
}

export const useAnimals = create<AnimalStore>((set) => ({
  near: null,
  hand: 'none',
  food: 'apple',
  setNear: (near) => set({ near }),
  setHand: (hand, food) => set(food ? { hand, food } : { hand }),
}))

/** How much of the food is left (1 → 0). Written by Animals while eating, read by the hand. */
export const handFood = { left: 1 }

// ── Trust is remembered between sessions ─────────────────────────────────────
const TRUST_KEY = 'rf.animalTrust.v1'
let trustCache: Record<string, number> | null = null

export function loadTrust(id: string): number {
  if (!trustCache) {
    try { trustCache = JSON.parse(localStorage.getItem(TRUST_KEY) || '{}') } catch { trustCache = {} }
  }
  return trustCache![id] ?? 0
}

/** A new game: no animal knows you yet. */
export function resetTrust() {
  trustCache = {}
  try { localStorage.removeItem(TRUST_KEY) } catch { /* fine */ }
}

export function saveTrust(id: string, v: number) {
  if (!trustCache) loadTrust(id)
  trustCache![id] = v
  try { localStorage.setItem(TRUST_KEY, JSON.stringify(trustCache)) } catch { /* storage full */ }
}

export const TRUST_FRIENDLY  = 1   // won't run from you, can be petted
export const TRUST_COMPANION = 3   // follows you around for a while after you feed or pet it
export const TRUST_MAX       = 5   // You gained the trust, Now they will follow you