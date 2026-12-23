import { useSurvival } from './survival'
import { useMyDiary } from './myDiary'
import { resetCutscenes } from './cutscene'
import { resetThings } from './forestThings'
import { useGarden } from '../components/three/Homestead'
import { useForestStore } from '../store/useForestStore'
import type { Zone, SpotifyTrack } from '../services/spotify'
import { cabinDoor } from './shared'
import { songQueue } from './songQueue'
import { gameClock } from './timeOfDay'
import { useStory } from './story'
import { useCraft } from './crafting'
import { useGifts } from './friends'
import { resetTrust } from './animals'
import { resetMind } from '../components/three/challavaMind'

/**
 * Your game: the forest's day and hour, your music zone and song, the volume,
 * and the cabin door. A NEW game (the default) starts on Day 1 at 7 AM with
 * everything fresh: the story, the Chalawa's memory, the animals' trust, your
 * bag, cabin and protections. "Continue" picks up where you left off.
 * Kept either way: your song trees, listening streak and settings.
 */
const KEY = 'rf.save.v1'

interface SaveData {
  zone: Zone
  volume: number
  track: SpotifyTrack | null
  /** Seconds into the song. */
  at: number
  door: { want: boolean; locked: boolean }
  clock?: { day: number; hour: number; elapsed?: number; awake?: number }
  savedAt: number
}

function read(): SaveData | null {
  try { return JSON.parse(localStorage.getItem(KEY) || 'null') as SaveData | null } catch { return null }
}

/** What was saved last time (read once at start-up). */
export const loaded = read()

/** A game you can continue (shown on the start screen). */
export function savedGame(): { day: number; pages: number } | null {
  const s = loaded
  const pages = useStory.getState().found.length
  if (!s?.clock && pages === 0) return null
  return { day: s?.clock?.day ?? 1, pages }
}

/** The song to pick up again, used once by the music engine. */
export const resume = {
  track: null as SpotifyTrack | null,
  at: 0,
  used: true,
}

/** Continue: put the saved world back. */
export function restore() {
  const s = loaded
  if (!s) return
  const st = useForestStore.getState()
  // (setState directly: setZone would also flash the "entering zone" banner)
  if (s.zone) useForestStore.setState({ currentZone: s.zone })
  if (typeof s.volume === 'number') st.setVolume(Math.min(1, Math.max(0, s.volume)))
  if (s.door) { cabinDoor.want = !!s.door.want && !s.door.locked; cabinDoor.locked = !!s.door.locked }
  if (s.clock) {
    gameClock.day = Math.max(1, s.clock.day | 0); gameClock.hour = Math.min(23.99, Math.max(0, s.clock.hour))
    gameClock.elapsed = typeof s.clock.elapsed === 'number' && s.clock.elapsed > 0 ? s.clock.elapsed : gameClock.day * 24 + gameClock.hour
    gameClock.awake = typeof s.clock.awake === 'number' ? Math.min(23.99, Math.max(0, s.clock.awake)) : Math.max(0, gameClock.hour - 7)
  }
  resume.track = s.track ?? null
  resume.at = s.at ?? 0
  resume.used = !resume.track
  // Seek to where the song was, once it starts playing
  if (resume.track && resume.at > 5) songQueue.seekTo = { id: resume.track.id, at: resume.at }
}

/** New game: Day 1, 7 AM, everything fresh (song trees, streak and settings stay). */
export function newGame() {
  const s = loaded
  if (s && typeof s.volume === 'number') useForestStore.getState().setVolume(Math.min(1, Math.max(0, s.volume)))
  gameClock.day = 1; gameClock.hour = 7; gameClock.elapsed = 24 + 7; gameClock.awake = 0
  cabinDoor.want = false; cabinDoor.locked = false; cabinDoor.ajar = 0
  resume.track = null; resume.used = true; songQueue.seekTo = null
  for (const k of ['rf.story.v1', 'rf.craft.v1', 'rf.gifts.v1', 'rf.pickups.v1', 'rf.places.v1', 'rf.challava.last.v1', 'rf.challava.tricks.v1', 'rf.mydiary.v1']) {
    try { localStorage.removeItem(k) } catch { /* fine */ }
  }
  useStory.setState({ found: [], survived: 0, ended: false, reading: null, telling: null, ending: null })
  useCraft.setState({ bag: {}, owned: [], placed: {}, treats: 0, bundles: 0, wards: {}, blazeUntil: 0 })
  useGifts.setState({ items: [] })
  useMyDiary.getState().reset()
  resetCutscenes()
  resetTrust()
  resetMind()
  // Six days, from the start: fresh needs, no kit, no clues
  useSurvival.getState().reset()
  resetThings()
  useGarden.getState().reset()
  save()
}

export function save() {
  const s = useForestStore.getState()
  const at = s.trackDuration > 0 ? s.trackProgress * s.trackDuration : 0
  const data: SaveData = {
    zone: s.currentZone as Zone,
    volume: s.volume,
    // (Until the last song is back, keep it, so a quick close doesn't forget it.
    //  A finished song isn't resumed from its last second.)
    track: s.currentTrack ?? (resume.used ? null : resume.track),
    at: !s.currentTrack ? resume.at : s.trackProgress > 0.97 ? 0 : at,
    door: { want: cabinDoor.want, locked: cabinDoor.locked },
    clock: { day: gameClock.day, hour: gameClock.hour, elapsed: gameClock.elapsed, awake: gameClock.awake },
    savedAt: Date.now(),
  }
  try { localStorage.setItem(KEY, JSON.stringify(data)) } catch { /* storage full */ }
}

let started = false
/** Saves every few seconds and when the window closes. */
export function startAutosave() {
  if (started) return
  started = true
  window.setInterval(save, 5000)
  window.addEventListener('beforeunload', save)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') save() })
}
