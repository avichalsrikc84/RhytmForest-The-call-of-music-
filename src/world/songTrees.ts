import { create } from 'zustand'
import { useForestStore } from '../store/useForestStore'

/** A song the player planted in the forest. Saved between sessions. */
export interface SongTree {
  id:        string
  x:         number
  z:         number
  videoId:   string     // YouTube video ID — replaying needs no search
  name:      string
  artist:    string
  thumb:     string
  hue:       number     // 0–360, glow colour, derived from the song
  plantedAt: number     // ms since epoch
  /** Times you've played this song since planting it (it grows with them). */
  plays?:    number
}

/**
 * How big a song tree has grown (1 = a sapling, up to 3.2): it grows with
 * time since planting (slowly, over weeks) and with every play of its song.
 */
export function treeGrowth(t: SongTree, now = Date.now()) {
  const days = Math.max(0, (now - t.plantedAt) / 86400000)
  const byAge = Math.min(0.9, days / 21 * 0.9)           // +0.9 over three weeks
  const byPlays = Math.min(1.3, Math.sqrt(t.plays ?? 0) * 0.3)
  return 1 + byAge + byPlays
}
export function growthName(g: number) {
  return g < 1.35 ? 'sapling' : g < 1.9 ? 'young tree' : g < 2.6 ? 'tall tree' : 'great tree'
}

export const MAX_SONG_TREES = 40
export const SONG_TREE_REACH = 2.6     // metres — how close to stand to play it
export const SONG_TREE_RADIUS = 0.22   // trunk collision radius

const STORAGE_KEY = 'rf.songTrees.v1'

function load(): SongTree[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const list = raw ? (JSON.parse(raw) as SongTree[]) : []
    return Array.isArray(list) ? list.filter((t) => t && t.videoId) : []
  } catch {
    return []
  }
}

function save(list: SongTree[]) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(list)) } catch { /* storage full */ }
}

/** Stable hue per song so the same song always glows the same colour. */
export function hueFor(videoId: string) {
  let h = 0
  for (let i = 0; i < videoId.length; i++) h = (h * 31 + videoId.charCodeAt(i)) >>> 0
  return h % 360
}

interface SongTreeStore {
  trees:      SongTree[]
  nearId:     string | null           // tree the player is standing next to
  /** A message on screen. `spoken`: the narrator reads it (true) or says this instead; unset = silent. */
  toast:      { text: string; at: number; spoken?: string | true } | null
  plant:      (t: Omit<SongTree, 'id' | 'hue' | 'plantedAt'>) => void
  uproot:     (id: string) => void
  /** A planted song was played again (from its tree or anywhere else). */
  played:     (videoId: string) => void
  setNearId:  (id: string | null) => void
  showToast:  (text: string, spoken?: string | true) => void
}

export const useSongTrees = create<SongTreeStore>((set, get) => ({
  trees:  load(),
  nearId: null,
  toast:  null,

  plant: (t) => {
    const tree: SongTree = {
      ...t,
      id:        `${t.videoId}-${Date.now().toString(36)}`,
      hue:       hueFor(t.videoId),
      plantedAt: Date.now(),
    }
    const trees = [...get().trees, tree]
    save(trees)
    set({ trees })
  },

  uproot: (id) => {
    const trees = get().trees.filter((t) => t.id !== id)
    save(trees)
    set({ trees, nearId: get().nearId === id ? null : get().nearId })
  },

  setNearId: (nearId) => set({ nearId }),
  played: (videoId) => {
    let changed = false
    const trees = get().trees.map((t) => {
      if (t.videoId !== videoId) return t
      changed = true
      return { ...t, plays: (t.plays ?? 0) + 1 }
    })
    if (!changed) return
    save(trees)
    set({ trees })
  },
  showToast: (text, spoken) => set({ toast: { text, at: Date.now(), spoken } }),
}))

/** Start playing a planted song through the normal player. */
export function playSongTree(t: SongTree) {
  const s = useForestStore.getState()
  s.setTrackError(null)
  s.setCurrentTrack({
    id:         t.videoId,
    name:       t.name,
    artist:     t.artist,
    album:      '',
    albumArt:   t.thumb,
    previewUrl: null,
    duration:   0,
    energy:     0.5,
    tempo:      100,
    valence:    0.5,
  })
  // Reset first so the player hook reloads even if the same video was playing
  s.setYoutubeId(null)
  setTimeout(() => {
    useForestStore.getState().setYoutubeId(t.videoId)
    useForestStore.getState().setIsPlaying(true)
  }, 50)
}
