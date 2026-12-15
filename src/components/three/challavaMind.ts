/**
 * The Challava's memory. It remembers, from one night to the next, which
 * tricks got you near the door or out of the cabin, and uses them more.
 * It also remembers how you beat it last time and changes its approach.
 */

export type Lure = 'knock' | 'call' | 'disguise' | 'scratch' | 'quiet' | 'roof' | 'owl' | 'fakeLeave'

const KEY = 'rf.challava.mind.v1'
const LURES: Lure[] = ['knock', 'call', 'disguise', 'scratch', 'quiet', 'roof', 'owl', 'fakeLeave']

interface Memory {
  w: Record<Lure, number>     // how well each trick has worked on you
  nights: number              // nights it has come
  caught: number              // times it caught you
  banished: number            // times you chanted it away
  outside: number             // times you stepped out while it was here
}

function fresh(): Memory {
  const w = {} as Record<Lure, number>
  for (const l of LURES) w[l] = 1
  w.quiet = 0.6
  w.fakeLeave = 0.8
  return { w, nights: 0, caught: 0, banished: 0, outside: 0 }
}

let mem: Memory | null = null
/** A new game: it forgets everything about you. */
export function resetMind() {
  mem = fresh()
  try { localStorage.removeItem(KEY) } catch { /* fine */ }
}
function load(): Memory {
  if (mem) return mem
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null') as Memory | null
    mem = raw && raw.w ? { ...fresh(), ...raw, w: { ...fresh().w, ...raw.w } } : fresh()
  } catch { mem = fresh() }
  return mem
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(load())) } catch { /* storage full */ } }

export const mind = {
  get nights() { return load().nights },
  get caught() { return load().caught },
  get banished() { return load().banished },
  get outside() { return load().outside },

  newNight() { load().nights++; save() },
  noteCaught() { load().caught++; save() },
  noteBanished() { load().banished++; save() },
  noteOutside() { load().outside++; save() },

  /** The trick got you close to the door (small) or outside (big): use it more. */
  baited(l: Lure, amount: number) {
    const m = load()
    m.w[l] = Math.min(4, m.w[l] + amount)
    save()
  },
  /** Ignored completely: use it a little less. */
  ignored(l: Lure) {
    const m = load()
    m.w[l] = Math.max(0.35, m.w[l] - 0.08)
    save()
  },

  /**
   * Choose the next trick. It favours what has worked on you, avoids repeating
   * itself, and adapts to the door: bolted → it waits on the roof or tries to
   * talk you out; unbolted → it works the door.
   */
  pick(opts: { last: Lure | ''; locked: boolean; canDisguise: boolean; fakeUsed: boolean; stage: number; allowed?: string[] }): Lure {
    const m = load()
    const pool: [Lure, number][] = []
    for (const l of LURES) {
      if (l === opts.last) continue
      if (opts.allowed && !opts.allowed.includes(l)) continue     // a trick it hasn't learned yet
      if (l === 'disguise' && !opts.canDisguise) continue
      if (l === 'fakeLeave' && (opts.fakeUsed || opts.stage < 3)) continue   // only once, and not straight away
      let w = m.w[l]
      if (opts.locked && (l === 'roof' || l === 'call' || l === 'owl' || l === 'disguise')) w *= 1.4
      if (!opts.locked && (l === 'knock' || l === 'scratch')) w *= 1.3
      // Beaten by the chant before? It prefers tricks that end in a quick pounce
      if (l === 'roof' || l === 'fakeLeave') w *= 1 + Math.min(3, m.banished) * 0.25
      pool.push([l, w])
    }
    let r = Math.random() * pool.reduce((s, [, w]) => s + w, 0)
    for (const [l, w] of pool) { r -= w; if (r <= 0) return l }
    return pool[0]?.[0] ?? 'quiet'
  },
}

/** The animal you trust most (it borrows its shape), from the animals' saved trust. */
export function favouriteAnimal(files: string[]): string | null {
  try {
    const t = JSON.parse(localStorage.getItem('rf.animalTrust.v1') || '{}') as Record<string, number>
    let best: string | null = null, bestV = 0
    for (const [id, v] of Object.entries(t)) {
      const file = id.split('-')[0]
      if (files.includes(file) && v > bestV) { best = file; bestV = v }
    }
    return best
  } catch { return null }
}
