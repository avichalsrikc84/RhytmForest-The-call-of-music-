/**
 * Moon phases, from the real calendar.
 * `phase` runs 0..1: 0 = new moon, 0.25 = first quarter, 0.5 = full, 0.75 = last quarter.
 */
const SYNODIC = 29.530588853 // days between new moons
const NEW_MOON_REF = Date.UTC(2000, 0, 6, 18, 14) // a known new moon

/** The moon's phase (0..1) at a moment in time. */
export function moonPhaseAt(ms: number): number {
  const days = (ms - NEW_MOON_REF) / 86400000
  const f = (days / SYNODIC) % 1
  return f < 0 ? f + 1 : f
}

/** Fraction of the disc that is lit (0 new .. 1 full). */
export const illumination = (phase: number) => (1 - Math.cos(phase * Math.PI * 2)) / 2

export function moonPhaseName(phase: number): string {
  const p = Math.round(phase * 8) % 8
  return ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'][p]
}

/** Today's moon. The scene and the journal both read this. */
export const moonNow = { phase: moonPhaseAt(Date.now()), name: '' }
moonNow.name = moonPhaseName(moonNow.phase)

/** A dev/test override: a phase 0..1, or null for the calendar. */
export const moonOverride: { phase: number | null } = { phase: null }

let lastCheck = 0
/** Refreshes `moonNow` at most once a minute (at once while a test override is set). */
export function updateMoon(nowMs = Date.now()) {
  if (nowMs - lastCheck < 60000 && moonOverride.phase === null) return
  lastCheck = nowMs
  moonNow.phase = moonOverride.phase ?? moonPhaseAt(nowMs)
  moonNow.name = moonPhaseName(moonNow.phase)
}

// Dev only: lets tests pick a phase (window.__rfMoon.phase = 0..1)
if (import.meta.env.DEV) (window as unknown as { __rfMoon: typeof moonOverride }).__rfMoon = moonOverride
