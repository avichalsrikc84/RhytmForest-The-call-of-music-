import { create } from 'zustand'

/**
 * Dangerous animals near you. Each predator reports where it is and what it's
 * doing; the closest, most urgent one becomes the warning on screen, and the
 * warning goes away by itself once the danger has passed.
 */
export type ThreatKind = 'wolf' | 'bear' | 'boar' | 'snake'
/** 1 spotted nearby · 2 coming for you / you're in its territory · 3 attacking */
export type ThreatLevel = 1 | 2 | 3

export interface Threat { kind: ThreatKind; x: number; z: number; level: ThreatLevel; pack?: number }
/** Written each frame by the predators (keyed by animal or pack). */
export const threats = new Map<string, Threat>()

export interface Warning { kind: ThreatKind; level: ThreatLevel; title: string; body: string; dist: number }
interface ThreatStore {
  warning: Warning | null
  set: (w: Warning | null) => void
}
export const useThreat = create<ThreatStore>((set) => ({ warning: null, set: (warning) => set({ warning }) }))

const NAME: Record<ThreatKind, string> = { wolf: 'wolf pack', bear: 'bear', boar: 'wild boar', snake: 'snake' }

/** The words for a threat at a given urgency. */
export function warningFor(t: Threat, dist: number, safeNear: boolean): Warning {
  const d = Math.round(dist)
  const where = `${d} m away`
  const run = safeNear ? 'Get inside the cabin!' : 'Get away from it!'
  switch (t.kind) {
    case 'wolf':
      return t.level === 3
        ? { kind: t.kind, level: 3, title: 'DANGER: The wolves are attacking!', body: `${run} Don't stop moving.`, dist }
        : t.level === 2
          ? { kind: t.kind, level: 2, title: 'DANGER: A wolf pack is closing in', body: `${t.pack ?? 3} wolves, ${where}, circling you. ${run}`, dist }
          : { kind: t.kind, level: 1, title: 'A wolf pack has been spotted nearby', body: `${t.pack ?? 3} wolves, ${where}. ${safeNear ? 'Get inside the cabin before they find you.' : 'Keep moving, keep away from them.'}`, dist }
    case 'bear':
      return t.level === 3
        ? { kind: t.kind, level: 3, title: 'DANGER: The bear is charging!', body: 'Run! Get out of its territory!', dist }
        : t.level === 2
          ? { kind: t.kind, level: 2, title: 'WARNING: You\'re in a bear\'s territory', body: `It has seen you, ${where}. Back away slowly.`, dist }
          : { kind: t.kind, level: 1, title: 'A bear is nearby', body: `${where}. Don't go closer.`, dist }
    case 'boar':
      return t.level === 3
        ? { kind: t.kind, level: 3, title: 'DANGER: The boar is charging!', body: 'Get out of its way!', dist }
        : { kind: t.kind, level: t.level, title: t.level === 2 ? 'WARNING: The wild boar is angry' : 'Wild boar nearby', body: `${where}. Don't get too close, or it will charge.`, dist }
    case 'snake':
      return t.level === 3
        ? { kind: t.kind, level: 3, title: 'DANGER: The snake strikes!', body: 'Back away from it, now.', dist }
        : { kind: t.kind, level: 2, title: 'You hear a rattle in the leaves', body: `A ${NAME.snake} is very close, ${where}. Step back slowly.`, dist }
  }
}
