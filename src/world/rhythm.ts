
// ── Weather that follows the song ────────────────────────────────────────────
/**
 * Written by Weather every frame, read by the sky, the sound and the rain.
 * All 0–1, eased so changes between songs are gradual.
 */
export const weather = {
  /** Clouds over: darker light, closer fog. */
  cloud: 0,
  rain: 0,
  /** Extra wind in the trees. */
  wind: 0,
  /** Clear, bright air (upbeat songs). */
  clear: 0,
  /** Lightning flash brightness (decays by itself). */
  flash: 0,
}

export type WeatherKind = 'none' | 'rain' | 'storm' | 'clear' | 'breeze'

const STORMY = /\b(metal|rock|phonk|drill|rage|war|thunder|storm|hard|trap|bass|dubstep|scream|beast)\b/i
const RAINY = /\b(sad|rain|lofi|lo-fi|slowed|alone|tears|cry|broken|miss|lonely|night|sleep|piano|ambient|heartbreak|judaai|bewafa|dard)\b/i
const SUNNY = /\b(happy|party|dance|summer|sun|sunshine|love|celebrat|shaadi|wedding|bhangra|groove|good vibes|holi)\b/i

/**
 * What a song's energy and mood call for. Songs from the zones carry real
 * energy/mood values; for a song you searched for they're unknown (0.5), so
 * its title is used as a hint ("sad", "rain", "party", "metal"…).
 */
export function weatherFor(energy: number, valence: number, title = ''): WeatherKind {
  if (energy === 0.5 && valence === 0.5 && title) {
    if (STORMY.test(title)) return 'storm'
    if (RAINY.test(title)) return 'rain'
    if (SUNNY.test(title)) return 'clear'
  }
  if (energy >= 0.82) return 'storm'
  if (energy <= 0.38) return 'rain'
  if (valence >= 0.6 && energy >= 0.5) return 'clear'
  return 'breeze'
}

/** Read every frame by the campfire: how fiercely it burns (a fire bundle's blaze). */
export const drumFire = { flare: 0, burst: 0, blaze: 0 }
