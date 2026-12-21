import { create } from 'zustand'
import { CABIN, CABIN_INNER_FLOOR, CABIN_DOOR } from './layout'
import { currentHour, dayPhase, gameClock } from './timeOfDay'

/** Fully dark outside (after dusk, before dawn): the only time the Challava can be out. */
export function isNightTime() {
  return dayPhase(currentHour()) === 'night'
}

/**
 * Waking up in the cabin, and the midnight visit of the Challava.
 *
 *  none     → normal forest
 *  warning  → "Challava is nearby" (a few seconds)
 *  lure     → you're inside; it knocks, whispers, scrapes the walls, or waits by
 *             the fire disguised as an animal, trying to get you to step out
 *  hunt     → you stepped outside: red moon, it watches you from the mist,
 *             vanishes and reappears closer
 *  chase    → it runs at you. Get inside, or hold C to chant
 *  caught   → blackout, you wake up on the day bed again
 *  banished → you chanted: it howls and runs deep into the forest
 *  leaving  → it gave up and went away before dawn
 */
export type NightPhase = 'none' | 'warning' | 'lure' | 'hunt' | 'chase' | 'pounce' | 'drag' | 'caught' | 'banished' | 'leaving'

export interface NightBanner { title: string; body: string; tone: 'danger' | 'safe'; at: number }

interface NightStore {
  /** False while lying on the day bed (game start, and after being caught). */
  awake: boolean
  /** The sit-up-and-stand animation is running. */
  waking: boolean
  /** Line shown on the wake-up screen. */
  wakeText: string
  phase: NightPhase
  /** Small line telling you what's happening outside. */
  status: string
  banner: NightBanner | null
  chanting: boolean
  /** Playing Baba's flute at the roots (hold F, the last night). */
  fluting: boolean
  /** The last night, with the flute: you may play it instead of chanting. */
  canFlute: boolean
  /** 0–1 while holding C. */
  chant: number
  /** Animal file the Challava is disguised as (for the model to load). */
  disguise: string | null
  /** Multiplier on the song's volume while it's around. */
  musicDuck: number

  wakeUp: () => void
  finishWake: () => void
  sleep: (text: string) => void
  set: (p: Partial<Omit<NightStore, 'wakeUp' | 'finishWake' | 'sleep' | 'set' | 'say'>>) => void
  say: (title: string, body: string, tone: NightBanner['tone']) => void
}

export const START_TEXT = 'You are resting on the day bed in your cabin.'

export const useNight = create<NightStore>((set, get) => ({
  awake: false,
  waking: false,
  wakeText: START_TEXT,
  phase: 'none',
  status: '',
  banner: null,
  chanting: false,
  fluting: false,
  canFlute: false,
  chant: 0,
  disguise: null,
  musicDuck: 1,

  wakeUp: () => { if (!get().awake && !get().waking) set({ waking: true }) },
  finishWake: () => set({ awake: true, waking: false }),
  sleep: (wakeText) => set({ awake: false, waking: false, wakeText, chanting: false, fluting: false, chant: 0 }),
  set: (p) => set(p),
  say: (title, body, tone) => set({ banner: { title, body, tone, at: Date.now() } }),
}))

/** Mutable values read every frame by the scene (never re-render React). */
export const night = {
  /** 0–1: blood-red moon, sky and mist. */
  red: 0,
  /** 0–1: how much of the normal forest sound has gone silent. */
  dread: 0,
  /** An event is running: animals leave and no new ones arrive. */
  active: false,
  /**
   * 0–1: the forest senses it coming (from about an hour before it arrives,
   * on nights it will come). Animals panic and bolt for the deep woods.
   */
  omen: 0,
  /** 0–1: how close it is to you right now (the edges of your sight darken). */
  near: 0,
  /** Door rattle from knocking (decays by itself). */
  knock: 0,
  /** Goes up by one each time you're put back in bed. */
  respawn: 0,
  /**
   * Being eaten: seconds since it caught you (−1 = not happening), and where
   * it is, so the camera can be dragged down and look up at it.
   */
  eat: -1, eatX: 0, eatZ: 0,
  /**
   * Being dragged out of the cabin by your legs: seconds since it grabbed you
   * (−1 = not happening), and where you're being pulled (the player follows it).
   */
  drag: -1, dragX: 0, dragZ: 0, dragYaw: 0,
  /** 0–1: the ritual at the Mystic Tree (the tree glows brighter as it builds). */
  ritual: 0,
  /** 0–1: the Release ending, the Chalawa shrinking back into a man and fading. */
  release: 0,
}

/** Inside the cabin's walls (the porch counts as outside). */
export function isIndoors(x: number, z: number) {
  return x > CABIN.x - CABIN.halfD - 0.2 && x < CABIN_DOOR.x - 0.05 &&
    z > CABIN.z - CABIN.halfW && z < CABIN.z + CABIN.halfW
}

/** When the Chalawa can come by itself: late at night on the forest's clock (10:30 PM–3:30 AM). */
export function inMidnightWindow() {
  const h = currentHour()
  return h >= 22.5 || h < 3.5
}

/** Which night it is (a night that runs past midnight still counts as the evening's day). */
export function nightKey() {
  // Each real night of the clock (noon to noon) gets its own number, whatever the day number says
  return Math.floor((gameClock.elapsed - 12) / 24)
}

// ── The day bed (Poly Haven vintage_day_bed at x -6.95, z 3.75, turned 90°) ──
// Its length runs along Z (2.76…4.74), the seat faces +X (into the room).
const IF = CABIN_INNER_FLOOR
const STAND = { x: -6.1, z: 3.7 }
export const BED = {
  /** On your back, head on the south arm, looking up past your feet at the beams. */
  lie: { x: -6.9, z: 4.32, eye: IF + 0.66, yaw: 0, pitch: 0.95 },
  /** Sitting on the edge, feet on the floor. */
  sit: { x: -6.7, z: 3.95, eye: IF + 1.08, yaw: -1.45, pitch: -0.22 },
  /** Standing beside it, facing the door. */
  stand: {
    ...STAND,
    yaw: Math.atan2(-(CABIN_DOOR.x - STAND.x), -(CABIN_DOOR.z - STAND.z)),
    pitch: -0.06,
  },
}
