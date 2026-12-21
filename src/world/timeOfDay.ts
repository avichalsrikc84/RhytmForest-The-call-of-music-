/**
 * Real-clock time of day. Everything here reads the computer's local time.
 */

export type MusicPeriod = 'morning' | 'day' | 'evening' | 'night'
export type DayPhase = 'dawn' | 'day' | 'dusk' | 'night'

/**
 * The forest's own clock. A new game starts on Day 1 at 7 AM; one game day
 * lasts 20 real minutes (an hour is 50 seconds), so a night with the Chalawa
 * comes around about every 20 minutes of play. It doesn't run while you lie
 * on the day bed, and you can sleep through to the evening or the morning.
 *
 * A new day only begins when a whole day has gone by on its own: after 24
 * hours you've spent awake (20 minutes of play). Sleeping skips hours (the
 * sky, hunger, the garden) but never brings a new day by itself.
 * `awake` counts the hours you've been up since the day began; `elapsed`
 * counts every hour that has passed, slept or not (hunger, regrowth, the garden).
 */
export const DAY_MINUTES = 20
const HOURS_PER_SECOND = 24 / (DAY_MINUTES * 60)
export const gameClock = { day: 1, hour: 7, running: true, elapsed: 24 + 7, awake: 0 }
/** Hours awake that make a day. */
export const DAY_HOURS = 24
/** Every hour that has gone by in this game (slept or not). */
export const hoursNow = () => gameClock.elapsed

/**
 * Night mode (Settings): it stays night. When the clock reaches the end of
 * the night (4:30 AM) it jumps to 9 PM, so the next night begins at once.
 */
export const NIGHT_FALL = 21
const NIGHT_END = 4.5
export const clockRules = {
  alwaysNight: false,
  /** Time stands still (the escape at sunset, so the walk out stays at sunset). */
  frozen: false,
}
const isDayHour = (h: number) => h >= NIGHT_END && h < NIGHT_FALL
function keepNight() {
  if (clockRules.alwaysNight && isDayHour(gameClock.hour)) gameClock.hour = NIGHT_FALL
}
/** Advances the clock (called once a frame by the sky). */
export function tickClock(dt: number) {
  keepNight()
  if (!gameClock.running || clockRules.frozen) return
  const add = dt * HOURS_PER_SECOND
  gameClock.hour += add
  gameClock.elapsed += add
  gameClock.awake += add
  while (gameClock.hour >= 24) gameClock.hour -= 24
  // A full day has gone by: the next day begins
  while (gameClock.awake >= DAY_HOURS) { gameClock.awake -= DAY_HOURS; gameClock.day++ }
  keepNight()
}
/** Night falls right now (if it's day). Returns true if it changed. */
export function fallNight() {
  if (!isDayHour(gameClock.hour)) return false
  gameClock.elapsed += NIGHT_FALL - gameClock.hour
  gameClock.hour = NIGHT_FALL
  return true
}

/**
 * Jump the clock forward to the next time it's `hour` o'clock (sleeping).
 * The hours pass, but the day number stays: a new day only starts once a full
 * day has gone by while you're awake (see above).
 */
export function sleepUntil(hour: number) {
  // (`awake` is untouched: sleep doesn't count toward the day)
  const add = ((hour - gameClock.hour) % 24 + 24) % 24 || 24
  gameClock.hour += add
  gameClock.elapsed += add
  while (gameClock.hour >= 24) gameClock.hour -= 24
}

/** The forest's hour as a fraction, e.g. 18.5 = 6:30 PM. */
export function currentHour(): number {
  return gameClock.hour
}

/** "9:40 PM" */
export function clockText(h = gameClock.hour) {
  const hh = Math.floor(h), mm = Math.floor((h - hh) * 60)
  return `${((hh + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'AM' : 'PM'}`
}

/** Which set of zone songs fits this time: brighter in the morning, calmer at night. */
export function musicPeriod(h = currentHour()): MusicPeriod {
  if (h >= 5 && h < 11) return 'morning'
  if (h >= 11 && h < 17) return 'day'
  if (h >= 17 && h < 20.5) return 'evening'
  return 'night'
}

/** Coarse phase, matching the sky keyframes in DayCycle. */
export function dayPhase(h: number): DayPhase {
  if (h >= 5 && h < 7.5) return 'dawn'
  if (h >= 7.5 && h < 17.5) return 'day'
  if (h >= 17.5 && h < 20.5) return 'dusk'
  return 'night'
}

/**
 * Values that other scene parts read every frame. Written by DayCycle.
 * Plain mutable object, so changing it never re-renders React.
 */
export const daylight = {
  /** 1 at night, 0 in full daylight. */
  fireflies: 1,
}
