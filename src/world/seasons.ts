import * as THREE from 'three'

/**
 * Seasons, from the real calendar (northern hemisphere):
 *   Mar–May spring · Jun–Aug summer · Sep–Nov autumn · Dec–Feb winter
 * They blend over the last two weeks of each season, so the forest turns
 * gradually instead of all at once.
 */
export type Season = 'spring' | 'summer' | 'autumn' | 'winter'
export const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter']

/** Leaf tint, grass tint, ground tint, and how much snow lies around. */
const LOOK: Record<Season, { leaf: string; grass: string; ground: string; snow: number; blossom: number }> = {
  spring: { leaf: '#d8ffb8', grass: '#9fe07a', ground: '#ffffff', snow: 0, blossom: 1 },
  summer: { leaf: '#ffffff', grass: '#ffffff', ground: '#ffffff', snow: 0, blossom: 0 },
  autumn: { leaf: '#ffae5a', grass: '#e0b070', ground: '#ffd3a8', snow: 0, blossom: 0 },
  winter: { leaf: '#9fa8a0', grass: '#c8d2d8', ground: '#ffffff', snow: 1, blossom: 0 },
}

/** Season of a date (months 0–11). */
function seasonOfMonth(m: number): Season {
  return m >= 2 && m <= 4 ? 'spring' : m >= 5 && m <= 7 ? 'summer' : m >= 8 && m <= 10 ? 'autumn' : 'winter'
}

/** Values the scene reads every frame (shader uniforms share these objects). */
export const seasonLook = {
  leaf: { value: new THREE.Color('#ffffff') },
  grass: { value: new THREE.Color('#ffffff') },
  ground: { value: new THREE.Color('#ffffff') },
  snow: { value: 0 },
  blossom: { value: 0 },
}
export const seasonNow = { season: 'summer' as Season, next: 'autumn' as Season, blend: 0 }

/** A test override (dev): force a season, or null for the calendar. */
export const seasonOverride: { season: Season | null } = { season: null }

const _a = new THREE.Color(), _b = new THREE.Color()

/** Works out today's season and the blend into the next one. */
export function updateSeason(date = new Date()) {
  let cur: Season, next: Season, blend: number
  if (seasonOverride.season) {
    cur = next = seasonOverride.season; blend = 0
  } else {
    cur = seasonOfMonth(date.getMonth())
    next = SEASONS[(SEASONS.indexOf(cur) + 1) % 4]
    // Days until the season ends (the first day of the month after its last month)
    const endMonth = { spring: 5, summer: 8, autumn: 11, winter: 2 }[cur]
    const end = new Date(date.getFullYear() + (cur === 'winter' && date.getMonth() >= 11 ? 1 : 0), endMonth, 1)
    const daysLeft = (end.getTime() - date.getTime()) / 86400000
    blend = THREE.MathUtils.clamp(1 - daysLeft / 14, 0, 1)
    blend = blend * blend * (3 - 2 * blend)
  }
  seasonNow.season = cur; seasonNow.next = next; seasonNow.blend = blend
  const A = LOOK[cur], B = LOOK[next]
  seasonLook.leaf.value.copy(_a.set(A.leaf)).lerp(_b.set(B.leaf), blend)
  seasonLook.grass.value.copy(_a.set(A.grass)).lerp(_b.set(B.grass), blend)
  seasonLook.ground.value.copy(_a.set(A.ground)).lerp(_b.set(B.ground), blend)
  seasonLook.snow.value = A.snow + (B.snow - A.snow) * blend
  seasonLook.blossom.value = A.blossom + (B.blossom - A.blossom) * blend
  return cur
}
updateSeason()

export const SEASON_NAMES: Record<Season, string> = { spring: 'Spring', summer: 'Summer', autumn: 'Autumn', winter: 'Winter' }
